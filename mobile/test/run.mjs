import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
// fileURLToPath, not .pathname: the folder is "Bloom CRM", and .pathname keeps the space as %20.
const SD = fileURLToPath(new URL('.', import.meta.url))
process.argv[2] = SD + 'app.built.mjs'
await import('./harness.mjs')
const { __app } = await import('./app.built.mjs')
const { CALLS, FIXTURE_THREADS, SB_DOCS, sbFixtureReset, DAILY, GIGSUM, PLAYBOOK } = await import('./stub.mjs')
const CORE = await import('../showbuilder-core.js')

let fails = 0
const ok = (cond, label, extra) => {
  if (cond) console.log('  PASS  ' + label)
  else { fails++; console.log('  FAIL  ' + label + (extra ? '  <<' + extra + '>>' : '')) }
}
const text = () => document.querySelector('#view').textContent.replace(/\s+/g, ' ').trim()
const has = (s) => text().includes(s)

const PROJECT = {
  id: 'sarah-whitfield', client: 'Sarah Whitfield', bucket: 'active', stageId: 's2', status: '',
  eventType: 'Gala', eventDate: '2026-10-04', arrivalTime: '19:00', eventStartTime: '19:30',
  showStartTime: '20:30', eventLocation: '3001 Cameron Blvd, Durham, NC 27705', venueType: 'Hotel ballroom',
  indoorsOrOutdoors: 'Indoors', numberOfGuests: '250', ageOfGuests: 'Adults', performanceStyle: 'The formal show',
  totalFee: 2500, tips: null, mileage: null, vips: '', av: 'House PA', bookingSource: 'Referral',
  eventSummary: 'Black tie gala', eventDescription: 'A long write-up.', projectNotes: 'Park in deck B.',
  contactNames: 'Sarah Whitfield', contactEmails: 'sarah@duke.edu', contactPhones: '9195551234',
  flags: {}, activityLog: ['2026-09-01 Inquiry received'],
}
const BARE = { ...PROJECT, id: 'bare-project', client: 'Bare Project', eventDate: '', arrivalTime: '',
  eventStartTime: '', showStartTime: '', eventLocation: '', contactEmails: '', contactPhones: '', contactNames: '' }

const SNAP = {
  projects: [PROJECT, BARE],
  tasks: [
    { id: 't1', projectId: 'sarah-whitfield', title: 'Confirm AV with venue', dueDate: '2026-09-15', dueTime: '', done: false },
    { id: 't2', projectId: 'sarah-whitfield', title: 'Send invoice', dueDate: '', dueTime: '', done: true },
    { id: 't3', projectId: '', title: 'Order new deck', dueDate: '2026-09-25', dueTime: '09:00', done: false },
  ],
  payments: [], notifications: [], contacts: [], links: {}, finance: null,
  eventFieldLabels: {}, eventFieldHidden: [], eventFieldDeleted: [], customFields: [], customValues: {},
  structure: { umbrellas: [] },
}
__app.setSnap(SNAP)
__app.setStageMap({ s2: { name: 'Proposal sent', umbrella: 'Selling', color: '#c9a227' } })

const settle = () => new Promise((r) => setTimeout(r, 30))

console.log('\n== project detail: the day-of card ==')
__app.setTab('pipeline'); __app.setPtab('details')
__app.renderDetail('sarah-whitfield')
await settle()
ok(__app.getPtab() === 'details', 'Details is the tab that opens')
ok(has('Oct 4, 2026') || /Oct\s*4/.test(text()), 'event date is on screen', text().slice(0, 120))
ok(has('7:00 PM'), 'arrival time renders as 7:00 PM (from "19:00")')
ok(has('8:30 PM'), 'show time renders as 8:30 PM')
ok(has('3001 Cameron Blvd, Durham, NC 27705'), 'venue address is on screen')
ok(has('Directions'), 'Directions button exists')
const addrBtn = [...document.querySelectorAll('.do-addr')][0]
ok(!!addrBtn, 'the address itself is a tap target')
ok(has('(919) 555-1234'), 'phone is formatted for reading', text().slice(0,200))
const call = [...document.querySelectorAll('a[href^="tel:"]')][0]
ok(call && call.getAttribute('href') === 'tel:9195551234', 'tel: link carries the RAW number, not the formatted one')
ok(has('250'), 'guest count shown')
ok(has('The formal show'), 'performance style shown')

console.log('\n== free text where a time was expected (found on real data) ==')
const FREE = { ...PROJECT, id: 'free-text', client: 'Free Text',
  eventStartTime: 'Not locked in yet', showStartTime: 'Cocktail hour, around 6', arrivalTime: '17:45',
  venueType: 'NC State University Club. Mainly indoors, with an outdoor patio guests move between.',
  indoorsOrOutdoors: 'Mainly indoors, with an outdoor patio' }
SNAP.projects.push(FREE)
__app.renderDetail('free-text')
await settle()
ok(has('Not locked in yet'), 'a free-text event time is shown in full, not truncated')
ok(has('Cocktail hour, around 6'), 'and so is a free-text show time')
ok(has('5:45 PM'), 'a real clock time beside them still formats')
const frees = [...document.querySelectorAll('.do-time-v.free')]
ok(frees.length === 2, 'exactly the two free-text values get the wrapping treatment', String(frees.length))
ok(!document.querySelector('.do-time-v.free.miss'), 'a free-text value is not also flagged as missing')
const vmeta = document.querySelector('.do-vmeta').textContent
ok(vmeta.toLowerCase().split('mainly indoors').length === 2, 'indoors/outdoors is not repeated when venue type already says it', vmeta)
// And the other direction: when they genuinely differ, both are shown.
FREE.venueType = 'Hotel ballroom'
__app.renderDetail('free-text')
await settle()
ok(document.querySelector('.do-vmeta').textContent.includes('Hotel ballroom') &&
   document.querySelector('.do-vmeta').textContent.includes('Mainly indoors'),
   'but both are shown when they say different things', document.querySelector('.do-vmeta').textContent)
SNAP.projects.pop()

console.log('\n== maps links ==')
const m = __app.mapsLinks(' 3001 Cameron Blvd,\n Durham, NC 27705 ')
ok(m.apple.startsWith('maps://?daddr='), 'Apple Maps uses the custom scheme (so iOS hands it to Maps)')
ok(m.apple.includes('dirflg=d'), 'asks for driving directions, not a search pin')
ok(!m.apple.includes('\n'), 'newlines in the stored address are collapsed before encoding')
ok(m.googleWeb.startsWith('https://'), 'Google has an https fallback that always resolves')
ok(__app.mapsLinks('   ') === null, 'a blank address yields no link at all')

console.log('\n== blanks are called out, not hidden ==')
__app.renderDetail('bare-project')
await settle()
ok(has('No date set'), 'missing date says so')
ok(has('No venue address yet'), 'missing address says so')
ok(document.querySelectorAll('.do-time-v.miss').length === 3, 'all three missing times are flagged')
ok(!document.querySelector('a[href^="tel:"]'), 'no dead Call button when there is no phone number')

console.log('\n== what the client sent back ==')
__app.renderDetail('sarah-whitfield')
await settle()
ok(has('What they sent back'), 'the submitted-form section appears')
ok(has('Performance agreement'), 'the agreement PDF is reachable from Details')
ok(has('Signed'), 'it says it was signed')
// Removed 2026-10-24: the raw answers duplicated the event details, which the form now writes to.
ok(!has('Completed booking form'), 'there is no second copy of the answers under the details')
ok(!has('brand_new_question') && !has('an id with no label mapping'), 'and none of the raw answers are drawn, even hidden')

console.log('\n== fee write path (the bug that was found) ==')
CALLS.length = 0
console.log('\n== tasks ==')
__app.setDetail(null); __app.setTab('tasks'); __app.renderTasks()
await settle()
ok(has('Order new deck'), 'an unassigned task shows on the Tasks page')
ok(has('Confirm AV with venue'), 'a project task shows on the Tasks page')
ok(has('Done · 1'), 'completed tasks are reachable again', text().slice(-120))
const taskBody = document.querySelector('.taskbody')
taskBody.dispatchEvent(new window.Event('click'))
await settle()
ok(!!document.querySelector('.sheet'), 'tapping a task opens the editor')
const sheetTxt = document.querySelector('.sheet').textContent
ok(sheetTxt.includes('Tomorrow') && sheetTxt.includes('+1 week'), 'quick reschedule buttons are there')
ok(sheetTxt.includes('Delete task'), 'delete lives in the editor')
const btns = [...document.querySelectorAll('.sheet .do-alt')]
btns.find((b) => b.textContent === 'Tomorrow').dispatchEvent(new window.Event('click'))
const dIn = document.querySelector('.sheet input[type=date]')
const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1)
// Local date, not toISOString(): after 7 PM Eastern, UTC is already the next day and the test failed.
const iso = tomorrow.getFullYear() + '-' + String(tomorrow.getMonth() + 1).padStart(2, '0') + '-' + String(tomorrow.getDate()).padStart(2, '0')
ok(dIn.value === iso, 'Tomorrow sets the date to tomorrow', dIn.value + ' vs ' + iso)
btns.find((b) => b.textContent === 'Clear').dispatchEvent(new window.Event('click'))
ok(dIn.value === '', 'Clear empties the date')
;[...document.querySelectorAll('.sheet .btn-gold')].find((b) => b.textContent === 'Save').dispatchEvent(new window.Event('click'))
await settle()
const upd = CALLS.find((c) => c.name === 'updateTask')
ok(!!upd, 'Save calls updateTask')
ok(upd && upd.args[0].dueDate === '', 'clearing the date sends an empty STRING, not undefined', JSON.stringify(upd && upd.args[0]))
document.querySelectorAll('.sheet').forEach((s) => s.remove())

console.log('\n== a task has a length and Busy/Free (2026-11-12) ==')
CALLS.length = 0
__app.setDetail(null); __app.setTab('tasks'); __app.renderTasks()
await settle()
document.querySelector('#add-task').dispatchEvent(new window.Event('click'))
await settle()
const form = document.querySelector('.addform')
const [lenSel, busySel] = form.querySelectorAll('select')
ok(!!lenSel && !!busySel, 'the add form has a length and a Busy/Free choice')
ok(lenSel.value === '30' && busySel.value === 'free', 'they default to 30 min and Free', lenSel.value + ' ' + busySel.value)
ok(lenSel.disabled && busySel.disabled, 'both are greyed out until a time is picked')
const ntTime = form.querySelector('#nt-time')
ntTime.value = '14:00'; ntTime.dispatchEvent(new window.Event('input'))
ok(!lenSel.disabled && !busySel.disabled, 'picking a time switches them on')
form.querySelector('#nt-title').value = 'Call the venue'
lenSel.value = '15'; busySel.value = 'busy'
form.querySelector('#nt-save').dispatchEvent(new window.Event('click'))
await settle()
const added = CALLS.find((c) => c.name === 'addTask')
ok(added && added.args[0].durationMin === 15 && added.args[0].busy === true, 'Add task sends the length and Busy', JSON.stringify(added && added.args[0]))
CALLS.length = 0
const t3 = SNAP.tasks.find((t) => t.id === 't3')
t3.durationMin = 30; t3.busy = false
__app.renderTasks()
await settle()
const t3body = [...document.querySelectorAll('.taskbody')].find((b) => b.textContent.includes('Order new deck'))
ok(t3body.textContent.includes('9:00 AM · 30 min') && !t3body.textContent.includes('Busy'), 'a free timed task shows its length and no Busy mark', t3body.textContent)
t3body.dispatchEvent(new window.Event('click'))
await settle()
const [eLen, eBusy] = document.querySelectorAll('.sheet select')
ok(eLen && eLen.value === '30' && eBusy.value === 'free' && !eLen.disabled, 'the editor shows the saved length and Free, switched on')
eLen.value = '60'; eBusy.value = 'busy'
;[...document.querySelectorAll('.sheet .btn-gold')].find((b) => b.textContent === 'Save').dispatchEvent(new window.Event('click'))
await settle()
const upd2 = CALLS.find((c) => c.name === 'updateTask')
ok(upd2 && upd2.args[0].durationMin === 60 && upd2.args[0].busy === true, 'Save sends the new length and Busy', JSON.stringify(upd2 && upd2.args[0]))
document.querySelectorAll('.sheet').forEach((s) => s.remove())
t3.durationMin = 30; t3.busy = false

console.log('\n== the gig summary (2026-11-14) ==')
CALLS.length = 0
GIGSUM.rows = {}
__app.setTab('pipeline'); __app.setPtab('details'); __app.renderDetail('sarah-whitfield')
await settle()
const gsBtn = [...document.querySelectorAll('#view .gs-btn')].find((b) => b.textContent.includes('Gig summary'))
ok(!!gsBtn, 'every project page has a Gig summary button')
gsBtn.dispatchEvent(new window.Event('click'))
await settle()
ok(!!document.querySelector('.gs-sheet'), 'tapping it opens the summary over the page')
ok(CALLS.some((c) => c.name === 'requestGigSummary' && c.args[0] === 'sarah-whitfield'), 'with nothing saved yet, it asks the Mac to write one')
ok(document.querySelector('.gs-sheet').textContent.includes('Claude is reading this project'), 'and says the summary is being written')
document.querySelectorAll('.gs-sheet').forEach((x) => x.remove())
GIGSUM.rows['sarah-whitfield'] = { status: 'ready', generatedAt: '2026-11-14T19:50:22.000Z', error: '', summary: {
  headline: "Saturday, October 4: Sarah Whitfield's gala", overview: 'Mingling magic at a black tie gala.',
  schedule: [{ time: '5:00 PM', what: 'Leave home' }, { time: '7:00 PM', what: 'Arrive' }],
  location: { venue: 'Hotel ballroom', address: '3001 Cameron Blvd, Durham, NC 27705', details: ['Indoors'] },
  performance: ['Mingling magic, 90 minutes'], notes: ['No AV: bring the speaker'],
  contacts: [{ name: 'Sarah Whitfield', role: 'Client', phone: '(919) 555-1234' }], collect: '', missing: ['On-site contact'] } }
CALLS.length = 0
gsBtn.dispatchEvent(new window.Event('click'))
await settle()
const gsTxt = document.querySelector('.gs-sheet').textContent
ok(gsTxt.includes("Saturday, October 4: Sarah Whitfield's gala"), 'a saved summary shows straight away')
ok(gsTxt.includes('Generated Saturday, November 14, 2026 at 2:50 PM'), 'with the date and time it was written at the top', gsTxt.slice(0, 160))
ok(!CALLS.some((c) => c.name === 'requestGigSummary'), 'opening it again does not write a new one')
ok(gsTxt.includes('No AV: bring the speaker') && gsTxt.includes('Still missing') && gsTxt.includes('7:00 PM'), 'schedule, notes and missing details are shown')
const gsTel = document.querySelector('.gs-sheet a.gs-tel')
ok(gsTel && gsTel.getAttribute('href') === 'tel:9195551234', 'a contact number is a tap-to-call link')
ok(!!document.querySelector('.gs-sheet a.gs-addr'), 'the address opens in Maps')
document.querySelector('.gs-sheet .gs-regen').dispatchEvent(new window.Event('click'))
await settle()
ok(CALLS.some((c) => c.name === 'requestGigSummary'), 'Regenerate asks for a new one')
const gsTxt2 = document.querySelector('.gs-sheet').textContent
ok(gsTxt2.includes("Sarah Whitfield's gala") && gsTxt2.includes('Writing a new summary'), 'the old summary stays up while the new one is written')
document.querySelectorAll('.gs-sheet').forEach((x) => x.remove())
__app.handleWidgetLink('bloomcrm://project/sarah-whitfield/summary')
await settle()
ok(__app.getDetail() === 'sarah-whitfield' && !!document.querySelector('.gs-sheet'), 'the Gigs widget Summary link opens the project with its summary on top')
document.querySelectorAll('.gs-sheet').forEach((x) => x.remove())

console.log('\n== inbox is scoped to contacts on ACTIVE projects ==')
CALLS.length = 0
__app.setDetail(null); __app.setTab('inbox'); __app.renderInbox()
await settle()
const q = CALLS.find((c) => c.name === 'gmailList')
ok(Array.isArray(q.args[0]), 'the inbox sends chunked queries, not one string')
const joined = q.args[0].join(' ')
ok(!/in:inbox/.test(joined), 'it never asks for the whole mailbox', joined)
ok(/from:\{[^}]*sarah@duke\.edu/.test(joined), "an active project's contact is in the query", joined)
ok(/to:\{[^}]*sarah@duke\.edu/.test(joined), 'and so is the same address under to:, so his sent mail counts')
ok(has('Sarah Whitfield'), 'a thread renders')
ok(document.querySelectorAll('.mailrow.unread').length === 1, 'exactly the unread thread is marked unread')
ok(document.querySelector('.mailproj').textContent === 'Sarah Whitfield', 'a thread is matched to its project')
;[...document.querySelectorAll('.segb')].find((b) => b.textContent === 'Unread').dispatchEvent(new window.Event('click'))
await settle()
const q2 = CALLS.filter((c) => c.name === 'gmailList').pop()
ok(q2.args[0].every((x) => x.startsWith('is:unread ')), 'Unread prefixes every chunk', JSON.stringify(q2.args[0]))
ok(!/in:inbox/.test(q2.args[0].join(' ')), 'and still never widens to the whole mailbox')
;[...document.querySelectorAll('.segb')].find((b) => b.textContent === 'All').dispatchEvent(new window.Event('click'))
await settle()

