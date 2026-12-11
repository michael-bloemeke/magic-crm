// Reading mail without re-downloading it (2026-12-11).
//
// WHY THIS EXISTS. Michael: a project's emails "always take a long time to load", Refresh often
// showed "no emails" for a client he knew had written, and the Inbox sat on "Loading inbox…" for
// several seconds. Measured that day:
//   1. Every Inbox build searched Gmail once per six client addresses and downloaded up to 120 whole
//      conversations. One build took about 4 seconds and used up Gmail's per-minute allowance for the
//      account ("Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per
//      user'"). The project panel opened right after it got that error back, and the page showed it as
//      "No conversations yet."
//   2. The project panel downloaded each of a client's 10 latest conversations in full, ONE AT A
//      TIME, on every open, even when nothing had changed.
//   3. The unread badge ran its Gmail searches every minute, all day.
//
// THE FIX: ask Gmail what CHANGED instead of re-reading everything.
//   1. Gmail numbers every change to the mailbox (a "history id"). `sync()` asks for the changes since
//      the last number it saw. That is one cheap call, it involves no search, and when nothing new has
//      arrived it is the only call made.
//   2. Every conversation downloaded is kept, with Gmail's own change number for it, so it is
//      downloaded again only after it has actually changed (a new message, read, starred, a draft
//      saved).
//   3. The Inbox, each project's emails, and the unread badge are each remembered along with the
//      change number they were built at. They are rebuilt only when a change since then involves one
//      of their clients' addresses or one of their conversations. A new email in a conversation that
//      has never been downloaded is matched by reading only its From, To, and Cc lines.
//   4. When Gmail refuses (busy, offline), the last good copy is shown with a note, never an empty
//      "no emails".
//
// This file is the logic only. It is handed a Gmail client, so the tests can run it against a fake
// mailbox (crm-mail-sync.test.mjs). crm-gmail.mjs wires in the real one.

const SYNC_MIN_GAP_MS = 4_000 // requests arriving together share one look at the changes
const LOG_MAX = 4_000 // change records kept; anything built before the oldest one simply rebuilds
const HEADER_FETCH_CAP = 150 // more unknown conversations than this in one go: rebuild instead
const THREAD_CACHE_MAX = 1_000
const FETCH_CONCURRENCY = 6
const PROJECT_MAX_AGE_MS = 30 * 60_000 // a safety net only; changes are what normally trigger a reload
const INBOX_FULL_EVERY_MS = 24 * 60 * 60_000 // a safety net; the change feed and the address check keep it current
const INBOX_FETCH_CAP = 120
const INBOX_CHUNK = 6 // addresses per search; Gmail silently returns nothing for very long searches

export function statusOf(e) {
  return Number(e?.code || e?.status || e?.response?.status || 0)
}

async function mapLimit(items, limit, fn) {
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      await fn(items[i], i)
    }
  })
  await Promise.all(workers)
}

