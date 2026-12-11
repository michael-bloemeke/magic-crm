// Tests for crm-mail-sync.mjs against a fake mailbox that counts every Gmail call.
//
// What they hold the code to (2026-12-11): mail that has not changed is never downloaded twice; a
// new email from a client shows on the next look; newsletters cost nothing beyond reading their
// address lines; and when Gmail refuses, the last copy is shown marked stale instead of "no emails".
//
// Run it:  node crm-mail-sync.test.mjs      (exits non-zero on failure)
import { createMailSync, createPacer } from './crm-mail-sync.mjs'
import { buildThread } from './crm-gmail.mjs'

const ME = 'michael@michaelbloemeke.com'
const A = 'ann@client.com'
const B = 'bob@client.com'
const NEWS = 'news@shop.com'

let fails = 0
const ok = (cond, label, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && extra ? `  (${extra})` : ''}`)
  if (!cond) fails++
}

// ---- the fake mailbox ----
function fakeMailbox() {
  let hid = 100
  let msgSeq = 0
  let oldestHistory = 0
  const threads = new Map() // id -> { historyId, messages: [...] }
  const history = [] // { id, messagesAdded/labelsAdded/labelsRemoved }
  const calls = { list: 0, get: 0, history: 0, meta: 0, profile: 0 }
  let failNext = null // { op, error }

  const rawMsg = (m) => ({
    id: m.id,
    threadId: m.threadId,
    internalDate: String(m.ts),
    labelIds: m.labels,
    snippet: m.body,
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'From', value: m.from },
        { name: 'To', value: m.to },
        { name: 'Subject', value: m.subject },
      ],
      body: { data: Buffer.from(m.body).toString('base64url') },
    },
  })
  const maybeFail = (op) => {
    if (failNext && failNext.op === op) {
      const e = failNext.error
      failNext = null
      throw e
    }
  }

  const gmail = {
    users: {
      getProfile: async () => {
        calls.profile++
        return { data: { emailAddress: ME, historyId: String(hid) } }
      },
      history: {
        list: async ({ startHistoryId }) => {
          calls.history++
          maybeFail('history')
          if (Number(startHistoryId) < oldestHistory) throw Object.assign(new Error('Requested entity was not found.'), { code: 404 })
          return { data: { history: history.filter((h) => h.id > Number(startHistoryId)), historyId: String(hid) } }
        },
      },
      messages: {
        get: async ({ id }) => {
          calls.meta++
          for (const t of threads.values()) {
            const m = t.messages.find((x) => x.id === id)
            if (m) return { data: rawMsg(m) }
          }
          throw Object.assign(new Error('Not Found'), { code: 404 })
        },
      },
      threads: {
        list: async ({ q, maxResults }) => {
          calls.list++
          maybeFail('list')
          const addrs = [...q.matchAll(/(?:from|to):(\S+)/g)].map((x) => x[1])
          const hits = [...threads.entries()]
            .filter(([, t]) => t.messages.some((m) => !m.labels.includes('TRASH') && (addrs.includes(m.from) || addrs.includes(m.to))))
            .sort((a, b) => Math.max(...b[1].messages.map((m) => m.ts)) - Math.max(...a[1].messages.map((m) => m.ts)))
            .slice(0, maxResults)
          return { data: { threads: hits.map(([id, t]) => ({ id, historyId: String(t.historyId) })) } }
        },
        get: async ({ id }) => {
          calls.get++
          maybeFail('get')
          const t = threads.get(id)
          if (!t) throw Object.assign(new Error('Not Found'), { code: 404 })
          return { data: { id, historyId: String(t.historyId), messages: t.messages.map(rawMsg) } }
        },
      },
    },
  }

  return {
    gmail,
    calls,
    reset: () => Object.keys(calls).forEach((k) => (calls[k] = 0)),
    failNext: (op, error) => (failNext = { op, error }),
    expireHistory: () => (oldestHistory = hid + 1),
    send(threadId, { from, to, body, subject = 'Hello', labels = ['INBOX', 'UNREAD'] }) {
      hid++
      const id = `m${++msgSeq}`
      const t = threads.get(threadId) || { historyId: hid, messages: [] }
      t.messages.push({ id, threadId, from, to, body, subject, labels: [...labels], ts: 1_700_000_000_000 + msgSeq * 1000 })
      t.historyId = hid
      threads.set(threadId, t)
      history.push({ id: hid, messagesAdded: [{ message: { id, threadId, labelIds: labels } }] })
      return id
    },
    relabel(threadId, { add = [], remove = [] }) {
      hid++
      const t = threads.get(threadId)
      for (const m of t.messages) m.labels = [...m.labels.filter((l) => !remove.includes(l)), ...add]
      t.historyId = hid
      const msg = { id: t.messages[0].id, threadId }
      history.push({ id: hid, ...(add.length ? { labelsAdded: [{ message: msg, labelIds: add }] } : {}), ...(remove.length ? { labelsRemoved: [{ message: msg, labelIds: remove }] } : {}) })
    },
  }
}

const box = fakeMailbox()
const addrsOf = (payload) =>
  ['From', 'To', 'Cc'].flatMap((n) => String(payload.headers.find((h) => h.name === n)?.value || '').split(',')).map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@'))
// No one-minute pause after a refusal here: these tests refuse on purpose and go straight on. The
// pause has its own test below.
const sync = createMailSync({ gmail: () => box.gmail, me: async () => ME, buildThread, addrsOf, warn: () => {}, pace: async () => {}, coolDownMs: 0 })

// Mail before the app starts.
box.send('t1', { from: A, to: ME, body: 'Ann one' })
box.send('t1', { from: ME, to: A, body: 'Reply to Ann', labels: ['SENT'] })
box.send('t2', { from: A, to: ME, body: 'Ann two' })
box.send('t3', { from: B, to: ME, body: 'Bob one' })
box.send('t9', { from: NEWS, to: ME, body: 'Sale!' })

console.log('\n== one client\'s emails ==')
{
  box.reset()
  sync.poke()
  const r1 = await sync.projectThreads([A])
  ok(r1.threads.map((t) => t.id).join(',') === 't2,t1', 'first open lists both of Ann\'s conversations, newest first', r1.threads.map((t) => t.id).join(','))
  ok(box.calls.list === 1 && box.calls.get === 2, 'first open: one search, two downloads, in parallel', JSON.stringify(box.calls))

  box.reset()
  sync.poke()
  const r2 = await sync.projectThreads([A])
  ok(r2.threads.length === 2 && !r2.stale, 'second open shows the same two')
  ok(box.calls.list === 0 && box.calls.get === 0 && box.calls.history === 1, 'second open: no search, no downloads, one look at the changes', JSON.stringify(box.calls))

  box.send('t1', { from: A, to: ME, body: 'Ann again' })
  box.reset()
  sync.poke()
  const r3 = await sync.projectThreads([A])
  const t1 = r3.threads.find((t) => t.id === 't1')
  ok(t1 && t1.messages.some((m) => m.body.includes('Ann again')), 'a new email from Ann shows on the next open')
  ok(box.calls.list === 1 && box.calls.get === 1, 'and only the changed conversation is downloaded again', JSON.stringify(box.calls))

  box.send('t4', { from: A, to: ME, body: 'Brand new thread from Ann' })
  box.reset()
  sync.poke()
  const r4 = await sync.projectThreads([A])
  ok(r4.threads[0]?.id === 't4', 'a brand-new conversation from Ann shows, at the top', r4.threads.map((t) => t.id).join(','))
  ok(box.calls.meta === 1 && box.calls.get === 1, 'its address lines were read once, then only it was downloaded', JSON.stringify(box.calls))

  box.send('t9', { from: NEWS, to: ME, body: 'Another sale' })
  box.send('t10', { from: NEWS, to: ME, body: 'New newsletter' })
  box.reset()
  sync.poke()
  await sync.projectThreads([A])
  ok(box.calls.list === 0 && box.calls.get === 0, 'newsletters do not make Ann\'s emails reload', JSON.stringify(box.calls))
  ok(box.calls.meta <= 2, 'they cost at most a read of their address lines', JSON.stringify(box.calls))

  box.relabel('t4', { remove: ['UNREAD'] })
  box.reset()
  sync.poke()
  const r5 = await sync.projectThreads([A])
  ok(r5.threads.find((t) => t.id === 't4')?.unread === 0, 'reading an email in Gmail clears it here on the next open')
}

console.log('\n== when Gmail refuses ==')
{
  box.send('t2', { from: A, to: ME, body: 'Ann during the outage' })
  box.failNext('list', Object.assign(new Error("Quota exceeded for quota metric 'Total Query Cost'"), { code: 429 }))
  sync.poke()
  const r = await sync.projectThreads([A])
  ok(r.stale === true && r.threads.length === 3 && /Quota exceeded/.test(r.error || ''), 'the last copy comes back marked stale with the reason, not an empty list', JSON.stringify({ stale: r.stale, n: r.threads.length, error: r.error }))
  sync.poke()
  const again = await sync.projectThreads([A])
  ok(!again.stale && again.threads.find((t) => t.id === 't2')?.messages.some((m) => m.body.includes('outage')), 'the next open, with Gmail answering, has the new email')

  box.failNext('list', Object.assign(new Error('Quota exceeded'), { code: 429 }))
  sync.poke()
  let threw = false
  try {
    await sync.projectThreads(['nobody@new.com'])
  } catch {
    threw = true
  }
  ok(threw, 'with no saved copy at all, the error comes back as an error (the page says so)')

  box.failNext('history', Object.assign(new Error('Backend Error'), { code: 503 }))
  box.reset()
  sync.poke()
  const r2 = await sync.projectThreads([A])
  ok(r2.threads.length === 3 && box.calls.list === 1, 'if the look at changes fails, the page searches instead of trusting the saved copy', JSON.stringify(box.calls))
}

console.log('\n== the Inbox ==')
{
  box.reset()
  sync.poke()
  const i1 = await sync.inboxThreads([A, B])
  ok(i1.threads.map((t) => t.id).sort().join(',') === 't1,t2,t3,t4', 'the Inbox holds every client conversation and no newsletter', i1.threads.map((t) => t.id).join(','))
  ok(box.calls.get === 1, 'conversations already downloaded for a project page are reused (only Bob\'s was fetched)', JSON.stringify(box.calls))

  box.reset()
  sync.poke()
  await sync.inboxThreads([A, B])
  ok(box.calls.list === 0 && box.calls.get === 0, 'opening it again with nothing new: no search, no downloads', JSON.stringify(box.calls))

  const cached = await sync.inboxThreads([A, B], 100, { cachedOnly: true })
  ok(cached.cached === true && cached.threads.length === 4, 'the quick request hands back the last Inbox without asking Gmail')

  box.send('t3', { from: B, to: ME, body: 'Bob again' })
  box.reset()
  sync.poke()
  const i2 = await sync.inboxThreads([A, B])
  ok(i2.threads[0]?.id === 't3' && box.calls.list === 0 && box.calls.get === 1, 'Bob\'s new email moves his conversation to the top, one download, no search', JSON.stringify(box.calls))

  const C = 'cat@client.com'
  box.send('t5', { from: C, to: ME, body: 'Cat writes' })
  box.reset()
  sync.poke()
  const i3 = await sync.inboxThreads([A, B, C])
  ok(i3.threads.some((t) => t.id === 't5'), 'a new client\'s mail appears once she is added')
  ok(box.calls.list === 1, 'and only her address is searched', JSON.stringify(box.calls))

  box.reset()
  sync.poke()
  const i4 = await sync.inboxThreads([A, C])
  ok(!i4.threads.some((t) => t.id === 't3'), 'archiving Bob\'s project takes his conversation out of the Inbox')

  box.relabel('t5', { add: ['TRASH'] })
  sync.poke()
  const i5 = await sync.inboxThreads([A, C])
  ok(!i5.threads.some((t) => t.id === 't5'), 'a conversation moved to the trash leaves the Inbox')

  box.failNext('history', Object.assign(new Error('Quota exceeded'), { code: 429 }))
  sync.poke()
  const i6 = await sync.inboxThreads([A, C])
  ok(i6.stale === true && i6.threads.length > 0, 'when Gmail refuses, the last Inbox is shown marked stale')
}

console.log('\n== an Inbox build that Gmail cuts short ==')
{
  // Seven addresses make two searches (they are searched in alphabetical order, so Ann and the five
  // fillers are the first search and Bob the second). The first is refused, as happened on 2026-12-11.
  const fresh = createMailSync({ gmail: () => box.gmail, me: async () => ME, buildThread, addrsOf, warn: () => {}, pace: async () => {}, coolDownMs: 0 })
  const many = [A, 'ao1@c.com', 'ao2@c.com', 'ao3@c.com', 'ao4@c.com', 'ao5@c.com', B]
  box.failNext('list', Object.assign(new Error('Quota exceeded'), { code: 429 }))
  fresh.poke()
  const p1 = await fresh.inboxThreads(many)
  ok(p1.threads.some((t) => t.id === 't3') && !p1.threads.some((t) => t.id === 't1'), 'what did load is shown (Bob), the refused part is missing (Ann)', p1.threads.map((t) => t.id).join(','))
  ok(/Quota/.test(p1.error || ''), 'and the page is told why')
  box.reset()
  fresh.poke()
  const p2 = await fresh.inboxThreads(many)
  ok(p2.threads.some((t) => t.id === 't1') && !p2.error, 'the next visit fills in Ann\'s conversations')
  ok(box.calls.list === 1, 'by searching only the addresses that were refused, not rebuilding everything', JSON.stringify(box.calls))

  box.send('t2', { from: A, to: ME, body: 'Ann, while a download fails' })
  box.failNext('get', Object.assign(new Error('Backend Error'), { code: 503 }))
  fresh.poke()
  const p3 = await fresh.inboxThreads(many)
  ok(p3.threads.some((t) => t.id === 't2'), 'a conversation that will not download stays in the Inbox as it was')
  fresh.poke()
  const p4 = await fresh.inboxThreads(many)
  ok(p4.threads.find((t) => t.id === 't2')?.messages.some((m) => m.body.includes('while a download fails')), 'and is fetched again on the next visit')
}

console.log('\n== after Gmail refuses, background work pauses ==')
{
  const cool = createMailSync({ gmail: () => box.gmail, me: async () => ME, buildThread, addrsOf, warn: () => {}, pace: async () => {} })
  const many = [A, 'ao1@c.com', 'ao2@c.com', 'ao3@c.com', 'ao4@c.com', 'ao5@c.com', B]
  box.failNext('list', Object.assign(new Error('Quota exceeded'), { code: 429 }))
  box.reset()
  cool.poke()
  let threw = false
  try {
    await cool.inboxThreads(many)
  } catch {
    threw = true
  }
  ok(box.calls.list === 1 && box.calls.get === 0, 'after the first refusal the Inbox build asks Gmail nothing more', JSON.stringify(box.calls))
  ok(threw, 'and, with nothing saved yet, says Gmail refused')
  box.reset()
  cool.poke()
  const p = await cool.projectThreads([B])
  ok(p.threads.length === 1 && box.calls.list === 1, 'a project opened meanwhile still asks Gmail itself', JSON.stringify(box.calls))
}

console.log('\n== the copy saved on disk ==')
{
  const disk = { data: null }
  const store = { load: () => disk.data, save: (o) => (disk.data = o) }
  const mk = () => createMailSync({ gmail: () => box.gmail, me: async () => ME, buildThread, addrsOf, warn: () => {}, pace: async () => {}, store })
  const first = mk()
  first.poke()
  await first.inboxThreads([A, B])
  first.poke()
  await first.projectThreads([A])
  disk.data = JSON.parse(JSON.stringify(first.snapshot(), (k, v) => (v instanceof Set ? [...v] : v)))

  box.send('t3', { from: B, to: ME, body: 'Bob while the app was closed' })
  box.reset()
  const second = mk() // the app restarts
  second.poke()
  const i = await second.inboxThreads([A, B])
  ok(i.threads.length >= 3 && i.threads.find((t) => t.id === 't3')?.messages.some((m) => m.body.includes('app was closed')), 'after a restart the Inbox is there, with the email that came in meanwhile')
  ok(box.calls.list === 0 && box.calls.get === 1, 'and only that one conversation was downloaded, no searches', JSON.stringify(box.calls))
  box.reset()
  second.poke()
  const pr = await second.projectThreads([A])
  ok(pr.threads.length >= 3 && box.calls.list === 0 && box.calls.get === 0, 'a project saved before the restart opens with no Gmail downloads', JSON.stringify(box.calls))

  // A change seen but not yet applied when the copy was saved is reloaded after the restart.
  const third = mk()
  third.poke()
  await third.inboxThreads([A, B])
  box.send('t2', { from: A, to: ME, body: 'Ann just before the restart' })
  third.poke()
  await third.sync() // the change is seen...
  disk.data = JSON.parse(JSON.stringify(third.snapshot(), (k, v) => (v instanceof Set ? [...v] : v))) // ...and saved before the Inbox reloads it
  const fourth = mk()
  fourth.poke()
  const j = await fourth.inboxThreads([A, B])
  ok(j.threads.find((t) => t.id === 't2')?.messages.some((m) => m.body.includes('just before the restart')), 'a change seen just before a restart is not lost')

  ok(mk() && createMailSync({ gmail: () => box.gmail, me: async () => ME, buildThread, addrsOf, warn: () => {}, store: { load: () => ({ v: 1, historyId: null }), save() {} } }), 'an empty saved copy is ignored')
}

console.log('\n== Gmail forgets old history ==')
{
  box.expireHistory()
  box.send('t1', { from: A, to: ME, body: 'After a week away' })
  box.reset()
  sync.poke()
  await sync.projectThreads([A]) // this look finds the history gone and starts over
  sync.poke()
  const r = await sync.projectThreads([A])
  ok(r.threads.find((t) => t.id === 't1')?.messages.some((m) => m.body.includes('week away')), 'everything rebuilds once and the new email is there')
}

console.log('\n== the unread badge ==')
{
  sync.poke()
  await sync.sync()
  const st = sync.stamp()
  sync.poke()
  ok((await sync.unreadStale(st, [A])) === false, 'nothing new: the badge keeps its count without searching')
  box.send('t9', { from: NEWS, to: ME, body: 'Yet another sale' })
  sync.poke()
  ok((await sync.unreadStale(st, [A])) === false, 'a newsletter does not make it recount')
  box.send('t2', { from: A, to: ME, body: 'Ann, unread' })
  sync.poke()
  ok((await sync.unreadStale(st, [A])) === true, 'an email from a client makes it recount')
}

console.log('\n== Gmail\'s speed limit ==')
{
  // A fake clock: sleeping just moves time forward.
  let t = 0
  const pace = createPacer({ perSec: 150, burst: 300, reserve: 100, now: () => t, sleep: async (ms) => { t += ms } })
  for (let i = 0; i < 12; i++) await pace(10) // a project opening: 120 units
  ok(t === 0, 'a project opening (one search, ten downloads) goes straight through', `waited ${t} ms`)
  t = 10_000 // a quiet spell refills the allowance
  for (let i = 0; i < 137; i++) await pace(10, { background: true }) // a full Inbox build: 1,370 units
  const took = t - 10_000
  ok(took >= 7_000 && took <= 8_500, 'a full Inbox build is spread over about 7 to 8 seconds instead of one burst', `${took} ms`)
  const before = t
  await pace(10)
  ok(t - before === 0, 'and a project opened right after it is not kept waiting', `waited ${t - before} ms`)
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS')
process.exit(fails ? 1 : 0)