console.log('\n== the query is built from ACTIVE projects only ==')
const ARCHIVED = { ...PROJECT, id: 'old-client', client: 'Old Client', bucket: 'archived', contactEmails: 'archived@example.com' }
SNAP.projects.push(ARCHIVED)
const built = __app.buildClientMailQueries('')
ok(built.join(' ').includes('sarah@duke.edu'), 'an active contact is included')
ok(!built.join(' ').includes('archived@example.com'), 'an ARCHIVED project\'s contact is not', built.join(' '))
SNAP.projects.pop()
// Nobody to search for must mean an empty list, never a fallback that reopens the whole mailbox.
const keptProjects = SNAP.projects
SNAP.projects = [{ ...BARE, bucket: 'active' }]
ok(__app.buildClientMailQueries('').length === 0, 'no addresses yields NO query rather than a broad one')
__app.setTab('inbox'); __app.renderInbox()
await settle()
ok(has('nobody to show mail from'), 'and the page says why instead of showing junk')
SNAP.projects = keptProjects
// An address with a space would break out of Gmail's brace group and silently widen the search.
SNAP.projects.push({ ...PROJECT, id: 'bad-addr', client: 'Bad', bucket: 'active', contactEmails: 'not an email, {evil}' })
ok(!__app.buildClientMailQueries('').join(' ').match(/[{][^}]*\s(not|evil)/), 'a malformed address cannot escape the brace group')
SNAP.projects.pop()

console.log('\n== the row names the CLIENT, never Michael ==')
__app.setTab('inbox'); __app.renderInbox()
await settle()
const rows = [...document.querySelectorAll('.mailrow')]
const mine = rows.find((x) => x.textContent.includes('Booking details'))
ok(!!mine, 'the thread whose newest message is his own reply is in the list')
ok(!mine.querySelector('.mailfrom').textContent.includes('Michael Bloemeke'),
   'and it does NOT show his own name', mine.querySelector('.mailfrom').textContent)
ok(mine.querySelector('.mailfrom').textContent.includes('sarah@duke.edu'), 'it shows the client instead')
ok(!!mine.querySelector('.mailto'), 'marked "To" so an outbound thread still reads differently')
const inbound = rows.find((x) => x.textContent.includes('Magic for the gala'))
ok(!inbound.querySelector('.mailto'), 'an inbound thread is not marked To')
ok(inbound.querySelector('.mailfrom').textContent.includes('Sarah Whitfield'), 'and still shows the sender')

console.log('\n== opening a thread marks it read (2026-10-24) ==')
CALLS.length = 0
document.querySelector('.mailrow.unread').dispatchEvent(new window.Event('click'))
await settle()
ok(!!document.querySelector('.sheet'), 'the thread opens')
ok(document.querySelector('.sheet').textContent.includes('What time would you arrive'), 'the body is readable')
const marked = CALLS.find((c) => c.name === 'gmailMarkRead')
ok(!!marked && marked.args[0] === FIXTURE_THREADS[0].threadId, 'opening it marks that thread read in Gmail')
ok(!document.querySelector('.sheet').textContent.includes('Mark read'), 'there is no Mark read button any more')
ok(FIXTURE_THREADS[0].unread === false, 'and the app treats it as read straight away')
// Gmail's search can still call it unread for a few seconds; the app must not believe that.
FIXTURE_THREADS[0].unread = true
__app.mailForget()
document.querySelector('.sheet .sheet-x').dispatchEvent(new window.Event('click'))
await settle()
ok(!document.querySelector('.mailrow.unread'), 'closing it repaints the Inbox with the thread no longer bold, even if Gmail lags')
// A NEW message in that thread is newer than what he read, so it is unread again.
FIXTURE_THREADS[0].ts += 60000; FIXTURE_THREADS[0].unread = true // Gmail hands back fresh objects; the stub reuses one
__app.mailForget(); __app.renderInbox(); await settle()
ok(!!document.querySelector('.mailrow.unread'), 'a newer message in the same thread shows as unread again')
FIXTURE_THREADS[0].ts -= 60000
__app.forgetReadHere(); __app.mailForget(); __app.renderInbox(); await settle()
// Open it again for the reply below, then put the fixture back so later sections see it unread.
document.querySelector('.mailrow.unread').dispatchEvent(new window.Event('click'))
await settle()
FIXTURE_THREADS[0].unread = true
__app.forgetReadHere(); __app.mailForget()

console.log('\n== replying ==')
;[...document.querySelectorAll('.sheet .btn-gold')].find((b) => b.textContent === 'Reply').dispatchEvent(new window.Event('click'))
await settle()
const compose = document.querySelector('.sheet')
ok(compose.textContent.includes('Reply'), 'the composer opens as a reply')
const toIn = compose.querySelector('input[type=email]')
ok(toIn.value === 'sarah@duke.edu', 'it is addressed back to the sender', toIn.value)
const subIn = [...compose.querySelectorAll('input.search')].find((i) => i.type !== 'email')
ok(subIn.value === 'Re: Magic for the gala', 'the subject is not double-prefixed', subIn.value)
ok(!!compose.querySelector('[data-crm-signature]'), 'Settings has the signature on, so a new email starts with it ticked')
compose.querySelector('.rte').insertAdjacentHTML('afterbegin', '<p>I will be there at 7.</p>')
CALLS.length = 0
const sendBtn = [...compose.querySelectorAll('.btn-gold')].find((b) => b.textContent === 'Send')
sendBtn.dispatchEvent(new window.Event('click'))
ok(sendBtn.disabled === true, 'Send disables itself so a double tap cannot send twice')
await settle()
const sent = CALLS.find((c) => c.name === 'sendEmail')
ok(!!sent, 'sendEmail was called')
ok(sent && sent.args[0].to.join(',') === 'sarah@duke.edu', 'to the right person', sent && sent.args[0].to)
ok(sent && !!sent.args[0].threadId, 'a reply carries its threadId, so it lands IN the conversation')
ok(sent && sent.args[0].html.includes('I will be there at 7.') && sent.args[0].html.includes('data-crm-signature'), 'the HTML body goes out with the signature block in it')
ok(CALLS.some((c) => c.name === 'gmailMarkRead'), 'replying DOES mark the thread read')
document.querySelectorAll('.sheet').forEach((s) => s.remove())

console.log('\n== templates ==')
__app.openCompose({ project: PROJECT })
await settle()
let c3 = document.querySelector('.sheet')
;[...c3.querySelectorAll('.cmp-pick')].find((b) => b.textContent.includes('Template')).dispatchEvent(new window.Event('click'))
await settle()
const tplSheet = [...document.querySelectorAll('.sheet')].pop()
ok(tplSheet.textContent.includes('Ghostbusters') && tplSheet.textContent.includes('Misc'), 'the Mac\'s template folders are offered')
;[...tplSheet.querySelectorAll('.actrow')].find((b) => b.textContent.includes('Back to the Future')).dispatchEvent(new window.Event('click'))
await settle()
const subj3 = [...c3.querySelectorAll('input.search')].find((i) => i.type !== 'email')
ok(subj3.value === 'You Made A Great Call', 'picking a template fills the subject', subj3.value)
const rte3 = c3.querySelector('.rte')
ok(rte3.textContent.includes('Hello Sarah,'), 'the client\'s first name fills itself in', rte3.textContent.slice(0, 40))
ok(!!rte3.querySelector('span.merge-field[data-note]'), 'write-in placeholders stay as red chips')
ok(!!rte3.querySelector('img[data-crm-gif="back-to-the-future"]'), 'the GIF comes with it, tagged for embedding')
ok(!!rte3.querySelector('[data-crm-signature]'), 'the signature survives the template swap')
c3.querySelector('input[type=email]').value = 'sarah@duke.edu'
CALLS.length = 0
const send3 = [...c3.querySelectorAll('.btn-gold')].find((b) => b.textContent === 'Send')
send3.dispatchEvent(new window.Event('click'))
await settle()
ok(!CALLS.some((c) => c.name === 'sendEmail'), 'unfilled placeholders stop the first Send')
ok(c3.querySelector('.cmp-status').textContent.includes('the event'), 'and say which ones', c3.querySelector('.cmp-status').textContent)
// Fill one by tapping it.
rte3.querySelector('span.merge-field[data-note]').dispatchEvent(new window.Event('click', { bubbles: true }))
await settle()
const fill = [...document.querySelectorAll('.sheet')].pop()
fill.querySelector('input.search').value = 'the gala'
;[...fill.querySelectorAll('.btn-gold')].find((b) => b.textContent === 'Use this').dispatchEvent(new window.Event('click'))
await settle()
ok(rte3.textContent.includes('after the gala'), 'tapping a chip fills it with real words', rte3.textContent.slice(0, 120))
send3.dispatchEvent(new window.Event('click'))
await settle()
send3.dispatchEvent(new window.Event('click'))
await settle()
ok(CALLS.some((c) => c.name === 'sendEmail'), 'a second Send goes out as-is, like the Mac')
document.querySelectorAll('.sheet').forEach((s) => s.remove())

console.log('\n== drafts ==')
__app.openCompose({ project: PROJECT })
await settle()
const c4 = document.querySelector('.sheet')
CALLS.length = 0
c4.querySelector('.rte').insertAdjacentHTML('afterbegin', '<p>Thinking out loud</p>')
c4.querySelector('.rte').dispatchEvent(new window.Event('input'))
await new Promise((r) => setTimeout(r, 1400))
await settle()
const sv = CALLS.find((c) => c.name === 'gmailSaveDraft')
ok(!!sv, 'a project email autosaves as a Gmail draft')
ok(sv && sv.args[0].html.includes('Thinking out loud') && !sv.args[0].draftId, 'a new draft, with its HTML')
ok(c4.textContent.includes('Discard draft') && c4.textContent.includes('Saved to Gmail drafts'), 'and offers Discard once it exists')
document.querySelectorAll('.sheet').forEach((s) => s.remove())

console.log('\n== a Gmail draft opens and sends as itself ==')
CALLS.length = 0
__app.openCompose({ project: PROJECT, draftId: 'draft-9' })
await settle()
const c5 = document.querySelector('.sheet')
ok(CALLS.some((c) => c.name === 'gmailGetDraft' && c.args[0] === 'draft-9'), 'the draft is read from Gmail')
ok(c5.querySelector('.rte').innerHTML.includes('Half written') && [...c5.querySelectorAll('input')].some((i) => i.value === 'Quick question'), 'its subject and message fill the composer')
ok(c5.textContent.includes('run-of-show.pdf'), 'a file attached in Gmail shows as an attachment')
;[...c5.querySelectorAll('.btn-gold')].find((b) => b.textContent === 'Send').dispatchEvent(new window.Event('click'))
await settle()
const sendCall = CALLS.find((c) => c.name === 'sendEmail')
ok(sendCall && sendCall.args[0].draftId === 'draft-9' && sendCall.args[0].keepGmailAttachments.length === 1, 'Send sends that Gmail draft, attachment kept')
document.querySelectorAll('.sheet').forEach((s) => s.remove())

console.log('\n== compose validation ==')
__app.openCompose({ project: PROJECT })
await settle()
const c2 = document.querySelector('.sheet')
ok(c2.textContent.includes('sarah@duke.edu'), "the project's address is offered as a one-tap chip")
CALLS.length = 0
;[...c2.querySelectorAll('.btn-gold')].find((b) => b.textContent === 'Send').dispatchEvent(new window.Event('click'))
await settle()
ok(!CALLS.some((c) => c.name === 'sendEmail'), 'an empty compose does not send')
document.querySelectorAll('.sheet').forEach((s) => s.remove())

console.log('\n== project email tab ==')
CALLS.length = 0
__app.setTab('pipeline'); __app.setPtab('email')
__app.renderDetail('sarah-whitfield')
await settle()
const mq = CALLS.find((c) => c.name === 'gmailList')
ok(mq && mq.args[0] === '(from:sarah@duke.edu OR to:sarah@duke.edu)', 'the query is parenthesised so OR binds correctly', mq && mq.args[0])
ok(has('Write'), 'there is a Write button on the project')
ok(has('Quick question') && has('Drafts'), 'saved drafts show on the project Email tab')
__app.setPtab('email')
__app.renderDetail('bare-project')
await settle()
ok(has('No email address on this project'), 'a project with no address explains itself')

console.log('\n== unread badge ==')
await __app.refreshUnreadMail()
await settle()
const badge = document.querySelector('#nav-badge-inbox')
// The count is the number of unread threads the list will show (one in the fixture), never Gmail's
// loose estimate: the Home tile once said 0 while its own list showed 3 (2026-10-24).
ok(badge.textContent === '1', 'the drawer badge shows the unread count', badge.textContent)
ok(!badge.classList.contains('hidden'), 'and is visible')
{
  // The Home tile's list draws from the count's own fetch: no second Gmail call, no "Loading mail…".
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  __app.setDetail(null); __app.setTab('home'); __app.render(); await settle()
  ok(document.querySelector('.statcard.s-mail .n').textContent === '1', 'the Home tile shows the same number')
  CALLS.length = 0
  __app.openHomeSheet('mail')
  const sh = document.querySelector('.home-sheet')
  ok(!sh.textContent.includes('Loading mail'), 'the list appears at once, from the count\'s fetch')
  ok(sh.querySelectorAll('.mailrow').length === 1 && sh.textContent.includes('Magic for the gala'), 'and lists the same unread thread')
  ok(!CALLS.some((c) => c.name === 'gmailList' || c.name === 'gmailUnread'), 'without fetching again while the count is fresh')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  // Before the projects load there are no client addresses, so a count then would be a false 0.
  const saved = __app.getSnap()
  __app.setSnapRaw(null)
  CALLS.length = 0
  await __app.refreshUnreadMail()
  ok(!CALLS.some((c) => c.name === 'gmailUnread'), 'no count is taken before the projects have loaded')
  __app.setSnapRaw(saved)
}

console.log('\n== proposals ==')
CALLS.length = 0
__app.setDetail(null); __app.setTab('proposals'); __app.renderProposals()
await settle()
ok(has('Proposal template') && has('Booking form template'), 'the two templates are at the top')
ok(has('Out now'), 'proposals still in play are grouped first')
ok(has('Settled'), 'resolved ones are grouped after')
ok(has('Sarah Whitfield') && has('Vijay Rao'), 'both proposals render')
ok(has('6 views'), 'the view count is shown')
ok(has('Never opened.'), 'a proposal nobody opened says so plainly')
ok(has('Went with a band'), 'the archive reason is carried through')
ok(has('Fell through'), 'a lost deal is labelled')
ok(has('Live'), 'link state is shown separately from deal outcome')
const previews = [...document.querySelectorAll('.propcard button.do-go')]
ok(previews.length === 3, 'every proposal has a Preview button', String(previews.length))
ok([...document.querySelectorAll('#view a')].length === 0, 'and nothing on the page is an <a> that would leave the app')
ok(!document.querySelector('#view').innerHTML.includes('SECRETKEY'), 'the admin key is never rendered into the page')
// Preview opens IN the app, framing the flagged URL.
previews.find((b) => b.closest('.propcard').textContent.includes('Vijay Rao')).dispatchEvent(new window.Event('click'))
await settle()
const pane = document.querySelector('.previewpane')
ok(!!pane, 'Preview opens a pane inside the CRM rather than handing off to a browser')
const frame = pane.querySelector('iframe.pv-frame')
ok(!!frame, 'with the real page in an iframe')
ok(frame.src.includes('preview=1'), 'framing the FLAGGED url')
ok(frame.src.includes('&k=SECRETKEY'), 'and a taken-down proposal gets the admin key too', frame.src)
ok(pane.textContent.includes('Not counted as a view'), 'and it says so on screen')
pane.querySelector('.pv-back').dispatchEvent(new window.Event('click'))
await settle()
ok(!document.querySelector('.previewpane'), 'Back closes it')
ok(!document.body.classList.contains('previewing'), 'and unlocks the page behind it')
// The templates too.
;[...document.querySelectorAll('#view .do-alt')].find((b) => b.textContent === 'Proposal template').dispatchEvent(new window.Event('click'))
await settle()
const tpane = document.querySelector('.previewpane')
ok(!!tpane && tpane.querySelector('iframe').src.includes('demo=1'), 'the template opens in the pane too', tpane && tpane.querySelector('iframe').src)
ok(!tpane.querySelector('.pv-copy'), 'a template has no client link to copy')
tpane.remove(); document.body.classList.remove('previewing')
// Copy hands over the clean one.
let copied = null
window.navigator.clipboard = { writeText: (t) => { copied = t; return Promise.resolve() } }
// Copy on EVERY card, not just one: the invariant is that none of them ever hands over a flagged URL.
const cards = [...document.querySelectorAll('.propcard')]
const copiedAll = []
for (const card of cards) {
  copied = null
  ;[...card.querySelectorAll('.do-alt')].find((b) => b.textContent === 'Copy link').dispatchEvent(new window.Event('click'))
  await settle()
  copiedAll.push(copied)
}
ok(copiedAll.length === 3 && copiedAll.every((u) => u && !/preview=1|[?&]k=/.test(u)),
   'Copy gives the CLEAN link on every card, with no flags', JSON.stringify(copiedAll))