// GMAIL'S SPEED LIMIT (2026-12-11). Gmail lets one account spend about 250 "units" a second, averaged
// (a search or a conversation download costs 10, reading an email's address lines 5, the change list
// 2). Building the Inbox six downloads at a time ran at 300 to 600 units a second, and Gmail then
// refused whatever came next, including the project Michael had just opened. Measured the same day:
// the Inbox built when the app starts came back half full twice, because the app's own start-up
// requests landed in the same second. So every call below first takes its cost from an allowance that
// refills at `perSec`, and background work (the Inbox build) leaves `reserve` untouched so a project
// opened in the middle of a build is not kept waiting.
export function createPacer({ perSec = 150, burst = 300, reserve = 100, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let tokens = burst
  let last = now()
  const refill = () => {
    const t = now()
    tokens = Math.min(burst, tokens + ((t - last) / 1000) * perSec)
    last = t
  }
  return async function pace(units, { background = false } = {}) {
    const keep = background ? reserve : 0
    for (;;) {
      refill()
      if (tokens - units >= keep) {
        tokens -= units
        return
      }
      await sleep(Math.max(5, Math.ceil(((units + keep - tokens) / perSec) * 1000)))
    }
  }
}
// What each call costs, in Gmail's units.
const COST = { profile: 1, history: 2, meta: 5, list: 10, thread: 10 }

const lower = (s) => String(s || '').trim().toLowerCase()
const uniqueAddrs = (list) => [...new Set((list || []).map(lower).filter((e) => e.includes('@')))].sort()

/**
 * @param {object} o
 * @param {() => any} o.gmail            returns a googleapis gmail client (only `users.*` is used)
 * @param {() => Promise<string>} o.me   the mailbox's own address
 * @param {(full: any, me: string) => any} o.buildThread
 * @param {(payload: any) => string[]} o.addrsOf   From/To/Cc addresses of a message payload, lowercased
 */
export function createMailSync({ gmail, me, buildThread, addrsOf, warn = (...a) => console.warn('[mail-sync]', ...a), pace = createPacer() }) {
  // ---- the change feed ----
  let historyId = null
  let epoch = 0 // bumped when the feed restarts: everything built before then rebuilds once
  let seq = 0
  let log = [] // { seq, threadId, addrs: Set<string> }, oldest first
  let logStart = 1 // the seq of the oldest record still held
  let lastSyncAt = 0
  let syncing = null

  // ---- downloaded conversations ----
  const threads = new Map() // id -> { historyId, thread, usedAt, stale }

  const stamp = () => ({ epoch, seq })

  function restartFeed(newHistoryId) {
    historyId = String(newHistoryId)
    epoch++
    log = []
    logStart = seq + 1
  }

  function changesSince(st, addrSet, idSet) {
    const hit = new Set()
    for (let i = log.length - 1; i >= 0; i--) {
      const e = log[i]
      if (e.seq <= st.seq) break
      if ((idSet && idSet.has(e.threadId)) || (addrSet && [...e.addrs].some((a) => addrSet.has(a)))) hit.add(e.threadId)
    }
    return hit
  }
  // True when something since `st` touches one of these addresses or conversations, or when `st` is
  // too old to tell.
  function changedSince(st, addrSet, idSet) {
    if (!st || st.epoch !== epoch || st.seq < logStart - 1) return true
    return changesSince(st, addrSet, idSet).size > 0
  }

  async function pull() {
    const g = gmail()
    if (!historyId) {
      const prof = await pace(COST.profile).then(() => g.users.getProfile({ userId: 'me' }))
      restartFeed(prof.data.historyId)
      return
    }
    const records = []
    let newest = historyId
    let pageToken
    let pages = 0
    try {
      do {
        const r = await pace(COST.history).then(() => g.users.history.list({ userId: 'me', startHistoryId: historyId, maxResults: 500, pageToken }))
        records.push(...(r.data.history || []))
        if (r.data.historyId) newest = String(r.data.historyId)
        pageToken = r.data.nextPageToken || undefined
      } while (pageToken && ++pages < 10)
    } catch (e) {
      // Gmail keeps about a week of history. Older than that (the Mac asleep for days): start over.
      if (statusOf(e) === 404) {
        const prof = await pace(COST.profile).then(() => g.users.getProfile({ userId: 'me' }))
        restartFeed(prof.data.historyId)
        return
      }
      throw e
    }
    if (pageToken) return restartFeed(newest) // over 5,000 changes: a rebuild is cheaper

    // Each conversation touched, with one of its messages to read the addresses from if needed.
    const touched = new Map()
    for (const h of records) {
      const msgs = [
        ...(h.messages || []),
        ...(h.messagesAdded || []).map((x) => x.message),
        ...(h.messagesDeleted || []).map((x) => x.message),
        ...(h.labelsAdded || []).map((x) => x.message),
        ...(h.labelsRemoved || []).map((x) => x.message),
      ]
      for (const m of msgs) {
        if (!m?.threadId) continue
        if (!touched.get(m.threadId)) touched.set(m.threadId, m.id || '')
      }
    }
    if (touched.size === 0) {
      historyId = newest
      return
    }

    // A conversation never downloaded: read only the From/To/Cc lines of one message to learn whether
    // it involves a client. (Most of these are newsletters, and this is what keeps them cheap.)
    const unknown = [...touched].filter(([tid, mid]) => !threads.has(tid) && mid)
    if (unknown.length > HEADER_FETCH_CAP) return restartFeed(newest)
    const addrsFor = new Map()
    let failure = null
    await mapLimit(unknown, FETCH_CONCURRENCY, async ([tid, mid]) => {
      try {
        const r = await pace(COST.meta).then(() => g.users.messages.get({ userId: 'me', id: mid, format: 'metadata', metadataHeaders: ['From', 'To', 'Cc'] }))
        addrsFor.set(tid, addrsOf(r.data.payload))
      } catch (e) {
        if (statusOf(e) !== 404) failure = failure || e // deleted since then: nothing to match
      }
    })
    // Do not move past changes that could not be read; the next look retries the same window.
    if (failure) throw failure

    for (const [tid] of touched) {
      const cached = threads.get(tid)
      if (cached) cached.stale = true
      log.push({ seq: ++seq, threadId: tid, addrs: new Set(cached ? cached.thread.participants : addrsFor.get(tid) || []) })
    }
    if (log.length > LOG_MAX) {
      log = log.slice(log.length - Math.floor(LOG_MAX / 2))
      logStart = log[0].seq
    }
    historyId = newest
  }

  // Bring the change feed up to date. Callers go on with what they have if this fails.
  function sync({ force = false } = {}) {
    if (syncing) return syncing
    if (!force && historyId && Date.now() - lastSyncAt < SYNC_MIN_GAP_MS) return Promise.resolve()
    syncing = pull().finally(() => {
      lastSyncAt = Date.now()
      syncing = null
    })
    return syncing
  }
  // After the CRM itself changes mail (send, read, star, draft), look again on the next request
  // instead of waiting out the few-second gap.
  function poke() {
    lastSyncAt = 0
  }
  // The last look failed (Gmail busy or offline). Saved copies are then shown WITH a note rather than
  // passed off as current, and a project tries its own search instead of trusting the saved copy.
  let syncFailed = null
  const quietSync = () =>
    sync().then(
      () => {
        syncFailed = null
      },
      (e) => {
        syncFailed = e
        warn('could not check for new mail:', e?.message || e)
      },
    )

  // Download conversations, reusing every one that has not changed. `listed` maps id -> Gmail's change
  // number from a search, when there was one. Returns id -> thread (null = gone) plus any failures.
  // `background` paces the downloads so they leave room for a project being opened (see createPacer).
  async function getThreads(ids, listed, { background = false } = {}) {
    const g = gmail()
    const mine = lower(await me())
    const out = new Map()
    const need = []
    for (const id of ids) {
      const c = threads.get(id)
      const hid = listed ? listed.get(id) : undefined
      if (c && !c.stale && (hid == null || hid === c.historyId)) {
        c.usedAt = Date.now()
        out.set(id, c.thread)
      } else need.push(id)
    }
    const errors = []
    await mapLimit(need, FETCH_CONCURRENCY, async (id) => {
      try {
        const full = await pace(COST.thread, { background }).then(() => g.users.threads.get({ userId: 'me', id, format: 'full' }))
        const msgs = full.data.messages || []
        const gone = msgs.length === 0 || msgs.every((m) => (m.labelIds || []).some((l) => l === 'TRASH' || l === 'SPAM'))
        const t = gone ? null : buildThread(full, mine)
        if (!t) {
          threads.delete(id)
          out.set(id, null)
          return
        }
        threads.set(id, { historyId: String(full.data.historyId || ''), thread: t, usedAt: Date.now(), stale: false })
        out.set(id, t)
      } catch (e) {
        if (statusOf(e) === 404) {
          threads.delete(id)
          out.set(id, null)
          return
        }
        errors.push(e)
      }
    })
    if (threads.size > THREAD_CACHE_MAX) {
      const oldest = [...threads].sort((a, b) => a[1].usedAt - b[1].usedAt).slice(0, threads.size - THREAD_CACHE_MAX)
      for (const [id] of oldest) threads.delete(id)
    }
    return { map: out, errors }
  }

  // ---- one client's emails (the project page, the daily report) ----
  const projects = new Map() // key -> { stamp, ids:Set, threads, at }
  const projectFlights = new Map()

  async function buildProject(key, emails, max) {
    const st = stamp()
    const q = emails.map((e) => `from:${e} OR to:${e}`).join(' OR ')
    await pace(COST.list)
    const list = await gmail().users.threads.list({ userId: 'me', q, maxResults: max })
    const listed = new Map((list.data.threads || []).map((t) => [t.id, String(t.historyId || '')]))
    const { map, errors } = await getThreads([...listed.keys()], listed)
    // A conversation that could not be downloaded would just be missing, which reads as "that email
    // never came". Fail instead, so the caller shows the last complete copy.
    if (errors.length) throw errors[0]
    const out = [...listed.keys()].map((id) => map.get(id)).filter(Boolean).sort((a, b) => b.lastTs - a.lastTs)
    projects.set(key, { stamp: st, ids: new Set(out.map((t) => t.id)), threads: out, at: Date.now() })
    return out
  }

  // Returns { threads, stale?, error?, asOf? }. Throws only when there is nothing at all to show.
  async function projectThreads(contactEmails, max = 10) {
    const emails = uniqueAddrs(contactEmails)
    if (emails.length === 0) return { threads: [] }
    const key = `${emails.join(' ')}|${max}`
    await quietSync()
    const c = projects.get(key)
    if (c && !syncFailed && Date.now() - c.at < PROJECT_MAX_AGE_MS && !changedSince(c.stamp, new Set(emails), c.ids)) {
      return { threads: c.threads, asOf: c.at }
    }
    if (!projectFlights.has(key)) {
      projectFlights.set(key, buildProject(key, emails, max).finally(() => projectFlights.delete(key)))
    }
    try {
      const out = await projectFlights.get(key)
      return { threads: out, asOf: Date.now() }
    } catch (e) {
      if (c) return { threads: c.threads, stale: true, error: String(e?.message || e), asOf: c.at }
      throw e
    }
  }

  // ---- the Inbox: every conversation with any active client ----
  //
  // A full build runs a search per six client addresses, and on 2026-12-11 Gmail's per-minute limit
  // cut one short partway through. So nothing is all-or-nothing here: an address whose search was
  // refused is simply left out of `addrs` and searched again on the next visit, and a conversation
  // that would not download is kept in `retry` and fetched again then. The Inbox shown meanwhile has
  // everything that did load.
  let inbox = null // { stamp, addrs:Set (searched), retry:Set (ids), threads, fullAt, at }
  let inboxFlight = null

  async function listFor(addrs) {
    const listed = new Map()
    const failed = []
    let error = null
    for (let i = 0; i < addrs.length; i += INBOX_CHUNK) {
      const chunk = addrs.slice(i, i + INBOX_CHUNK)
      const q = chunk.map((e) => `from:${e} OR to:${e}`).join(' OR ')
      try {
        await pace(COST.list, { background: true })
        const list = await gmail().users.threads.list({ userId: 'me', q, maxResults: 50 })
        for (const t of list.data.threads || []) if (!listed.has(t.id)) listed.set(t.id, String(t.historyId || ''))
      } catch (e) {
        failed.push(...chunk)
        error = error || e
      }
    }
    return { listed, failed, error }
  }

  const involves = (t, addrSet) => (t.participants || []).some((p) => addrSet.has(lower(p)))
  const newestFirst = (a, b) => (b.lastTs || 0) - (a.lastTs || 0)
  const msg = (e) => String(e?.message || e)

  async function fullInbox(emails, cap) {
    const st = stamp()
    const addrSet = new Set(emails)
    const { listed, failed, error: listError } = await listFor(emails)
    if (failed.length === emails.length) throw listError // nothing at all came back
    if (listed.size > INBOX_FETCH_CAP) warn(`inbox: ${listed.size} conversations found, downloading ${INBOX_FETCH_CAP}`)
    const ids = [...listed.keys()].slice(0, INBOX_FETCH_CAP)
    const { map, errors } = await getThreads(ids, listed, { background: true })
    const retry = new Set(ids.filter((id) => !map.has(id)))
    const out = ids.map((id) => map.get(id)).filter(Boolean).filter((t) => involves(t, addrSet)).sort(newestFirst).slice(0, cap)
    const failedSet = new Set(failed)
    const err = listError || errors[0]
    inbox = { stamp: st, addrs: new Set(emails.filter((e) => !failedSet.has(e))), retry, threads: out, fullAt: Date.now(), at: Date.now(), error: err ? msg(err) : null }
    return err ? { threads: out, error: msg(err) } : { threads: out }
  }

  async function updateInbox(emails, cap) {
    const addrSet = new Set(emails)
    const st = stamp()
    // Addresses not yet searched: a project or contact added since, or a search Gmail refused before.
    const pending = emails.filter((e) => !inbox.addrs.has(e))
    const { listed, failed, error: listError } = pending.length ? await listFor(pending) : { listed: new Map(), failed: [], error: null }
    // Conversations that changed since the last build and involve a client, plus any that would not
    // download last time.
    const current = new Set(inbox.threads.map((t) => t.id))
    const touched = changesSince(inbox.stamp, addrSet, current)
    const fetchIds = [...new Set([...listed.keys(), ...touched, ...inbox.retry])]
    const { map, errors } = await getThreads(fetchIds, listed, { background: true })
    const byId = new Map(inbox.threads.map((t) => [t.id, t]))
    const retry = new Set()
    for (const id of fetchIds) {
      if (!map.has(id)) {
        retry.add(id) // did not download: keep what was shown, try again next time
        continue
      }
      const t = map.get(id)
      if (t && involves(t, addrSet)) byId.set(id, t)
      else byId.delete(id)
    }
    // A project archived (or a contact unlinked) takes its conversations out of the Inbox.
    for (const [id, t] of byId) if (!involves(t, addrSet)) byId.delete(id)
    const out = [...byId.values()].sort(newestFirst).slice(0, cap)
    const failedSet = new Set(failed)
    const searched = new Set([...[...inbox.addrs].filter((e) => addrSet.has(e)), ...pending.filter((e) => !failedSet.has(e))])
    const err = listError || errors[0]
    inbox = { ...inbox, stamp: st, addrs: searched, retry, threads: out, at: Date.now(), error: err ? msg(err) : null }
    return err ? { threads: out, error: msg(err) } : { threads: out }
  }

  // Returns { threads, stale?, error?, asOf }. `cachedOnly` hands back the last Inbox at once, with no
  // Gmail call, when there is one (the page paints that first, then asks for the fresh one).
  async function inboxThreads(contactEmails, cap = 100, { cachedOnly = false } = {}) {
    const emails = uniqueAddrs(contactEmails)
    if (cachedOnly && inbox) return { threads: inbox.threads, asOf: inbox.at, cached: true, ...(inbox.error ? { error: inbox.error } : {}) }
    if (emails.length === 0) return { threads: [] }
    if (!inboxFlight) {
      inboxFlight = (async () => {
        await quietSync()
        if (syncFailed && inbox) {
          return { threads: inbox.threads, stale: true, error: String(syncFailed?.message || syncFailed), asOf: inbox.at }
        }
        const fresh = !inbox || Date.now() - inbox.fullAt > INBOX_FULL_EVERY_MS || inbox.stamp.epoch !== epoch || inbox.stamp.seq < logStart - 1
        const r = fresh ? await fullInbox(emails, cap) : await updateInbox(emails, cap)
        return { asOf: Date.now(), ...r }
      })().finally(() => {
        inboxFlight = null
      })
    }
    try {
      return await inboxFlight
    } catch (e) {
      if (inbox) return { threads: inbox.threads, stale: true, error: String(e?.message || e), asOf: inbox.at }
      throw e
    }
  }

  // For the unread badge: has anything touching these addresses changed since `st`?
  async function unreadStale(st, contactEmails) {
    await quietSync()
    return changedSince(st, new Set(uniqueAddrs(contactEmails)), null)
  }

  function reset() {
    historyId = null
    epoch++
    seq = 0
    log = []
    logStart = 1
    lastSyncAt = 0
    threads.clear()
    projects.clear()
    inbox = null
  }

  return { sync, poke, stamp, changedSince, projectThreads, inboxThreads, unreadStale, reset, _threads: threads }
}