ok(copiedAll.includes('https://michaelbloemeke.com/proposal/?t=ABC'), 'and it is the real client URL')
;[...document.querySelectorAll('.segb')].find((b) => b.textContent === 'Booking forms').dispatchEvent(new window.Event('click'))
await settle()
ok(has('3 views') && !has('Vijay Rao'), 'the Booking forms tab shows forms, not proposals')
ok([...document.querySelectorAll('.propcard a.do-go')].every((a) => a.href.includes('preview=1')), 'booking form previews are flagged too')

console.log('\n== pipeline ==')
// Earlier tests edited the task fixture (the editor test cleared its due date), so restore a known
// overdue task rather than depending on test order.
SNAP.tasks[0].dueDate = '2026-09-15'; SNAP.tasks[0].dueTime = ''; SNAP.tasks[0].done = false
__app.setDetail(null); __app.setTab('pipeline'); __app.renderPipeline()
await settle()
ok(has('Sarah Whitfield'), 'an active project shows on the pipeline')
ok(/in \d+ days|Today|Tomorrow|days ago/.test(text()), 'the card says how far off the event is', text().slice(0,200))
ok(has('1 due'), 'a project with a due task is marked')
await __app.refreshUnreadMail()
await settle()
__app.renderPipeline()
await settle()
ok(document.querySelectorAll('.cmark-mail').length === 1, 'after the poll, the client with unread mail is marked')
ok(document.querySelector('.cmark-mail').textContent === '1 unread', 'and it says how many', document.querySelector('.cmark-mail')?.textContent)
const bad = [...document.querySelectorAll('.card')].filter(c => c.textContent.includes('Bare Project') && c.querySelector('.cmark-mail'))
ok(bad.length === 0, 'a client with no matching mail is NOT marked')

console.log('\n== proposal on the project page ==')
__app.setTab('pipeline'); __app.setPtab('booking')
__app.renderDetail('sarah-whitfield')
await settle()
ok(has('Proposal'), 'the proposal section appears on the Booking tab')
ok(has('Opened 6×'), 'with its view count')
ok(has('Live'), 'and its link state')
const pvBtn = [...document.querySelectorAll('#view button.do-go')].find(b => b.textContent === 'Open preview')
ok(!!pvBtn, 'it has a Preview button')
pvBtn.dispatchEvent(new window.Event('click'))
await settle()
const ppane = document.querySelector('.previewpane')
ok(!!ppane, 'which opens inside the CRM, not in a browser')
ok(ppane.querySelector('iframe').src.includes('preview=1'), 'framing the flagged url', ppane.querySelector('iframe').src)
ok(ppane.textContent.includes(PROJECT.client) || ppane.querySelector('.pv-back').textContent.includes(PROJECT.client),
   'and Back names the project he came from', ppane.querySelector('.pv-back').textContent)
ppane.remove(); document.body.classList.remove('previewing')
__app.setPtab('booking')
__app.renderDetail('bare-project')
await settle()
// Not a text search: "Proposal sent" is this project's STAGE and appears in the header regardless.
// The question is whether the proposal CARD was drawn.
// As on the Mac's ProposalCard: a project with no proposal offers to start one, rather than hiding.
ok([...document.querySelectorAll('#view button')].some((b) => b.textContent === 'Start a proposal'), 'a project with no proposal offers Start a proposal')
__app.setPtab('booking'); __app.renderDetail('sarah-whitfield')
await settle()
ok([...document.querySelectorAll('#view .section-label')].map(e => e.textContent.trim()).includes('Proposal'),
   'and a project WITH one does get the section')

console.log('\n== new project carries a lead source ==')
CALLS.length = 0
__app.setDetail(null); __app.setTab('pipeline')
__app.openNewProject()
await settle()
const np = document.querySelector('.sheet')
const srcSel = np.querySelector('#np-src')
ok(!!srcSel, 'there is a lead-source control on the create form')
ok([...srcSel.options].map(o => o.value).join('|') === '|Google/Web|Bark|The Bash|GigSalad|In Person|Referral|Instagram/TikTok|Other',
   'its options are exactly the eight canonical sources, plus a blank', [...srcSel.options].map(o => o.value).join('|'))
np.querySelector('#np-name').value = 'Test Client'
srcSel.value = 'GigSalad'
;[...np.querySelectorAll('.btn-gold')].find(b => b.textContent === 'Create project').dispatchEvent(new window.Event('click'))
await settle()
const created = CALLS.find(c => c.name === 'createProject')
ok(created && created.args[0].bookingSource === 'GigSalad', 'the chosen source reaches createProject', JSON.stringify(created && created.args[0].bookingSource))
document.querySelectorAll('.sheet').forEach(s => s.remove())

console.log('\n== APNs token refresh on launch ==')
// A fake Capacitor Push plugin that records what the app asked it to do.
let push
const fakePush = (permission) => {
  const listeners = {}
  push = { asked: [], registered: false, listeners,
    addListener: (n, cb) => { listeners[n] = cb },
    requestPermissions: () => { push.asked.push('request'); return Promise.resolve({ receive: permission }) },
    checkPermissions: () => { push.asked.push('check'); return Promise.resolve({ receive: permission }) },
    register: () => { push.registered = true; return Promise.resolve() } }
  window.Capacitor = { isNativePlatform: () => true, Plugins: { PushNotifications: push } }
  return push
}
const alerts = []
globalThis.alert = (m) => alerts.push(m)
window.localStorage.setItem('mcrm_push', '1')

fakePush('granted')
CALLS.length = 0; alerts.length = 0
__app.refreshNativePushToken()
await settle()
ok(push.asked.join() === 'check', 'the silent refresh CHECKS permission, never prompts for it', push.asked.join())
ok(push.registered, 'and it does re-register with APNs on launch')
push.listeners.registration({ value: 'FRESHTOKEN' })
await settle()
const saved = CALLS.find((c) => c.name === 'saveNativePushToken')
ok(saved && saved.args[0] === 'FRESHTOKEN', 'whatever token iOS returns is saved', JSON.stringify(saved && saved.args[0]))
ok(alerts.length === 0, 'and the whole thing is silent', JSON.stringify(alerts))

// Permission revoked in Settings: the bell must come back rather than the app pretending it is on.
fakePush('denied')
CALLS.length = 0; alerts.length = 0
window.localStorage.setItem('mcrm_push', '1')
__app.refreshNativePushToken()
await settle()
ok(window.localStorage.getItem('mcrm_push') !== '1', 'notifications turned off in Settings puts the bell back')
ok(alerts.length === 0, 'without nagging him about it', JSON.stringify(alerts))

// Never opted in: the silent path must not register or prompt behind his back.
fakePush('granted')
CALLS.length = 0; alerts.length = 0
window.localStorage.removeItem('mcrm_push')
__app.refreshNativePushToken()
await settle()
ok(!push.registered && push.asked.length === 0, 'a device that never opted in is left alone')

// The bell itself still asks out loud.
fakePush('granted')
CALLS.length = 0; alerts.length = 0
__app.registerNativePush({ loud: true })
await settle()
ok(push.asked.join() === 'request', 'tapping the bell REQUESTS permission', push.asked.join())
push.listeners.registration({ value: 'BELLTOKEN' })
await settle()
ok(alerts.some((m) => /Notifications are on/.test(m)), 'and says so', JSON.stringify(alerts))
delete window.Capacitor

console.log('\n== small helpers ==')
ok(__app.fmtTime('19:05') === '7:05 PM', 'fmtTime 19:05')
ok(__app.fmtTime('00:30') === '12:30 AM', 'fmtTime midnight half hour')
ok(__app.fmtTime('12:00') === '12:00 PM', 'fmtTime noon')
ok(__app.fmtTime('5ish') === '5ish', 'fmtTime passes free text through untouched')
ok(__app.fmtTime('') === '', 'fmtTime blank stays blank')
ok(__app.fmtPhoneDisplay('19195551234') === '(919) 555-1234', 'an 11-digit number with a leading 1')
ok(__app.fmtPhoneDisplay('+44 20 7946 0958') === '+44 20 7946 0958', 'a non-US number is left alone')
const t0 = new Date(); const d = (n) => { const x = new Date(t0); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0') }
ok(__app.countdownText(d(0)) === 'Today', 'countdown today')
ok(__app.countdownText(d(1)) === 'Tomorrow', 'countdown tomorrow')
ok(__app.countdownText(d(12)) === 'in 12 days', 'countdown future')
ok(__app.countdownText(d(-3)) === '3 days ago', 'countdown past')
ok(__app.projectEmails(PROJECT).join() === 'sarah@duke.edu', 'projectEmails reads the project column')

console.log('\n== home: each tile opens its own list ==')
{
  // Known task states relative to TODAY, whatever day the suite runs.
  const today = d(0)
  const GIG = { ...PROJECT, id: 'gig-soon', client: 'Gig Soon', eventDate: d(3), contactEmails: '' }
  const FAR = { ...PROJECT, id: 'gig-far', client: 'Gig Far Off', eventDate: d(20), contactEmails: '' }
  const saved = { projects: SNAP.projects, tasks: SNAP.tasks }
  SNAP.projects = [...saved.projects, GIG, FAR]
  SNAP.tasks = [
    { id: 'h1', projectId: 'gig-soon', title: 'Old overdue thing', dueDate: d(-5), dueTime: '', done: false },
    { id: 'h2', projectId: 'gig-soon', title: 'Today with no time', dueDate: today, dueTime: '', done: false },
    { id: 'h3', projectId: 'gig-soon', title: 'Tomorrow thing', dueDate: d(1), dueTime: '', done: false },
    { id: 'h4', projectId: 'gig-soon', title: 'Done yesterday', dueDate: d(-1), dueTime: '', done: true },
  ]
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  __app.setDetail(null); __app.setTab('home'); __app.render()
  await settle()
  ok(document.querySelectorAll('.statcard:not(.dr-open)').length === 6, 'Home shows the four tiles plus the Mac\'s money and daily-duties tiles')
  ok(!!document.querySelector('.statcard.s-duty') && document.querySelector('.statcard.s-duty .n').textContent === '0/3', 'daily duties start at 0 of the three defaults')
  ok(!has('Needs attention') && !has('Next 7 days') && document.querySelectorAll('#view .card').length === 0,
     'and nothing under them (On my plate was removed 2026-12-09)')
  const tile = (label) => [...document.querySelectorAll('.statcard')].find((c) => c.textContent.includes(label))
  ok(tile('Overdue tasks').querySelector('.n').textContent === '1', 'the overdue tile counts one')

  tile('Overdue tasks').dispatchEvent(new window.Event('click'))
  let sh = document.querySelector('.home-sheet')
  ok(!!sh && __app.getTab() === 'home', 'tapping a tile opens a list on Home instead of leaving it')
  ok(sh.textContent.includes('Old overdue thing') && !sh.textContent.includes('Today with no time') && !sh.textContent.includes('Tomorrow thing'),
     'the overdue list holds overdue tasks only', sh.textContent.slice(0, 200))
  ok(sh.querySelectorAll('.homesheet-go').length === 2 && [...sh.querySelectorAll('.homesheet-go')].every((b) => b.textContent === 'Go to Tasks'),
     'Go to Tasks sits at the top and the bottom')
  ok(sh.querySelectorAll('.taskrow .check').length === 1 && sh.querySelectorAll('.taskrow .taskdel').length === 1, 'each task can be completed or deleted')
  sh.querySelector('.taskrow .check').dispatchEvent(new window.Event('click'))
  await settle()
  ok(!document.querySelector('.home-sheet').textContent.includes('Old overdue thing'), 'completing it takes it off the list')
  document.querySelector('.home-sheet .sheet-x').dispatchEvent(new window.Event('click'))
  ok(!document.querySelector('.home-sheet') && tile('Overdue tasks').querySelector('.n').textContent === '0', 'closing repaints the tile')

  tile('Due today').dispatchEvent(new window.Event('click'))
  sh = document.querySelector('.home-sheet')
  ok(sh.textContent.includes('Today with no time') && !sh.textContent.includes('Tomorrow thing') && !sh.textContent.includes('Done yesterday'),
     'the due-today list is today only, no more, no less', sh.textContent.slice(0, 200))

  // Go to Tasks, then Back: Home with the same list open again.
  sh.querySelector('.homesheet-go').dispatchEvent(new window.Event('click'))
  ok(__app.getTab() === 'tasks' && !document.querySelector('.home-sheet'), 'Go to Tasks lands on Tasks and the list goes with it')
  ok(!document.querySelector('#back-btn').classList.contains('hidden'), 'Back shows on Tasks')
  ok(document.querySelector('#back-label').textContent === 'Home', 'and names where it goes', document.querySelector('#back-label').textContent)
  const hdr = document.querySelector('header.topbar')
  ok(hdr.firstElementChild.id === 'menu-btn', 'the menu button holds the far-left corner')
  ok(document.querySelector('#back-btn').nextElementSibling.id === 'refresh', 'Back sits just left of Refresh')
  __app.goBack()
  ok(__app.getTab() === 'home' && document.querySelector('.home-sheet .sheet-title').textContent.startsWith('Due today'),
     'Back returns to Home with the list he left from', document.querySelector('.home-sheet .sheet-title')?.textContent)
  document.querySelector('.home-sheet .sheet-x').dispatchEvent(new window.Event('click'))

  tile('Gigs next 7 days').dispatchEvent(new window.Event('click'))
  sh = document.querySelector('.home-sheet')
  ok(sh.textContent.includes('Gig Soon') && !sh.textContent.includes('Gig Far Off'), 'the gigs list is the next 7 days only')
  ok([...sh.querySelectorAll('.homesheet-go')].every((b) => b.textContent === 'View all gigs'), 'with View all gigs as the way through')
  ;[...sh.querySelectorAll('.card')].find((c) => c.textContent.includes('Gig Soon')).dispatchEvent(new window.Event('click'))
  ok(__app.getDetail() === 'gig-soon' && !document.querySelector('.home-sheet'), 'tapping a gig opens its project')
  __app.goBack()
  ok(__app.getDetail() === null && __app.getTab() === 'home' && document.querySelector('.home-sheet .sheet-title').textContent.startsWith('Gigs next 7 days'),
     'Back from the project reopens the gigs list')
  document.querySelector('.home-sheet .sheet-x').dispatchEvent(new window.Event('click'))
  __app.getNav().length = 0; __app.render() // earlier tests leave history behind; start clean
  ok(document.querySelector('#back-btn').classList.contains('hidden'), 'Back is hidden on Home with nothing behind it')

  SNAP.projects = saved.projects; SNAP.tasks = saved.tasks
}

console.log('\n== back button ==')
{
  __app.setDetail(null); __app.setTab('home'); __app.render()
  __app.navigate('pipeline')
  __app.renderDetail('sarah-whitfield')
  __app.navigate('inbox')
  ok(document.querySelector('#back-label').textContent === 'Sarah Whitfield', 'from Inbox, Back is labelled with the project he came from')
  __app.goBack()
  ok(__app.getDetail() === 'sarah-whitfield', 'Back from Inbox returns to the project he was on')
  __app.goBack()
  ok(__app.getDetail() === null && __app.getTab() === 'pipeline', 'then to the pipeline he opened it from')
  __app.goBack()
  ok(__app.getTab() === 'home', 'then Home')
  __app.renderDetail('sarah-whitfield'); __app.renderDetail('sarah-whitfield', true)
  __app.goBack()
  ok(__app.getTab() === 'home' && __app.getDetail() === null, 're-rendering the same page is not a step to go back through')
}

console.log('\n== pipeline: one row per stage, in structure order ==')
{
  const saved = { projects: SNAP.projects, structure: SNAP.structure }
  const mk = (id, stageId, date) => ({ ...PROJECT, id, client: id, stageId, eventDate: date, contactEmails: '' })
  SNAP.structure = { umbrellas: [
    { id: 'u1', label: 'First contact', role: 'first', stages: [{ id: 'inq', name: 'Inquiry' }, { id: 'ans', name: 'Answered Inquiry' }, { id: 'fup', name: 'Follow Up Sent' }] },
    { id: 'u2', label: 'Booked', role: 'booked', stages: [{ id: 'bk', name: 'Booked' }] },
  ] }
  __app.setStageMap({
    inq: { name: 'Inquiry', umbrella: 'First contact' }, ans: { name: 'Answered Inquiry', umbrella: 'First contact' },
    fup: { name: 'Follow Up Sent', umbrella: 'First contact' }, bk: { name: 'Booked', umbrella: 'Booked' },
  })
  SNAP.projects = [mk('Fup B', 'fup', '2026-12-01'), mk('Inq Late', 'inq', '2026-12-20'), mk('Inq Early', 'inq', '2026-11-02'),
    mk('Inq Undated', 'inq', ''), mk('Booked One', 'bk', '2026-11-09')]
  __app.setDetail(null); __app.setTab('pipeline'); __app.renderPipeline()
  const rows = [...document.querySelectorAll('.prow')]
  ok(rows.map((r) => r.querySelector('.prow-name').textContent).join('|') === 'Inquiry|Follow Up Sent|Booked',
     'stages run down the page in structure order, empty ones left out', rows.map((r) => r.querySelector('.prow-name').textContent).join('|'))
  const inqNames = [...rows[0].querySelectorAll('.prow-strip > .card .name')].map((n) => n.textContent)
  ok(inqNames.join('|') === 'Inq Early|Inq Late|Inq Undated', 'inside a stage, soonest first and undated last', inqNames.join('|'))
  ok(rows[0].querySelector('.prow-count').textContent === '3', 'each stage shows its count')
  ok(rows[2].classList.contains('prow-one') && !rows[0].classList.contains('prow-one'), 'a lone project takes the full row')
  SNAP.projects = saved.projects; SNAP.structure = saved.structure
  __app.setStageMap({ s2: { name: 'Proposal sent', umbrella: 'Selling', color: '#c9a227' } })
}

console.log('\n== shows ==')
{
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  ok(!!document.querySelector('#drawer-nav button[data-page="shows"]'), 'Shows is in the menu')
  __app.navigate('shows')
  await settle()
  ok(has('No shows yet'), 'the page starts blank')
  ;[...document.querySelectorAll('#view .addbtn')].find((b) => b.textContent.includes('New show')).dispatchEvent(new window.Event('click'))
  await settle()
  const ns = document.querySelector('.sheet')
  ns.querySelector('input').value = 'Corporate stand-up'
  ;[...ns.querySelectorAll('.btn-gold')].find((b) => b.textContent === 'Add show').dispatchEvent(new window.Event('click'))
  await settle()
  ok(CALLS.some((c) => c.name === 'createShow' && c.args[0] === 'Corporate stand-up'), 'New show creates it')
  ok(__app.getTab() === 'show' && document.querySelector('#pagetitle').textContent === 'Corporate stand-up', 'and opens it as its own page, titled with its name')
  const tabs = [...document.querySelectorAll('#ptabs .ptab-l')].map((x) => x.textContent)
  ok(tabs.join('|') === 'Set List|Packing List', 'two tabs along the bottom: Set List, then Packing List', tabs.join('|'))
  ok(document.querySelector('#ptabs .ptab.on .ptab-l').textContent === 'Set List', 'it opens on the Set List')
  ok(!document.querySelector('#view textarea'), 'read-only until Edit')

  const clickBtn = (label) => [...document.querySelectorAll('#view button')].find((b) => b.textContent.trim() === label).dispatchEvent(new window.Event('click'))
  clickBtn('Edit'); await settle()
  clickBtn('+ Add item'); clickBtn('+ Add item'); await settle()
  const tas = [...document.querySelectorAll('#view textarea')]
  tas[0].value = 'Cups and balls'; tas[0].dispatchEvent(new window.Event('input'))
  tas[1].value = 'Card to wallet'; tas[1].dispatchEvent(new window.Event('input'))
  ok(!!document.querySelector('#view .drag-h'), 'each row has a drag handle in Edit')
  clickBtn('Done'); await settle()
  const up = CALLS.filter((c) => c.name === 'updateShow').pop()
  ok(up && up.args[1].setList.map((x) => x.text).join('|') === 'Cups and balls|Card to wallet', 'Done saves the set list in order', up && JSON.stringify(up.args[1]))
  ok(has('Cups and balls') && !document.querySelector('#view textarea'), 'and goes back to read-only')

  // Packing list: an item, a header, a blank line.
  document.querySelectorAll('#ptabs .ptab')[1].dispatchEvent(new window.Event('click')); await settle()
  ok(document.querySelector('#ptabs .ptab.on .ptab-l').textContent === 'Packing List', 'the Packing List tab opens')
  clickBtn('Edit'); await settle()
  clickBtn('+ Header'); clickBtn('+ Item'); clickBtn('+ Item'); clickBtn('+ Blank line'); clickBtn('+ Header'); await settle()
  const pt = [...document.querySelectorAll('#view textarea')]
  ;['Cups', 'Three cups', 'Wand', 'Cards'].forEach((v, i) => { pt[i].value = v; pt[i].dispatchEvent(new window.Event('input')) })
  ok(document.querySelectorAll('#view .ed-blank').length === 1, 'a blank line shows as a placeholder while editing')
  clickBtn('Done'); await settle()
  const up2 = CALLS.filter((c) => c.name === 'updateShow').pop()
  ok(up2 && up2.args[1].packingList.map((x) => x.type).join(',') === 'header,item,item,blank,header', 'items, headers and blank lines save in order', up2 && JSON.stringify(up2.args[1].packingList.map((x) => x.type)))
  ok(document.querySelectorAll('#view .pack-item').length === 2 && document.querySelectorAll('#view .pack-head').length === 2 && document.querySelectorAll('#view .pack-blank').length === 1,
     'read-only: items get checkboxes, headers do not, the blank line is a gap')
  document.querySelector('#view .pack-item').dispatchEvent(new window.Event('click')); await settle()
  ok(CALLS.some((c) => c.name === 'setPacked' && c.args[2] === true), 'a box can be ticked without editing')
  ok(document.querySelector('#view .pack-item').classList.contains('done'), 'and it is crossed off, still on the list')
  ok(has('1 of 2 packed'), 'the count follows')
  clickBtn('Uncheck all'); await settle()
  ok(CALLS.some((c) => c.name === 'uncheckAllPacked'), 'Uncheck all clears every box at once')
  ok(!document.querySelector('#view .pack-item.done'), 'and nothing is ticked after')

  __app.navigate('shows'); await settle()
  ok(has('Corporate stand-up') && has('2 in the set list'), 'the show is listed with its counts')
  ;[...document.querySelectorAll('#view .show-dup')][0].dispatchEvent(new window.Event('click')); await settle()
  ok(CALLS.some((c) => c.name === 'duplicateShow'), 'Duplicate copies the show')
  const names = [...document.querySelectorAll('#view .show-card .name')].map((x) => x.textContent)
  ok(names.join('|') === 'Corporate stand-up|Copy of Corporate stand-up', 'the copy is named "Copy of ..." and listed after it', names.join('|'))
  ok([...document.querySelectorAll('#view .show-card .meta')][1].textContent.includes('2 in the set list'), 'with the same set list')
  __app.navigate('home')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
}

console.log('\n== home-screen widgets ==')
{
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  __app.handleWidgetLink('bloomcrm://project/sarah-whitfield/email'); await settle()
  ok(__app.getDetail() === 'sarah-whitfield' && __app.getPtab() === 'email', 'a mail row opens that client on the Email tab')
  __app.handleWidgetLink('bloomcrm://project/sarah-whitfield'); await settle()
  ok(__app.getDetail() === 'sarah-whitfield' && __app.getPtab() === 'details', 'a task or gig row opens the project')
  __app.handleWidgetLink('bloomcrm://tasks'); await settle()
  ok(__app.getTab() === 'tasks' && !__app.getDetail(), 'the Tasks widget opens Tasks')
  __app.handleWidgetLink('bloomcrm://gigs'); await settle()
  ok(__app.getTab() === 'home' && !!document.querySelector('.home-sheet'), 'the Gigs widget opens Home with the gigs list')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  __app.handleWidgetLink('bloomcrm://inbox'); await settle()
  ok(__app.getTab() === 'inbox', 'the Mail widget opens the Inbox')
  __app.handleWidgetLink('bloomcrm://finance'); await settle()
  ok(__app.getTab() === 'finance', 'the lock-screen money widgets open Finance')
  __app.handleWidgetLink('bloomcrm://pipeline'); await settle()
  ok(__app.getTab() === 'pipeline', 'the New leads and Booked widgets open the pipeline')
  // The key handoff, with a pretend native shell.
  const saved = window.Capacitor
  const got = {}
  window.Capacitor = { isNativePlatform: () => true, Plugins: { WidgetBridge: {
    hasKey: () => Promise.resolve({ has: false }),
    setKey: (o) => { got.set = o; return Promise.resolve() },
    reload: () => { got.reload = true; return Promise.resolve() },
  } } }
  CALLS.length = 0
  const okk = await __app.connectWidgets(false)
  ok(okk && CALLS.some((c) => c.name === 'phoneApi' && c.args[0] === 'widget-token'), 'with no key yet, the app asks phone-api for one')
  ok(got.set && /widget-feed$/.test(got.set.url) && !!got.set.key, 'and hands the key and the feed address to the widgets', JSON.stringify(got.set))
  window.Capacitor = saved
  __app.navigate('home')
}

console.log('\n== alert cards are solid over their Dismiss button ==')
{
  // Michael, 2026-10-24: a new-inquiry card was tinted into TRANSPARENT, so the red Dismiss button
  // of its swipe row showed through it.
  const row = __app.alertCard({ id: 'n1', kind: 'new-inquiry', projectId: 'sarah-whitfield', projectName: 'Sarah Whitfield', createdAt: new Date().toISOString() })
  const card = row.querySelector('.swipe-fg .card') || row.querySelector('.card')
  const style = card.getAttribute('style') || ''
  ok(/background:/.test(style) && !/transparent/.test(style), 'the new-inquiry card has a solid background', style)
}

console.log('\n== date and time fields carry their own icon ==')
{
  // iOS draws no calendar button on a date field, so an empty one was a blank box (2026-10-24).
  const css = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  ok(/input\[type="date"\] \{ background-image: url\("data:image\/svg\+xml/.test(css), 'date fields paint a calendar icon')
  ok(/input\[type="time"\] \{ background-image: url\("data:image\/svg\+xml/.test(css), 'time fields paint a clock icon')
}

console.log('\n== show builder: the rules (showbuilder-core.js) ==')
{
  const SNAPSHOT = JSON.parse(JSON.stringify(SB_DOCS))
  const lib = { tricks: new Map(SB_DOCS.trick.map((d) => [d.id, d])), music: new Map(SB_DOCS.music.map((d) => [d.id, d])), others: new Map(SB_DOCS.other.map((d) => [d.id, d])) }
  const show = SB_DOCS.show[0]
  const order = CORE.getShowOrder(show.nodes, show.edges).map((n) => n.id)
  ok(order.join() === 'n1,n2,n3,n4,n5', 'the running order follows the arrows, then the order items were added', order.join())
  const info = CORE.showInfo(show, lib)
  ok(info.count === 4 && Math.round(info.totalMinutes * 10) === 130, 'Show Info: 4 items (music is a cue, not a slot) and 13 minutes', info.count + ' / ' + info.totalMinutes)
  ok(info.reusable.join() === 'Jacket', 'a reusable prop used by two tricks is hoisted to "pack one"', info.reusable.join())
  ok(!info.items[0].props.some((p) => p.name === 'Jacket') && info.items[0].props.some((p) => p.name === '3 cups'), 'and comes off those tricks\' own lists')
  ok(CORE.formatDuration(info.totalMinutes) === '13 min', 'runtime reads "13 min"', CORE.formatDuration(info.totalMinutes))
  ok(CORE.connectedCount(show) === 4, 'four of the five items are joined by arrows')

  // Reorder on the phone: the arrows become one chain and the boxes trade places.
  const re = CORE.reorderShow(show, ['n3', 'n1', 'n2', 'n4', 'n5'], lib)
  const chain = re.edges.map((e) => e.source + '>' + e.target).join(' ')
  ok(chain === 'n3>n1 n1>n2 n2>n4 n4>n5', 'reordering rewires the arrows as one chain in the new order', chain)
  const pos = (sh, id) => sh.nodes.find((n) => n.id === id).position
  ok(pos(re, 'n3').x === 100 && pos(re, 'n3').y === 100, 'the new first item takes the first item\'s place on the canvas', JSON.stringify(pos(re, 'n3')))
  ok(pos(re, 'n1').x === 320, 'and every item after it moves up one place', JSON.stringify(pos(re, 'n1')))
  ok(CORE.getShowOrder(re.nodes, re.edges).map((n) => n.id).join() === 'n3,n1,n2,n4,n5', 'reading the saved show back gives the new order')
  ok(re.edges.every((e) => e.sourceHandle && e.targetHandle && e.markerEnd), 'every new arrow has the sides and arrowhead the Mac draws')
  ok(show.edges.length === 3, 'the original show object is untouched (every change returns a new show)')

  // Add: on the end, one step past the last item, with an arrow from it.
  const ad = CORE.appendNode(show, 'trick', 'tr-deck', lib)
  const last = ad.show.edges[ad.show.edges.length - 1]
  ok(last.source === 'n5' && last.target === ad.node.id, 'an added item gets an arrow from the current last item')
  ok(ad.node.position.x >= 0 && ad.node.position.x <= CORE.CANVAS_W - 130 && ad.node.position.y >= 0, 'and lands on the page', JSON.stringify(ad.node.position))
  ok(ad.node.type === 'editable' && ad.node.data.trickId === 'tr-deck', 'as a trick node pointing at the trick')

  // Remove: the neighbours are joined so the chain does not break.
  const rm = CORE.removeNode(show, 'n2', lib)
  ok(!rm.nodes.some((n) => n.id === 'n2') && rm.edges.some((e) => e.source === 'n1' && e.target === 'n3'), 'taking an item out joins the items either side of it')

  // Normalising: what the old app's files held comes back in the canonical shape.
  const legacy = CORE.normalizeDoc('trick', { id: 'x', name: 'Old', props: 'deck, rope\nwand', tagIds: ['a', 7] })
  ok(legacy.props.map((p) => p.name).join() === 'deck,rope,wand' && legacy.tagIds.join() === 'a', 'old string props and stray tag ids are cleaned up')
  const cleaned = CORE.cleanShow({ id: 's', name: 'X', nodes: [{ id: 'a', type: 'editable', position: { x: 1, y: 2 }, selected: true, positionAbsolute: {}, width: 130, data: { trickId: 't', width: 9999 } }], edges: [{ source: 'a', target: 'gone' }] })
  ok(!('selected' in cleaned.nodes[0]) && !('width' in cleaned.nodes[0]) && !('width' in cleaned.nodes[0].data), 'React Flow\'s screen-only fields and a junk size are not saved')
  ok(cleaned.edges.length === 0, 'an arrow to a node that is gone is dropped')
  const dup = CORE.duplicateShow(show)
  ok(dup.name === 'Copy of Family Show' && dup.id !== show.id && !dup.nodes.some((n) => show.nodes.some((m) => m.id === n.id)), 'Duplicate makes a copy with fresh ids')
  ok(CORE.getShowOrder(dup.nodes, dup.edges).length === 5 && dup.edges.length === 3, 'with the same items and arrows')

  // The packing list: Show info's groups, one checkbox line per prop.
  const pk = CORE.packingList(show, lib)
  ok(pk.sections.map((x) => x.title).join(' | ') === 'Show essentials | Reusable across the show | 1. Cups and Balls | 2. Rope Routine | 3. Tossed Out Deck', 'packing groups follow Show info, items numbered in show order', pk.sections.map((x) => x.title).join(' | '))
  ok(pk.total === 5, 'one line per prop to pack: mic, Jacket once, 3 cups, rope, deck', pk.total)
  ok(!pk.sections[2].lines.some((l) => l.name === 'Jacket'), 'a reusable prop is listed once, in its own group, not under each trick')
  ok(new Set(pk.sections.flatMap((x) => x.lines.map((l) => l.key))).size === pk.total, 'every line has its own key, so ticks never collide')
  sbFixtureReset(SNAPSHOT)
}

console.log('\n== show builder: the phone ==')
{
  const SNAPSHOT = JSON.parse(JSON.stringify(SB_DOCS))
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  __app.setSbTab('shows')
  __app.navigate('builder'); await settle(); await settle()
  ok(has('Family Show'), 'the Show Builder page lists the shows')
  ok(has('4 items') && has('13 min'), 'each with its item count and runtime')
  ok(!!document.querySelector('#ptabs') && document.querySelector('#ptabs').textContent.includes('Tricks'), 'the libraries are tabs along the bottom')

  __app.openBShow('sh-family'); await settle()
  const rows = [...document.querySelectorAll('.sb-row .sb-name')].map((x) => x.textContent)
  ok(rows.join('|') === 'Cups and Balls|Rope Routine|Tossed Out Deck|Walk On|Opening story', 'the running order lists every item in show order', rows.join('|'))
  ok(has('4 of 5 items are joined by arrows'), 'and says when some items have no arrows yet')
  ok(document.querySelector('#ptabs').textContent.includes('Canvas') && document.querySelector('#ptabs').textContent.includes('Show info'), 'a show has Running order, Canvas and Show info tabs')

  // Edit: move the deck to the top, take the rope out, Done.
  CALLS.length = 0
  __app.setSbDraft({ order: ['n3', 'n1', 'n4', 'n5'], removed: ['n2'] })
  __app.sbFlushEdit(); await settle()
  const mut = CALLS.find((c) => c.name === 'sbMutateShow')
  ok(!!mut, 'Done saves the show')
  const saved = mut && mut.args[1]
  ok(saved && !saved.nodes.some((n) => n.id === 'n2'), 'the removed item is gone from the show')
  ok(saved && CORE.getShowOrder(saved.nodes, saved.edges).map((n) => n.id).join() === 'n3,n1,n4,n5', 'and the saved arrows give the new order', saved && CORE.getShowOrder(saved.nodes, saved.edges).map((n) => n.id).join())
  ok(SB_DOCS.trick.some((t) => t.id === 'tr-rope'), 'the trick taken out stays in the library')
  sbFixtureReset(SNAPSHOT); await __app.sbLoad()

  // An Edit with no change leaves the arrows alone (it must not join loose items behind his back).
  CALLS.length = 0
  __app.setSbDraft({ order: ['n1', 'n2', 'n3', 'n4', 'n5'], removed: [] })
  __app.sbFlushEdit(); await settle()
  ok(!CALLS.some((c) => c.name === 'sbMutateShow'), 'Done with nothing changed saves nothing')

  __app.setSbView('canvas'); __app.renderBShow(); await settle()
  ok(document.querySelectorAll('.sb-node').length === 5, 'the canvas draws every item where the Mac put it')
  ok(document.querySelectorAll('path.sb-edge').length === 3, 'and every arrow')
  const n1 = document.querySelector('.sb-node[data-id="n1"]')
  ok(n1 && n1.style.left === '100px' && n1.style.top === '100px', 'at its saved position', n1 && n1.style.left + ',' + n1.style.top)

  ok(document.querySelectorAll('path.sb-edge-hit').length === 3, 'every arrow has a finger-sized tap area')
  CALLS.length = 0
  __app.sbArrowSheet('sh-family', [{ source: 'n1', target: 'n2' }], document.querySelector('.sb-edges'))
  await settle()
  const arrowSheet = document.querySelector('.sheet')
  ok(arrowSheet && arrowSheet.textContent.includes('From Cups and Balls') && arrowSheet.textContent.includes('to Rope Routine'), 'tapping an arrow says which two items it joins')
  ok(document.querySelector('path.sb-edge.sel'), 'and lights that arrow up')
  ;[...arrowSheet.querySelectorAll('button')].find((b) => b.textContent === 'Delete arrow').dispatchEvent(new window.Event('click')); await settle()
  const delArrow = CALLS.find((c) => c.name === 'sbMutateShow')
  ok(delArrow && delArrow.args[1].edges.length === 2 && !delArrow.args[1].edges.some((e) => e.source === 'n1' && e.target === 'n2'), 'Delete arrow removes just that arrow')
  ok(delArrow && delArrow.args[1].nodes.length === 5, 'and leaves every box where it was')
  sbFixtureReset(SNAPSHOT); await __app.sbLoad(); __app.renderBShow(); await settle()
  // Two arrows on top of each other (there and back): both are offered, each with its own Delete.
  CALLS.length = 0
  __app.sbArrowSheet('sh-family', [{ source: 'n2', target: 'n3' }, { source: 'n1', target: 'n2' }], document.querySelector('.sb-edges'))
  await settle()
  const both = document.querySelector('.sheet')
  ok(both && both.querySelectorAll('.sb-arrow-pick').length === 2 && both.textContent.includes('2 arrows here'), 'overlapping arrows are listed separately')
  both.querySelectorAll('.sb-arrow-pick button')[0].dispatchEvent(new window.Event('click')); await settle()
  const delOne = CALLS.find((c) => c.name === 'sbMutateShow')
  ok(delOne && delOne.args[1].edges.length === 2 && !delOne.args[1].edges.some((e) => e.source === 'n2' && e.target === 'n3') && delOne.args[1].edges.some((e) => e.source === 'n1' && e.target === 'n2'), 'and deleting one keeps the other')
  sbFixtureReset(SNAPSHOT); await __app.sbLoad()

  __app.setSbView('pack'); __app.renderBShow(); await settle()
  ok(document.querySelector('#ptabs').textContent.includes('Packing'), 'a show has a Packing tab')
  ok(document.querySelectorAll('.pack-item').length === 5, 'listing every prop to pack as a checkbox', document.querySelectorAll('.pack-item').length)
  ok(has('0 of 5 packed') && has('Show essentials') && has('1. Cups and Balls'), 'grouped like Show info, with a count')
  CALLS.length = 0
  ;[...document.querySelectorAll('.pack-item')].find((r) => r.textContent.includes('3 cups')).dispatchEvent(new window.Event('click')); await settle()
  const tick = CALLS.find((c) => c.name === 'sbMutatePacking')
  ok(tick && tick.args[1].checked.length === 1 && tick.args[1].checked[0].startsWith('i:n1:'), 'tapping a prop ticks it and saves the tick')
  ok(!CALLS.some((c) => c.name === 'sbMutateShow'), 'packing never touches the show itself')
  ok(has('1 of 5 packed') && document.querySelector('.pack-item.done') && document.querySelector('.pack-item.done').textContent.includes('3 cups'), 'it shows as packed')
  ;[...document.querySelectorAll('.show-acts button')].find((b) => b.textContent === 'Uncheck all').dispatchEvent(new window.Event('click')); await settle()
  ok(SB_DOCS.packing[0] && SB_DOCS.packing[0].checked.length === 0 && has('0 of 5 packed'), 'Uncheck all clears every tick')
  sbFixtureReset(SNAPSHOT); await __app.sbLoad()

  __app.setSbView('info'); __app.renderBShow(); await settle()
  ok(has('Total runtime') && has('13 min'), 'Show info gives the runtime')
  ok(has('Reusable across the show') && has('Jacket'), 'and the props to pack once')
  ok(has('Show essentials') && has('mic'), 'and the show essentials, editable')
  ok(has('Music cues') && has('Walk On'), 'and lists the music cues')

  // The item sheet: everything about a trick.
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  __app.sbNodeSheet('sh-family', 'n1'); await settle()
  const sheet = document.querySelector('.sheet')
  ok(sheet && sheet.textContent.includes('Opening line: three cups') && sheet.textContent.includes('3 cups') && sheet.textContent.includes('Stage'), 'tapping a trick shows its script, props and tags')
  ok(sheet && sheet.textContent.includes('Leads to Rope Routine'), 'and its arrows, each removable')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())

  // Editing a trick in full from the phone.
  CALLS.length = 0
  __app.sbEditor('trick', SB_DOCS.trick.find((t) => t.id === 'tr-cups'), null, null); await settle()
  const ed = document.querySelector('.sheet')
  const areas = [...ed.querySelectorAll('textarea')]
  ok(areas.length === 3, 'the trick editor has description, script and notes', areas.length)
  areas[1].value = 'A brand new script.'
  ed.querySelector('.sb-add-prop').dispatchEvent(new window.Event('click'))
  const propIns = [...ed.querySelectorAll('.sb-prop input')]
  propIns[propIns.length - 1].value = 'Wand'; propIns[propIns.length - 1].dispatchEvent(new window.Event('input'))
  ;[...ed.querySelectorAll('.sb-save .btn-gold')][0].dispatchEvent(new window.Event('click')); await settle()
  const sv = CALLS.find((c) => c.name === 'sbSave')
  ok(sv && sv.args[0] === 'trick' && sv.args[1].script === 'A brand new script.', 'Save writes the new script')
  ok(sv && sv.args[1].props.map((p) => p.name).join() === '3 cups,Jacket,Wand', 'and the new prop, after the old ones', sv && sv.args[1].props.map((p) => p.name).join())
  ok(sv && sv.args[1].props[1].reusable === true, 'keeping "reusable" on the props that had it')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  sbFixtureReset(SNAPSHOT)
  __app.setSbView('flow')
}

console.log('\n== the daily report: the rules (dailyreport-core.js) ==')
{
  const D = await import('../dailyreport-core.js')
  const day = '2026-11-11'
  const at = (h, m = 0) => new Date(2026, 10, 11, h, m).toISOString()
  const tasks = [
    { id: 'a', projectId: 'p1', title: 'Send the Hendersons a proposal', dueDate: '2026-11-08', dueTime: '', done: false },
    { id: 'b', projectId: '', title: 'Renew the business license', dueDate: '2026-11-10', dueTime: '', done: false },
    { id: 'c', projectId: 'p1', title: 'Call the venue', dueDate: day, dueTime: '14:30', done: false },
    { id: 'd', projectId: '', title: 'Post the reel', dueDate: day, dueTime: '', done: false },
    { id: 'e', projectId: '', title: 'Next week thing', dueDate: '2026-11-18', dueTime: '', done: false },
    { id: 'f', projectId: 'p1', title: 'Already done', dueDate: '2026-11-09', dueTime: '', done: true },
  ]
  const projects = [{ id: 'p1', client: 'Henderson wedding', bucket: 'active', stageId: 's1', eventDate: '2026-12-12' }]
  const events = [
    { id: 'e1', calendar: 'Work', title: 'Mastermind', allDay: false, start: at(11), end: at(12), busy: true, location: '', booking: false, crm: '' },
    { id: 'e2', calendar: 'Personal', title: 'Dinner with Meg', allDay: false, start: at(18, 30), end: at(20), busy: true, location: '', booking: false, crm: '' },
    { id: 'e3', calendar: 'Work', title: 'Call the venue', allDay: false, start: at(14, 30), end: at(15), busy: true, location: '', booking: false, crm: 'task' },
  ]
  const model = D.buildReport({ dateISO: day, tasks, projects, stageNames: { s1: 'Proposal' }, bookedStageIds: [], events, notes: null, unreadMail: 3, checkedIds: [] })
  ok(model.groups.map((g) => g.key + ':' + g.items.map((i) => i.id).join('')).join(' ') === 'overdueProject:a overdueOwn:b todayProject:c todayOwn:d',
    'four groups in his order: overdue on projects, overdue own, today on projects, today own', model.groups.map((g) => g.key + ':' + g.items.map((i) => i.id).join('')).join(' '))
  ok(model.counts.total === 4 && model.counts.overdue === 2 && model.counts.dueToday === 2, 'future and finished tasks stay off the report')
  const blocks = model.timeline.blocks
  ok(blocks.filter((b) => b.kind === 'task').length === 1 && blocks.some((b) => b.kind === 'task' && b.title.startsWith('Call the venue') && b.startMin === 870) && blocks.filter((b) => b.title.startsWith('Call the venue')).length === 1, 'a task WITH a time is on the timeline once (its calendar copy is dropped)', JSON.stringify(blocks.map((b) => [b.kind, b.title, b.startMin])))
  ok(!blocks.some((b) => ['a', 'b', 'd'].includes(b.id) || /proposal|license|reel/i.test(b.title)), 'tasks with no time are NEVER placed on the timeline (no guessed durations)')
  ok(blocks.some((b) => b.title === 'Dinner with Meg' && b.kind === 'personal') && blocks.some((b) => b.title === 'Mastermind'), 'calendar events are on it, personal ones included')
  ok(model.timeline.startMin === 360 && model.timeline.deskAt === 480, 'the day starts at 6:00 AM, desk at 8:00 AM')
  ok(model.notes.state === 'none', 'no notes row reads as none')
  ok(D.buildReport({ dateISO: day, tasks, projects, events: [], notes: { reportDate: day, status: 'requested', generatedAt: '', error: '', notes: null } }).notes.state === 'asked', 'a first-ever request (no notes at all) reads as asked')
  const borrowed = { reportDate: day, status: 'requested', generatedAt: at(7), error: '', borrowedFrom: '2026-11-10', notes: { briefing: 'Old briefing.', tasks: { a: { how: 'Do the thing.', send: '' } } } }
  const mb = D.buildReport({ dateISO: day, tasks, projects, events: [], notes: borrowed })
  ok(mb.notes.state === 'asked' && mb.notes.showingOld && mb.notes.reportDate === '2026-11-10', 'yesterday\'s notes under today\'s request are labelled as yesterday\'s')
  ok(D.buildReport({ dateISO: day, tasks, projects, events: [], notes: { ...borrowed, status: 'error', error: 'boom' } }).notes.state === 'error', 'a failed write today is an error even with older notes underneath')
  const ready = { reportDate: day, status: 'ready', generatedAt: at(7), error: '', notes: { briefing: 'Two overdue.', tasks: { a: { how: 'Open the thread — reply.', send: 'A **short** note.' } }, covered: ['a', 'b', 'c'], focus: { title: 'Holiday outreach', why: 'Leads.', firstStep: 'Pull the list.' } } }
  const mr = D.buildReport({ dateISO: day, tasks, projects, events, notes: ready, checkedIds: ['f'] })
  ok(mr.notes.state === 'fresh' && mr.counts.unseen === 1, 'fresh notes; only a task Claude never SAW counts as missing a note', String(mr.counts.unseen))
  const ia = mr.groups[0].items.find((i) => i.id === 'a')
  ok(ia.how === 'Open the thread, reply.' || (!/[—–]/.test(ia.how) && !/\*\*/.test(ia.send)), 'dashes and markdown stars are cleaned out of the notes', ia.how + ' | ' + ia.send)
  ok(mr.groups[0].items.some((i) => i.id === 'f' && i.done), 'a task ticked on this screen stays, marked done')
  const html = D.renderReportHtml(mr)
  ok(html.startsWith('<!doctype html>') || html.startsWith('<!DOCTYPE html>'), 'the report is one whole document')
  ok(html.includes('Send the Hendersons a proposal') && html.includes('Dinner with Meg') && html.includes('Holiday outreach'), 'tasks, the schedule, and the focus are all in it')
  ok(!/[—–]/.test(html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '')), 'no em or en dashes anywhere in the page text')
  ok(html.indexOf('<h2>Tasks</h2>') > 0 && html.indexOf('<h2>Tasks</h2>') < html.indexOf('class="next"'), 'tasks come before the larger project')
  ok(!/New inquiries|No task scheduled/.test(html), 'with no inquiry waiting and every project scheduled, neither standing list is shown')

  // THE TWO STANDING LISTS (2026-11-12): new inquiries, and projects with nothing scheduled.
  const many = [
    { id: 'p1', client: 'Henderson wedding', bucket: 'active', stageId: 's1', eventDate: '2026-12-12' },
    { id: 'q1', client: 'Fresh Lead', bucket: 'active', stageId: 'inquiry', eventDate: '2026-12-05', eventType: 'Corporate', eventLocation: 'Raleigh, NC', bookingSource: 'Google', leadDate: day },
    { id: 'q2', client: 'Waiting Lead', bucket: 'active', stageId: 'inquiry', eventDate: '', eventType: 'Wedding', eventLocation: '', bookingSource: '', leadDate: '2026-11-08' },
    { id: 'q3', client: 'Archived Lead', bucket: 'archived', stageId: 'inquiry', eventDate: '', leadDate: '2026-11-01' },
    { id: 'n1', client: 'Forgotten Booking', bucket: 'active', stageId: 's1', eventDate: '2026-12-20', eventType: 'Private Event' },
    { id: 'n2', client: 'Only Future Task', bucket: 'active', stageId: 's1', eventDate: '2027-01-08' },
    { id: 'n3', client: 'Finished Show', bucket: 'completed', stageId: 's1', eventDate: '2026-10-01' },
  ]
  const moreTasks = [...tasks, { id: 'g', projectId: 'n2', title: 'Check in next month', dueDate: '2026-12-15', dueTime: '', done: false }, { id: 'h', projectId: 'n1', title: 'Old one', dueDate: '2026-11-01', dueTime: '', done: true }]
  const flagsIn = { dateISO: day, tasks: moreTasks, projects: many, stageNames: { s1: 'Proposal', inquiry: 'Inquiry' }, bookedStageIds: [], events: [], unreadMail: null, checkedIds: [] }
  const mf = D.buildReport({ ...flagsIn, notes: { reportDate: day, status: 'ready', generatedAt: at(7), error: '', notes: { briefing: 'x', tasks: {}, inquiries: { q2: 'Call her today. Nothing argues against it.' } } } })
  ok(mf.inquiries.map((q) => q.id).join(',') === 'q2,q1', 'every active project in the Inquiry stage is listed, the longest wait first (archived ones are not)', mf.inquiries.map((q) => q.id).join(','))
  ok(mf.inquiries[0].waitedLabel === 'Waiting 3 days' && mf.inquiries[1].waitedLabel === 'Came in today', 'each says how long it has waited', mf.inquiries.map((q) => q.waitedLabel).join(' | '))
  ok(mf.inquiries[0].note === 'Call her today. Nothing argues against it.' && mf.inquiries[1].note === '', "Claude's recommendation sits on the inquiry it was written for")
  ok(mf.noTask.map((x) => x.id).join(',') === 'n1', 'a project with no open task is flagged; one with a future task, an inquiry, and a finished show are not', mf.noTask.map((x) => x.id).join(','))
  ok(mf.facts.some((f) => f === '2 new inquiries waiting on a first reply.') && mf.facts.some((f) => f === '1 project has no task.'), 'the line at the top counts both', mf.facts.join(' '))
  const hf = D.renderReportHtml(mf)
  ok(hf.indexOf('<h2>New inquiries</h2>') > 0 && hf.indexOf('<h2>New inquiries</h2>') < hf.indexOf('<h2>Tasks</h2>') && hf.indexOf('<h2>Tasks</h2>') < hf.indexOf('<h2>No task scheduled</h2>'), 'on the page: new inquiries, then the tasks, then the projects with no task')
  ok(hf.includes('Waiting Lead') && hf.includes('Call her today. Nothing argues against it.') && hf.includes('From Google') && hf.includes('Raleigh, NC'), 'an inquiry shows who, where, the source, and the recommendation')
  ok(hf.includes('Forgotten Booking') && hf.includes('Private Event on December 20'), 'a project with no task shows where it stands')
  const flagRows = hf.split('<li class="task flag">').slice(1).map((r) => r.split('</li>')[0])
  ok(flagRows.length === 3 && flagRows.every((r) => !/data-task|class="box"/.test(r)), 'neither list has checkboxes: they are not tasks')
  ok(!/<a[\s>]|href=/.test(hf.replace(/<link[^>]*>/g, '')), 'and still no links anywhere')
  // Ticking a project's only task on this screen must not move it into the "no task" list while he reads.
  const onlyTask = [{ id: 'z', projectId: 'n1', title: 'The only task', dueDate: day, dueTime: '', done: true }]
  ok(D.buildReport({ ...flagsIn, tasks: onlyTask, checkedIds: ['z'], notes: null }).noTask.every((x) => x.id !== 'n1'), 'a task ticked on this screen still counts until he leaves the report')
  ok(D.buildReport({ ...flagsIn, tasks: onlyTask, checkedIds: [], notes: null }).noTask.some((x) => x.id === 'n1'), 'and the next time the report opens, that project is flagged')
  // A SIMPLE DOCUMENT (2026-11-11): no links, no tooltips, nothing that follows the scroll.
  const body = html.replace(/<link[^>]*>/g, '')
  ok(!/<a[\s>]/.test(body) && !/href=/.test(body), 'the document has no links at all (a "#" link once loaded the whole CRM inside the report)')
  ok(!/data-project/.test(body) && !/open-project/.test(body), 'a project is named in plain text, never as a button into the app')
  ok(!/\stitle="/.test(body), 'nothing hides in a hover tooltip')
  ok(!/position:\s*sticky/.test(body), 'the schedule does not follow the scroll')
  ok(/class="box" data-task="/.test(body) && /role="checkbox"/.test(body), 'every task keeps its checkbox')
  ok(/done: done/.test(body), 'a tick tells the app which way the box went')
  ok(/class="what"/.test(body) && /class="notes"/.test(body), 'a task is laid out in two parts: what it is, and how to handle it')
  ok(/@media print\{/.test(body) && /@page\{size:letter/.test(body), 'it carries its own print layout, on US Letter')
}

console.log('\n== the daily report: the phone ==')
{
  const D = await import('../dailyreport-core.js')
  const today = D.localToday()
  const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return D.localToday(d) })()
  const savedTasks = SNAP.tasks
  SNAP.tasks = [
    { id: 'dr1', projectId: 'sarah-whitfield', title: 'Send Sarah the contract', dueDate: yesterday, dueTime: '', done: false },
    { id: 'dr2', projectId: '', title: 'Order new decks', dueDate: today, dueTime: '', done: false },
  ]
  document.querySelectorAll('.sheet, .previewpane').forEach((x) => x.remove())
  __app.setDetail(null); __app.setTab('home')
  __app.render(); await settle()
  const btn = document.querySelector('#view .statgrid > .dr-open')
  ok(!!btn && btn === document.querySelector('#view .statgrid').firstElementChild, 'the Daily report button is the first thing on Home')
  ok(btn.textContent.includes('Daily report') && btn.textContent.includes(D.longDate(today, false)), 'it names the report and the day', btn.textContent)

  // First open of the day: no notes yet, so the phone asks the Mac without being told to.
  DAILY.row = null; DAILY.events = []; DAILY.calendarFails = false
  CALLS.length = 0
  btn.dispatchEvent(new window.Event('click'))
  await settle(); await settle()
  let pane = document.querySelector('.previewpane.dr-pane')
  ok(!!pane, 'one tap opens the report over the app')
  const ev = CALLS.find((c) => c.name === 'loadDayEvents')
  ok(!!ev && !Number.isNaN(Date.parse(ev.args[0])) && Date.parse(ev.args[1]) - Date.parse(ev.args[0]) >= 23 * 3600e3, 'the calendar is asked for this phone\'s own midnight to midnight', JSON.stringify(ev && ev.args))
  ok(CALLS.some((c) => c.name === 'requestDailyNotes' && c.args[0] === today), 'the first open of the day asks the Mac for notes', JSON.stringify(CALLS.map((c) => c.name)))
  let frame = pane.querySelector('iframe.pv-frame')
  ok(!!frame && frame.srcdoc.includes('Send Sarah the contract') && frame.srcdoc.includes('Order new decks'), 'the report shows the overdue task and the one due today')
  ok(frame.srcdoc.includes('Sarah Whitfield') && !frame.srcdoc.includes('On my plate'), 'with the project named, and no On my plate list (removed 2026-12-09)')
  ok(pane.querySelector('.pv-sub').textContent.includes('Waiting for your Mac') && pane.querySelector('.dr-rewrite').disabled, 'and says it is waiting for the Mac', pane.querySelector('.pv-sub').textContent)
  ok(!pane.querySelector('.dr-print'), 'no Print button on a phone')

  // A box ticked inside the document.
  CALLS.length = 0
  const before = frame.srcdoc
  window.dispatchEvent(new window.MessageEvent('message', { data: { source: 'daily-report', type: 'toggle-task', id: 'dr2', done: true }, source: frame.contentWindow }))
  await settle()
  ok(CALLS.some((c) => c.name === 'toggleTask' && c.args[0] === 'dr2' && c.args[1] === true), 'ticking a box in the report completes the task', JSON.stringify(CALLS))
  ok(SNAP.tasks.find((t) => t.id === 'dr2').done === true && frame.srcdoc === before, 'and the page is NOT rebuilt under his thumb')
  window.dispatchEvent(new window.MessageEvent('message', { data: { source: 'daily-report', type: 'toggle-task', id: 'dr2', done: false }, source: frame.contentWindow }))
  await settle()
  ok(SNAP.tasks.find((t) => t.id === 'dr2').done === false, 'ticking it again reopens it')
  // A fast double click: the document reports "done" then "not done", and the task ends up open.
  CALLS.length = 0
  window.dispatchEvent(new window.MessageEvent('message', { data: { source: 'daily-report', type: 'toggle-task', id: 'dr2', done: true }, source: frame.contentWindow }))
  window.dispatchEvent(new window.MessageEvent('message', { data: { source: 'daily-report', type: 'toggle-task', id: 'dr2', done: false }, source: frame.contentWindow }))
  await settle()
  const sent = CALLS.filter((c) => c.name === 'toggleTask').map((c) => c.args[1])
  ok(sent.length === 2 && sent[0] === true && sent[1] === false && SNAP.tasks.find((t) => t.id === 'dr2').done === false, 'two quick clicks end with the task open, not stuck done', JSON.stringify(sent))
  CALLS.length = 0
  window.dispatchEvent(new window.MessageEvent('message', { data: { source: 'daily-report', type: 'toggle-task', id: 'dr1', done: true }, source: window }))
  await settle()
  ok(!CALLS.some((c) => c.name === 'toggleTask'), 'a message from anywhere but the report is ignored')

  // The report is a simple document: nothing in it opens a project any more, even if asked to.
  window.dispatchEvent(new window.MessageEvent('message', { data: { source: 'daily-report', type: 'open-project', id: 'sarah-whitfield' }, source: frame.contentWindow }))
  await settle()
  ok(!!document.querySelector('.previewpane.dr-pane') && __app.getDetail() !== 'sarah-whitfield', 'the report no longer opens projects: it stays a document')
  ok(!/<a\s|href="#|data-project|position:sticky/.test(frame.srcdoc.replace(/<link[^>]*>/g, '')), 'and the document itself has no links and nothing that follows the scroll')
  pane.querySelector('.pv-back').dispatchEvent(new window.Event('click'))
  await settle(); await settle()
  if (document.querySelector('.previewpane.dr-pane')) { window.dispatchEvent(new window.Event('popstate')); await settle() }

  // Notes already written today: nothing is asked for, and the button offers a rewrite.
  DAILY.row = { reportDate: today, status: 'ready', error: '', generatedAt: new Date().toISOString(),
    notes: { briefing: 'One overdue contract.', tasks: { dr1: { how: 'Open the booking tab and send it.', send: 'A two-line nudge.' } }, covered: ['dr1', 'dr2'], focus: { title: 'Holiday outreach', why: 'It is leads work.', firstStep: 'Pull last year\'s list.' } } }
  DAILY.calendarFails = true
  CALLS.length = 0
  __app.setDetail(null); __app.setTab('home'); __app.render(); await settle()
  __app.openDailyReport()
  await settle(); await settle()
  pane = document.querySelector('.previewpane.dr-pane'); frame = pane.querySelector('iframe.pv-frame')
  ok(!CALLS.some((c) => c.name === 'requestDailyNotes'), 'notes already written today are not asked for again')
  ok(frame.srcdoc.includes('Open the booking tab and send it.') && frame.srcdoc.includes('One overdue contract.'), 'Claude\'s notes are on the page')
  ok(pane.querySelector('.pv-sub').textContent.includes('calendar could not be read'), 'a calendar that cannot be read says so, and the report still opens', pane.querySelector('.pv-sub').textContent)
  const rw = pane.querySelector('.dr-rewrite')
  ok(rw.textContent === 'Rewrite notes' && !rw.disabled, 'the button offers a rewrite')
  rw.dispatchEvent(new window.Event('click'))
  await settle()
  ok(CALLS.some((c) => c.name === 'requestDailyNotes' && c.args[0] === today), 'Rewrite notes asks the Mac again')
  ok(frame.srcdoc.includes('Open the booking tab and send it.'), 'and the last notes stay on the page while it waits')
  __app.openDailyReport()
  ok(document.querySelectorAll('.previewpane.dr-pane').length === 1, 'opening it twice does not stack two reports')
  pane.querySelector('.pv-back').dispatchEvent(new window.Event('click'))
  await settle(); await settle()
  if (document.querySelector('.previewpane.dr-pane')) { window.dispatchEvent(new window.Event('popstate')); await settle() }
  ok(!document.querySelector('.previewpane.dr-pane') && !document.body.classList.contains('previewing'), 'Home (back) closes it')

  DAILY.row = null; DAILY.calendarFails = false
  SNAP.tasks = savedTasks
  __app.setDetail(null)
}

console.log('\n== el() never gets two top-level elements ==')
{
  // el() returns ONLY the first top-level element of its HTML. A label-and-value pair written as one
  // string silently loses the value; that left every field on the contact sheet blank and the booking
  // gate with labels and no values (found 2026-10-23). This scans every el('...') literal in app.js.
  const src = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8')
  const VOID = new Set(['input', 'br', 'img', 'hr', 'meta', 'link', 'source', 'col', 'wbr'])
  const bad = []
  src.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/\bel\(/g)) {
      const rest = line.slice(m.index + 3)
      let depth = 1, j = 0, q = null
      while (j < rest.length && depth > 0) {
        const c = rest[j]
        if (q) { if (c === '\\') { j += 2; continue } if (c === q) q = null }
        else if (c === "'" || c === '"' || c === '`') q = c
        else if (c === '(') depth++
        else if (c === ')') depth--
        j++
      }
      const html = [...rest.slice(0, j - 1).matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((x) => x[1]).join('')
      if (!html.includes('<')) continue
      let d = 0, top = 0
      for (const t of html.matchAll(/<(\/?)([a-zA-Z0-9]+)[^>]*?(\/?)>/g)) {
        if (t[1]) { d--; continue }
        if (d === 0) top++
        if (VOID.has(t[2].toLowerCase()) || t[3]) continue
        d++
      }
      if (top > 1) bad.push(i + 1)
    }
  })
  ok(bad.length === 0, 'every el() call builds exactly one element', bad.join(', '))
}

console.log('\n== the date-conflict mark names the other project ==')
{
  const saved = SNAP.projects
  const on = (id, client) => ({ ...PROJECT, id, client, bucket: 'active', eventDate: '2027-03-06' })
  document.querySelectorAll('.sheet, .previewpane').forEach((x) => x.remove())
  const marks = () => [...document.querySelectorAll('#view .card')].map((c) => [c.querySelector('.name')?.textContent, c.querySelector('.cmark-conflict')?.textContent || ''])
  SNAP.projects = [...saved, on('cf-a', 'Clash One'), on('cf-b', 'Clash Two')]
  __app.setDetail(null); __app.setTab('pipeline'); __app.renderPipeline(); await settle()
  let m = Object.fromEntries(marks())
  ok(m['Clash One'] === 'Date conflict with Clash Two' && m['Clash Two'] === 'Date conflict with Clash One', 'two projects on one date each name the other', JSON.stringify(m))
  SNAP.projects = [...saved, on('cf-a', 'Clash One'), on('cf-b', 'Clash Two'), on('cf-c', 'Clash Three')]
  __app.renderPipeline(); await settle()
  m = Object.fromEntries(marks())
  ok(m['Clash One'] === 'Date conflict with Clash Two and Clash Three', 'three on one date: both others are named', m['Clash One'])
  SNAP.projects = [...saved, on('cf-a', 'Clash One'), on('cf-b', 'Clash Two'), on('cf-c', 'Clash Three'), on('cf-d', 'Clash Four')]
  __app.renderPipeline(); await settle()
  m = Object.fromEntries(marks())
  ok(m['Clash One'] === 'Date conflict with Clash Two and Clash Three and Clash Four', 'four on one date: every one named, joined with "and"', m['Clash One'])
  // The project page: each name is a link that opens that project.
  __app.renderDetail('cf-a'); await settle()
  const box = document.querySelector('#view .conflict')
  ok(!!box && box.textContent.replace(/\s+/g, ' ').includes('Potential date conflict') && box.querySelector('span').textContent === 'with Clash Two and Clash Three and Clash Four', 'the project page names every clash', box && box.textContent)
  const links = box ? [...box.querySelectorAll('.conflict-link')] : []
  ok(links.length === 3 && links[1].textContent === 'Clash Three', 'and each name is a link', String(links.length))
  links[1].dispatchEvent(new window.Event('click')); await settle()
  const box2 = document.querySelector('#view .conflict')
  ok(!!box2 && box2.querySelector('span').textContent === 'with Clash One and Clash Two and Clash Four', 'tapping a name opens THAT project (its own flag now lists the other three)', box2 && box2.textContent)
  __app.setDetail(null); __app.setTab('pipeline')
  ok(Object.entries(m).filter(([k]) => !k.startsWith('Clash')).every(([, v]) => v === ''), 'a project alone on its date carries no mark')
  SNAP.projects = saved
  __app.renderPipeline(); await settle()
}

console.log('\n== TidyCal bookings: the green card and the bar ==')
{
  const saved = SNAP.projects
  const soon = (h) => new Date(Date.now() + h * 3600e3).toISOString()
  globalThis.__TC_EVENTS = [
    { booking: true, title: 'Event Strategy Call with Michael Bloemeke', startTime: soon(20), endTime: soon(20.2), guests: ['tc-one@example.test'] },
    { booking: true, title: 'Follow-Up Call with Michael Bloemeke', startTime: soon(48), endTime: soon(48.2), guests: ['tc-two@example.test'] },
    { booking: true, title: 'Event Strategy Call with Michael Bloemeke', startTime: soon(-3), endTime: soon(-2.8), guests: ['tc-past@example.test'] },
    { booking: false, title: 'Coffee', startTime: soon(5), endTime: soon(6), guests: ['tc-none@example.test'] },
  ]
  const mk = (id, client, email) => ({ ...PROJECT, id, client, bucket: 'active', eventDate: '2027-05-01', contactEmails: email })
  SNAP.projects = [...saved, mk('tc-a', 'Tidy One', 'TC-One@example.test'), mk('tc-b', 'Tidy Two', 'tc-two@example.test'), mk('tc-c', 'Tidy Past', 'tc-past@example.test'), mk('tc-d', 'Tidy None', 'tc-none@example.test')]
  document.querySelectorAll('.sheet, .previewpane').forEach((x) => x.remove())
  __app.setDetail(null); __app.setTab('pipeline')
  await __app.refreshTidyCal()
  __app.renderPipeline(); await settle()
  const glow = Object.fromEntries([...document.querySelectorAll('#view .card')].map((c) => [c.querySelector('.name')?.textContent, c.classList.contains('tc-glow')]))
  ok(glow['Tidy One'] === true, 'a call the client booked lights the card (email matched whatever its case)', JSON.stringify(glow))
  ok(glow['Tidy Two'] === true, 'a follow-up call booked through TidyCal lights it too')
  ok(glow['Tidy Past'] === false, 'a call that has already ended does not')
  ok(glow['Tidy None'] === false, 'a calendar event that is not a TidyCal booking does not')
  ok(Object.entries(glow).filter(([k]) => !k.startsWith('Tidy')).every(([, v]) => v === false), 'no other project lights up')
  __app.renderDetail('tc-a'); await settle()
  const bar = document.querySelector('#view .tcbar')
  ok(!!bar && bar.classList.contains('on') && /^TidyCal\s*Event Strategy Call, \w+day, \w+ \d+ at \d+:\d\d [AP]M$/.test(bar.textContent.trim()), 'the project page bar names the call and its time', bar && bar.textContent)
  __app.renderDetail('tc-d'); await settle()
  const bar2 = document.querySelector('#view .tcbar')
  ok(!!bar2 && !bar2.classList.contains('on') && bar2.textContent.includes('No call booked'), 'with nothing booked the bar is grey and says so', bar2 && bar2.textContent)
  globalThis.__TC_EVENTS = null
  __app.setDetail(null); __app.setTab('pipeline')
  await __app.refreshTidyCal()
  ok(__app.tidyCalFor(SNAP.projects.find((p) => p.id === 'tc-a')).length === 0, 'when the booking is gone from the calendar, the project lets go of it')
  SNAP.projects = saved
  __app.renderPipeline(); await settle()
}

console.log('\n== booking a TidyCal call from the phone ==')
{
  const saved = SNAP.projects
  SNAP.projects = [...saved, { ...PROJECT, id: 'tcb-a', client: 'Book Me', bucket: 'active', contactNames: 'Pat Booker', contactEmails: 'pat@example.test' }]
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  __app.setTab('pipeline'); __app.renderDetail('tcb-a'); await settle()
  const btns = [...document.querySelectorAll('#view .tcbook-btn')].map((b) => b.textContent.trim())
  ok(btns.join('|') === 'Follow-up call|Event planning call', 'the project page has both booking buttons', btns.join('|'))
  document.querySelector('#view .tcbook-btn').dispatchEvent(new window.Event('click')); await settle()
  const f = document.querySelector('.sheet .tcbook-frame')
  ok(!!f && f.src === 'https://tidycal.com/m8n7r2r/follow-up-call?embed=1&name=Pat%20Booker&email=pat%40example.test', 'Follow-up call opens TidyCal with the name and email filled in', f && f.src)
  ok(document.querySelector('.sheet .sheet-title').textContent === 'Book a follow-up call', 'the panel says what it books')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  document.querySelectorAll('#view .tcbook-btn')[1].dispatchEvent(new window.Event('click')); await settle()
  ok(document.querySelector('.sheet .sheet-title').textContent === 'Book an event planning call' && /event-strategy-call-manual\?embed=1&name=/.test(document.querySelector('.sheet .tcbook-frame').src), 'Event planning call opens the long-window page')
  const ph = document.querySelector('.sheet .tcbook-phone b')
  ok(!!ph && ph.textContent === PROJECT.contactPhones, 'the event planning panel shows their phone to copy (TidyCal cannot take it from the link)', ph && ph.textContent)
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  __app.setDetail(null); __app.setTab('calendar'); __app.render(); await settle()
  const cal = [...document.querySelectorAll('#view .tcbook-cal .tcbook-btn')]
  ok(cal.length === 2, 'the Calendar page has both booking buttons', String(cal.length))
  if (cal[0]) { cal[0].dispatchEvent(new window.Event('click')); await settle() }
  const f2 = document.querySelector('.sheet .tcbook-frame')
  ok(!!f2 && f2.src === 'https://tidycal.com/m8n7r2r/follow-up-call?embed=1', 'from the Calendar page the TidyCal page opens blank', f2 && f2.src)
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  SNAP.projects = saved
  __app.setTab('pipeline'); __app.renderPipeline(); await settle()
}

console.log('\n== the Playbook reads the real pages (2026-12-09) ==')
{
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  PLAYBOOK.fails = false
  PLAYBOOK.pages = [
    { id: '00 Big projects', num: '00', parentNum: '', title: 'Big projects', summary: 'The larger things, in order.', updated: '2026-12-09', body: '1. **The doctor\'s office form.** Build it first.\n2. A second project.\n\n## Sources\n\n1. Michael, December 9.' },
    { id: '04 The sales call', num: '04', parentNum: '', title: '04 The sales call', summary: 'How a call runs.', updated: '', body: 'Intro text with a [[04.1 The call step by step|link to the steps]].\n\n## Before the call\n\nRead the form.\n\n## During\n\n> [!quote] Jonah, September 3\n> Book a meeting from a meeting.\n\n## After\n\n| Step | Who |\n|---|---|\n| Proposal | You |\n\n## Sources\n\n1. The 09-03 recording.' },
    { id: '04.1 The call step by step', num: '04.1', parentNum: '04', title: '04.1 The call step by step', summary: 'Each step.', updated: '', body: 'Step one is to listen.\n\n> [!open] Does the call still run long?\n> Ask Michael.' },
    { id: '05 After the call', num: '05', parentNum: '', title: '05 After the call', summary: '', updated: '', body: 'Send the proposal page.' },
  ]
  try { window.localStorage.removeItem('crm-playbook-open') } catch (e) { /* jsdom */ }
  CALLS.length = 0
  __app.navigate('playbook'); await settle(); await settle()
  const pbText = () => document.querySelector('#view').textContent
  ok(CALLS.some((c) => c.name === 'loadPlaybookPages'), 'opening the Playbook reads the copied pages')
  ok(pbText().includes('Big projects') && pbText().includes('The doctor\'s office form.'), 'the front page shows Big projects in full')
  ok(!pbText().includes('Michael, December 9.'), 'without its Sources footnotes')
  ok(!pbText().includes('Your business is a doctor\'s office') && !document.querySelector('#view .pb-track'), 'the old hand-copied October page is gone')
  const heads = [...document.querySelectorAll('#view .pb-h2')].map((h) => h.textContent)
  ok(heads.includes('Contents'), 'then the Contents', heads.join('|'))
  const rows = [...document.querySelectorAll('#view .pb-chap > .pb-row .pb-row-t')].map((r) => r.textContent)
  ok(rows.join('|') === '04 The sales call|05 After the call', 'one row per chapter, in number order, without page 00', rows.join('|'))
  ok([...document.querySelectorAll('#view .pb-chap-kids .pb-link')].map((b) => b.textContent).join('|') === '04.1 The call step by step', 'with its pages listed underneath')
  document.querySelector('#view .pb-chap > .pb-row').dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await settle()
  ok(__app.getPbOpen() === '04 The sales call' && document.querySelector('#view .pb-title').textContent === 'The sales call', 'tapping a chapter opens it, titled without its number')
  ok(document.querySelector('#view .pb-trail').textContent.includes('Playbook'), 'with a trail back to the front page')
  ok([...document.querySelectorAll('#view .pb-toc li')].map((l) => l.textContent).join('|') === 'Before the call|During|After', '"On this page" lists its sections, not Sources')
  ok(!!document.querySelector('#view .pb-quote figcaption') && document.querySelector('#view .pb-quote').textContent.includes('Book a meeting from a meeting.'), 'a quote callout shows the words and who said them')
  ok(!!document.querySelector('#view .pb-table table'), 'tables are drawn')
  ok(!!document.querySelector('#view .pb-sources') && document.querySelector('#view .pb-sources').textContent.includes('The 09-03 recording.'), 'Sources are drawn as the footer')
  ok([...document.querySelectorAll('#view .pb-kids .pb-row-t')].map((r) => r.textContent).join('|') === '04.1 The call step by step', 'the pages inside the chapter are listed')
  ok(document.querySelector('#view .pb-pn .pb-next') && document.querySelector('#view .pb-pn .pb-next').textContent.includes('The call step by step'), 'Next goes to the following page in reading order')
  const inner = [...document.querySelectorAll('#view .pb-body .pb-link')].find((b) => b.textContent === 'link to the steps')
  ok(!!inner, 'a [[link]] to another page is a tappable link')
  inner.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await settle()
  ok(__app.getPbOpen() === '04.1 The call step by step' && !!document.querySelector('#view .pb-open'), 'it opens that page, with its open-question callout')
  ok(document.querySelector('#back-label').textContent === 'The sales call', 'Back names the page he came from')
  __app.goBack(); await settle()
  ok(__app.getPbOpen() === '04 The sales call' && __app.getTab() === 'playbook', 'and Back returns to it')
  const sb = document.querySelector('#view .pb-search input')
  sb.value = 'listen'; sb.dispatchEvent(new window.Event('input')); await settle()
  ok(document.querySelector('#view .pb-count').textContent === '1 page mention “listen”', 'search counts the pages that mention the words', document.querySelector('#view .pb-count').textContent)
  ok(document.querySelector('#view .pb-row-s strong') && document.querySelector('#view .pb-row-s strong').textContent === 'listen', 'with the word in bold in the snippet')
  sb.value = 'zebra'; sb.dispatchEvent(new window.Event('input')); await settle()
  ok(document.querySelector('#view .pb-count').textContent === 'Nothing in the Playbook mentions “zebra”', 'and says so when nothing matches')
  __app.pbGo('', ''); await settle()
  ok(__app.getPbOpen() === '' && !!document.querySelector('#view .pb-chap'), 'the trail\'s Playbook link returns to the front page')
  const faded = [...document.querySelectorAll('#view .pb-doc *')].filter((n) => /faint|muted/.test(n.getAttribute('style') || ''))
  ok(!faded.length, 'no faded text anywhere on the Playbook')
  // The Playbook's classes belong to the Playbook. The old page's .pb-h and .pb-blurb were borrowed by
  // the Website page and silently lost their styles when the old page went; this keeps that from recurring.
  const borrowed = []
  for (const pg of ['home', 'pipeline', 'completed', 'archived', 'deleted', 'contacts', 'tasks', 'alerts', 'finance', 'inbox', 'proposals', 'calendar', 'stats', 'website', 'files', 'settings', 'shows', 'builder']) {
    __app.navigate(pg); await settle()
    const look = (where) => document.querySelectorAll('#view [class*="pb-"]').forEach((n) => borrowed.push(where + ': ' + n.className + ' "' + n.textContent.trim().slice(0, 40) + '"'))
    look(pg)
    // and every tab on the page (Settings, Finance, Website, Stats...)
    const tabs = [...document.querySelectorAll('#view .segb')].map((b) => b.textContent)
    for (const label of tabs) {
      const btn = [...document.querySelectorAll('#view .segb')].find((b) => b.textContent === label)
      if (!btn) continue
      btn.dispatchEvent(new window.Event('click')); await settle()
      look(pg + '/' + label)
    }
  }
  ok(!borrowed.length, 'no other page uses the Playbook\'s styles', borrowed.slice(0, 5).join(' | '))
  __app.navigate('home')
}

console.log('\n== contact classification and outreach ==')
{
  const original = SNAP.contacts
  const make = (name, relationship, tags = []) => ({
    id: name, name, relationship, type: 'client', tags, emails: [name + '@example.org'], phones: [], notes: '',
  })
  SNAP.contacts = [make('Ready', 'yes'), make('Review', ''), make('Skip', 'blacklist'), make('Bounce', 'yes', ['Email bounced'])]
  __app.setSnap(SNAP)
  __app.navigate('contacts')
  const pick = (label) => [...document.querySelectorAll('#view .chip')].find(b => b.textContent === label).click()
  const list = () => [...document.querySelectorAll('#clist .name')].map(el => el.textContent.trim()).join(',')
  pick('Outreach')
  ok(list() === 'Ready', 'outreach leaves behind bounced and blacklisted contacts', list())
  pick('Blacklist')
  ok(list() === 'Skip', 'blacklist is separately reviewable')
  pick('Unclassified')
  ok(list() === 'Review', 'unclassified shows only unresolved contacts')
  document.querySelector('#clist .card').click()
  const black = [...document.querySelectorAll('.sheet .relchip')].find(b => b.textContent === 'Blacklist')
  black.click()
  await settle()
  ok(CALLS.some(c => c.name === 'updateContact' && c.args[0] === 'Review' && c.args[1].relationship === 'blacklist'), 'Blacklist saves as a contact relationship')
  ok(!list().includes('Review'), 'a classified contact leaves the review filter immediately')
  document.querySelectorAll('.sheet').forEach(s => s.remove())
  pick('All')
  SNAP.contacts = [make('EventPro','yes',['Keep']), make('Direct','yes'),
    { ...make('Partner',''), type:'vendor' }, make('Stop','blacklist',['Vendor'])]
  __app.setSnap(SNAP)
  __app.navigate('contacts')
  pick('Yes')
  document.querySelectorAll('#clist .card')[1].click()
  const vendorSwitch = () => [...document.querySelectorAll('.sheet .people-chips .chip')].find(b => b.textContent === 'Vendor')
  vendorSwitch().click()
  await settle()
  ok(vendorSwitch().getAttribute('aria-pressed') === 'true', 'vendor switch redraws in the contact sheet')
  ok(CALLS.some(c => c.name === 'updateContact' && c.args[0] === 'EventPro' &&
    JSON.stringify(c.args[1]) === '{"tags":["Keep","Vendor"]}'), 'vendor switch only updates tags and preserves existing ones')
  document.querySelectorAll('.sheet').forEach(s => s.remove())
  pick('Vendor')
  ok(list() === 'EventPro', 'Vendor and Yes combine')
  pick('Outreach')
  ok(list() === 'EventPro', 'vendor outreach excludes blacklisted and vendor-only records')
  pick('All')
  ok(list() === 'EventPro,Partner,Stop', 'Vendor includes all legacy and dual-role contacts')
  pick('Client')
  ok(list() === 'EventPro,Stop', 'selecting both roles shows the intersection')
  pick('Client')
  pick('Unclassified')
  ok(!list(), 'vendors without a client role stay out of the client review queue')
  pick('Yes')
  document.querySelector('#clist .card').click()
  vendorSwitch().click()
  await settle()
  ok(!list() && SNAP.contacts[0].relationship === 'yes' && SNAP.contacts[0].tags.join() === 'Keep', 'turning vendor off keeps Yes and removes the row from the vendor filter')
  document.querySelectorAll('.sheet').forEach(s => s.remove())
  pick('Vendor')
  pick('All')
  ok(list() === 'Direct,EventPro,Partner,Stop', 'no role filter shows all contacts')
  const input = document.querySelector('#cq')
  input.value = 'eventpro'
  input.dispatchEvent(new window.Event('input'))
  pick('Client')
  ok(list() === 'EventPro', 'search is preserved when changing filters')
  document.querySelector('#clist .card').click()
  const topClient = [...document.querySelectorAll('.sheet .people-chips .chip')].find(b => b.textContent === 'Top client')
  topClient.click()
  await settle()
  document.querySelectorAll('.sheet').forEach(s => s.remove())
  pick('Clear filters')
  pick('Monthly 1')
  ok(list() === 'EventPro', 'monthly membership edits are reflected immediately')
  pick('Clear filters')
  const originalLinks = SNAP.links
  SNAP.links = { 'test-vendor': ['Partner'] }
  __app.setSnap(SNAP)
  const tagger = __app.contactTagger({id:'test-vendor'})
  const statusButton = [...tagger.querySelectorAll('button')].find(b => b.textContent === 'Yes')
  statusButton.click()
  await settle()
  const partner = SNAP.contacts.find(c => c.id === 'Partner')
  ok(partner.type === 'client' && partner.relationship === 'yes' && partner.tags.includes('Vendor'), 'marking a vendor Yes during project closeout keeps both roles')
  ok(CALLS.some(c => c.name === 'updateContact' && c.args[0] === 'Partner' && c.args[1].type === 'client' && c.args[1].tags.includes('Vendor') && c.args[1].relationship === 'yes'), 'client status and vendor role are saved in one update')
  SNAP.links = originalLinks
  let chosen
  __app.openContactPicker({onChoose: c => { chosen = c }})
  const clickByLabel = text => [...document.querySelectorAll('.sheet button')].find(b => b.textContent.trim() === text).click()
  clickByLabel('+ Create a new contact')
  document.querySelector('.sheet input').value = 'New planner'
  clickByLabel('Vendor')
  clickByLabel('Create and attach')
  ok(chosen && chosen.client && chosen.vendor && chosen.name === 'New planner', 'adding a planner through a project keeps both roles')
  __app.openContactPicker({onChoose: c => { chosen = c }})
  clickByLabel('+ Create a new contact')
  document.querySelector('.sheet input').value = 'New vendor'
  clickByLabel('Client')
  clickByLabel('Vendor')
  clickByLabel('Create and attach')
  ok(chosen && chosen.client === false && chosen.vendor && chosen.name === 'New vendor', 'a new vendor can be saved without a client role')
  SNAP.contacts = original
  __app.setSnap(SNAP)
  __app.navigate('home')
}

console.log('\n== the archive sheet works the same as on the Mac (2026-12-09) ==')
{
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  const savedCfg = SNAP.config
  SNAP.config = { archiveReasons: ['Went with someone else', 'Budget', 'Other'] }
  __app.openArchiveSheet(PROJECT); await settle()
  const sel = document.querySelector('.sheet select')
  const archiveBtn = () => [...document.querySelectorAll('.sheet .btn-gold')].find((b) => b.textContent === 'Archive')
  ok(sel.value === 'Went with someone else', 'the first reason is chosen to start with', sel.value)
  ok(!archiveBtn().disabled, 'so Archive is ready at once')
  sel.value = 'Other'; sel.dispatchEvent(new window.Event('change'))
  ok(archiveBtn().disabled, '"Other" with no words cannot be archived')
  const other = [...document.querySelectorAll('.sheet input.field-input')].find((i) => i.placeholder === 'Enter a reason…')
  other.value = 'Moved the party to spring'; other.dispatchEvent(new window.Event('input'))
  ok(!archiveBtn().disabled, 'and can once he says what happened')
  CALLS.length = 0
  archiveBtn().dispatchEvent(new window.Event('click')); await settle()
  const arc = CALLS.find((c) => c.name === 'archiveProject')
  ok(arc && arc.args[1] === 'Moved the party to spring', 'his words are the reason saved', JSON.stringify(arc && arc.args))
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  PROJECT.bucket = 'active'; PROJECT.archiveReason = ''
  __app.openArchiveSheet(PROJECT); await settle()
  ;[...document.querySelectorAll('.sheet .linkbtn')].find((b) => b.textContent === 'Edit list').dispatchEvent(new window.Event('click')); await settle()
  const rows = [...document.querySelectorAll('.sheet .setf input')].map((i) => i.value)
  ok(rows.join('|') === 'Went with someone else|Budget', '"Other" is not in the editable list', rows.join('|'))
  ;[...document.querySelectorAll('.sheet .linkbtn')].find((b) => b.textContent === '+ Add reason').dispatchEvent(new window.Event('click')); await settle()
  const ins = [...document.querySelectorAll('.sheet .setf input')]
  ins[ins.length - 1].value = 'Date taken'; ins[ins.length - 1].dispatchEvent(new window.Event('input'))
  CALLS.length = 0
  ;[...document.querySelectorAll('.sheet .btn-gold')].find((b) => b.textContent === 'Save list').dispatchEvent(new window.Event('click')); await settle()
  const saved = CALLS.find((c) => c.name === 'saveConfigPatch')
  ok(saved && saved.args[0].archiveReasons.join('|') === 'Went with someone else|Budget|Date taken|Other', 'a reason added on the phone lands before "Other", which stays last', JSON.stringify(saved && saved.args))
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  SNAP.config = savedCfg
}

console.log('\n== moving into a Booked stage pulls the new tasks at once (2026-12-09) ==')
{
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  const saved = { structure: SNAP.structure, payments: SNAP.payments, stage: PROJECT.stageId, leave: PROJECT.leaveHomeTime, back: PROJECT.backHomeTime }
  SNAP.structure = { umbrellas: [
    { id: 'u1', label: 'First contact', role: 'first', stages: [{ id: 'inq', name: 'Inquiry' }] },
    { id: 'u2', label: 'Booked', role: 'booked', stages: [{ id: 'bk', name: 'Payment made' }] },
  ] }
  SNAP.payments = [{ id: 'pay1', projectId: PROJECT.id, amount: 1500, dateReceived: '2026-12-01', pending: false }]
  PROJECT.leaveHomeTime = '17:00'; PROJECT.backHomeTime = '23:00'
  CALLS.length = 0
  __app.setTab('pipeline'); __app.moveToStage(PROJECT, { id: 'bk', name: 'Payment made' }); await settle(); await settle()
  ok(CALLS.some((c) => c.name === 'setStage') && CALLS.some((c) => c.name === 'loadEverything'), 'after the move the phone reloads, so the three new tasks show straight away', CALLS.map((c) => c.name).join(','))
  __app.setSnap(SNAP) // the stub reload hands back an empty snapshot; put the real one back
  CALLS.length = 0
  __app.moveToStage(PROJECT, { id: 'inq', name: 'Inquiry' }); await settle(); await settle()
  ok(CALLS.some((c) => c.name === 'setStage') && !CALLS.some((c) => c.name === 'loadEverything'), 'a move anywhere else does not', CALLS.map((c) => c.name).join(','))
  SNAP.structure = saved.structure; SNAP.payments = saved.payments; PROJECT.stageId = saved.stage; PROJECT.leaveHomeTime = saved.leave; PROJECT.backHomeTime = saved.back
  __app.setSnap(SNAP)
}

console.log('\n== the gig timeline at the top of the Details tab (2026-12-14) ==')
{
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  const TLC = await import('../timeline-core.js')
  const savedTl = PROJECT.timeline
  // Sharita's evening, as saved by the Mac.
  PROJECT.timeline = JSON.stringify([
    { id: 'arrive', time: '4:15 PM', label: 'Michael and photographer arrive', kind: 'me' },
    { id: 'cocktail', time: '5:30 PM', end: '7:00 PM', label: 'Cocktail hour (pre-function area)', kind: 'event' },
    { id: 'mingle', time: '5:30 PM', end: '7:00 PM', label: 'Mingling mentalism', kind: 'perform' },
    { id: 'dinner', time: '7:00 PM', end: 'about 8:35 PM', label: 'Dinner (dining room)', kind: 'event' },
    { id: 'show', time: '8:35 PM', end: '9:05 PM', label: 'The show', kind: 'perform' },
    { id: 'leave', time: 'about 9:55 PM', label: 'Michael leaves (estimate)', kind: 'me' },
  ])
  const tab = __app.detailsTab(PROJECT)
  ok(tab.firstElementChild && tab.firstElementChild.classList.contains('tl-card'), 'the timeline is the first thing on the Details tab, as at the top of Event details on the Mac')
  const blocks = [...tab.querySelectorAll('.tl-block')]
  ok(blocks.length === 4, 'every stretch with an end is a block on the line (4)', blocks.length)
  ok(tab.querySelectorAll('.tl-moment').length === 2, 'the arrival and the leaving are ticks with their words below (2)')
  ok(tab.querySelector('.tl-moment .tl-mt').textContent === '4:15 PM' && tab.textContent.includes('Michael leaves (estimate)'), 'a moment shows its time and what happens')
  ok(tab.textContent.includes('Mingling mentalism') && tab.textContent.includes('5:30 to 7:00 PM'), 'a block carries its name and its times')
  // The same positions as the Mac: the phone draws exactly what timeline-core.js lays out.
  const W = parseFloat(tab.querySelector('.tl-draw').style.width)
  ok(W >= 680, 'a phone draws the line at least 680 pixels wide and scrolls sideways', W)
  const L = TLC.layoutTimeline(TLC.parseTimeline(PROJECT.timeline), W)
  const show = L.blocks.find((b) => b.entry.id === 'show')
  const showEl = blocks.find((b) => b.textContent.startsWith('The show'))
  ok(showEl && Math.abs(parseFloat(showEl.style.left) - show.x0) < 0.2, 'the show block sits where the shared layout puts it', showEl && showEl.style.left + ' vs ' + show.x0)
  ok(!tab.querySelector('.tl-card .hint, .tl-card .faint, .tl-card .fin-h'), 'no faded text classes in the timeline')

  // An empty project offers to build one, seeded from the times already on file.
  const bare = { ...PROJECT, id: 'tl-bare', timeline: '', arrivalTime: '18:00', eventStartTime: '6:30 PM', showStartTime: '' }
  const btab = __app.detailsTab(bare)
  ok(btab.querySelector('.tl-edit').textContent === 'Build the timeline' && btab.textContent.includes('No timeline yet'), 'a project with no timeline says so and offers to build one')
  btab.querySelector('.tl-edit').dispatchEvent(new window.Event('click')); await settle()
  const labs = [...document.querySelectorAll('.sheet .tl-lab')].map((i) => i.value)
  const starts = [...document.querySelectorAll('.sheet .tl-start')].map((i) => i.value)
  ok(labs.join('|') === 'Michael arrives|Guests arrive' && starts.join('|') === '6:00 PM|6:30 PM', 'the first draft comes from Arrival and Event start, in 12-hour time', labs.join('|') + ' / ' + starts.join('|'))
  // Add the show as a block and save.
  ;[...document.querySelectorAll('.sheet .addbtn')].find((b) => b.textContent.includes('Add a row')).dispatchEvent(new window.Event('click')); await settle()
  const rowsEls = [...document.querySelectorAll('.sheet .tl-erow')]
  const last = rowsEls[rowsEls.length - 1]
  const set = (sel, v) => { const i = last.querySelector(sel); i.value = v; i.dispatchEvent(new window.Event(i.tagName === 'SELECT' ? 'change' : 'input')); i.dispatchEvent(new window.Event('blur')) }
  set('.tl-lab', 'The show'); set('.tl-start', '20:00'); set('.tl-end', '8:45pm'); set('.tl-kind', 'perform')
  ok(last.querySelector('.tl-start').value === '8:00 PM' && last.querySelector('.tl-end').value === '8:45 PM', 'typed times are tidied to 12-hour on the way out of the box')
  CALLS.length = 0
  ;[...document.querySelectorAll('.sheet .btn-gold')].find((b) => b.textContent === 'Save timeline').dispatchEvent(new window.Event('click')); await settle(); await settle()
  const w = CALLS.find((c) => c.name === 'updateProjectField')
  const savedRows = w ? JSON.parse(w.args[2]) : []
  ok(w && w.args[0] === 'tl-bare' && w.args[1] === 'timeline', 'saving writes the whole timeline to the timeline field', JSON.stringify(w && w.args.slice(0, 2)))
  ok(savedRows.map((r) => r.label).join('|') === 'Michael arrives|Guests arrive|The show' && savedRows[2].end === '8:45 PM' && savedRows[2].kind === 'perform' && !('end' in savedRows[0]), 'saved in time order, a block keeps its end, a moment has none', w && w.args[2])
  ok(!document.querySelector('.sheet .tl-erow'), 'the sheet closes after saving')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  PROJECT.timeline = savedTl
}

console.log('\n== PDFs open in the iPhone\'s own viewer, fitted to the screen (2026-12-14) ==')
{
  // Michael: general.pdf opened wider than the phone in the in-page sheet. On the phone a PDF now goes
  // to the native PdfViewer plugin; the sheet is only the fallback.
  const saved = window.Capacitor
  const sheets = () => document.querySelectorAll('.sheet.pdfsheet').length
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  const shown = []
  window.Capacitor = { isNativePlatform: () => true, isPluginAvailable: (n) => n === 'PdfViewer', Plugins: { PdfViewer: {
    show: (o) => { shown.push(o); return Promise.resolve() },
  } } }
  __app.openFileViewer('general.pdf', 'https://example.test/signed/general.pdf', true); await settle()
  ok(shown.length === 1 && shown[0].title === 'general.pdf' && shown[0].url === 'https://example.test/signed/general.pdf', 'a PDF on the Files page goes to the native viewer with its name and link', JSON.stringify(shown))
  ok(sheets() === 0, 'and the too-wide in-page sheet does not open')
  __app.openFileViewer('Review Table Card.png', 'https://example.test/signed/card.png', false); await settle()
  ok(shown.length === 1 && sheets() === 1, 'a file that is not a PDF still opens the sheet')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  // A build whose native side has no viewer: the plugin call is "not implemented", so the sheet opens.
  window.Capacitor.Plugins.PdfViewer.show = () => Promise.reject(Object.assign(new Error('"PdfViewer" plugin is not implemented on ios'), { code: 'UNIMPLEMENTED' }))
  __app.openFileViewer('show.pdf', 'https://example.test/signed/show.pdf', true); await settle()
  ok(sheets() === 1 && document.querySelector('.sheet .pdfframe') && document.querySelector('.sheet .pdfframe').src.endsWith('/show.pdf'), 'with no native viewer, the PDF falls back to the sheet')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  // A real failure (say, a dead link) is reported, not hidden behind the sheet.
  window.Capacitor.Plugins.PdfViewer.show = () => Promise.reject(new Error('Could not download the PDF (status 400).'))
  __app.openFileViewer('mingling.pdf', 'https://example.test/signed/mingling.pdf', true); await settle()
  ok(sheets() === 0 && /status 400/.test(document.querySelector('#toast') ? document.querySelector('#toast').textContent : ''), 'a download error shows as a message', document.querySelector('#toast') && document.querySelector('#toast').textContent)
  // In a browser (no native shell) nothing changes: the sheet, as before.
  window.Capacitor = undefined
  __app.openFileViewer('general.pdf', 'https://example.test/signed/general.pdf', true); await settle()
  ok(sheets() === 1, 'outside the iPhone app a PDF still opens in the sheet')
  ok((await __app.showPdfNatively('x.pdf', { url: 'https://example.test/x.pdf' })) === false, 'showPdfNatively says false when there is no native viewer')
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  window.Capacitor = saved
}

console.log('\n== deleting a project clears its alerts, so the Mac and the phone agree (2026-12-16) ==')
{
  // The phone once showed 42 while the Mac showed none: 33 alerts for deleted gig-site leads stayed open
  // in the shared table. Deleting now dismisses them there, and the phone drops them at once.
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  const snap = __app.getSnap()
  const GONE = { ...PROJECT, id: 'gone-lead', client: 'Gone Lead', bucket: 'active' }
  snap.projects.push(GONE)
  const keepAlerts = snap.notifications
  snap.notifications = [
    { id: 'n-gone', projectId: 'gone-lead', kind: 'new-inquiry', label: 'New inquiry', createdAt: '2026-12-01T10:00:00.000Z', projectName: 'Gone Lead' },
    { id: 'n-keep', projectId: 'sarah-whitfield', kind: 'invoice-paid', label: 'Invoice paid', createdAt: '2026-12-02T10:00:00.000Z', projectName: 'Sarah Whitfield' },
  ]
  __app.updateCounts()
  const ab = () => document.querySelector('#nav-badge-alerts')
  ok(ab() && ab().textContent === '2', 'two alerts before the delete', ab() && ab().textContent)
  const before = CALLS.length
  __app.doDelete(GONE); await settle()
  ok(CALLS.slice(before).some((c) => c.name === 'deleteProject' && c.args[0] === 'gone-lead'), 'the delete goes to the shared data layer')
  ok(snap.notifications.length === 1 && snap.notifications[0].id === 'n-keep', "the deleted project's alert leaves the phone at once", JSON.stringify(snap.notifications.map((n) => n.id)))
  ok(ab().textContent === '1', 'the Alerts badge drops to 1 without waiting for a refresh', ab().textContent)
  ok(GONE.bucket === 'deleted', 'the project itself is in Deleted')
  snap.projects = snap.projects.filter((p) => p.id !== 'gone-lead')
  snap.notifications = keepAlerts
  __app.updateCounts()
}

console.log('\n' + (fails ? 'FAILURES: ' + fails : 'ALL PASS'))
process.exit(fails ? 1 : 0)
