// Communications layer for the CRM.
//
// When Gmail is connected (token present), this reads + sends real email via
// crm-gmail.mjs. Until then it serves DEMO data so the tab is usable. Claude
// drafting is still a built-in voice template until an Anthropic key is added.

import { loadAll } from './crm-data-core.mjs'
import {
  resolveProjectEmails,
  emailsForProject,
  contactsForProject as linkedContactsForProject,
} from './crm-links.mjs'
import {
  isConnected as gmailConnected,
  credentialsPresent,
  projectMail,
  inboxMail,
  pokeMail,
  sendMessage,
  createDraft,
  markThreadRead,
  hasModifyScope,
  starThread as gmailStarThread,
  starMessage as gmailStarMessage,
} from './crm-gmail.mjs'
import { composeOutgoing, stripMergeFields } from './crm-email-render.mjs'

export function isGmailConnected() {
  return gmailConnected()
}
export function isClaudeConnected() {
  return false // flip true once an Anthropic API key is configured
}

const MICHAEL = 'michael@michaelbloemeke.com'

function firstName(s) {
  const n = String(s || '').trim().split(/\s+/)[0] || ''
  return n.replace(/[^A-Za-z'-].*$/, '') || 'there'
}
function dateOf(entry) {
  const m = String(entry || '').match(/^([A-Za-z]+ \d{1,2}, \d{4})/)
  return m ? m[1] : ''
}
function fmtDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return ''
  const [y, m, d] = iso.split('-').map(Number)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${months[m - 1]} ${d}, ${y}`
}
function getProject(projectId) {
  return loadAll().projects.find((p) => p.id === projectId) || null
}

// emails + the lead contact's name come from the project's LINKED contacts now,
// not the project's contact_* strings, so what shows here follows whoever is
// attached to the project (the Gmail-style model).
function demoThreads(p, emails, leadName) {
  const email = emails[0] || '(no email on file)'
  const name = (leadName || '').trim() || email
  const fname = firstName(leadName)
  const logDates = (p.activityLog || []).map(dateOf).filter(Boolean)
  const d1 = logDates[logDates.length - 1] || fmtDate(p.eventDate) || 'Earlier'
  const d2 = logDates[0] || fmtDate(p.eventDate) || 'Recently'
  return [
    {
      id: `${p.id}-t1`,
      subject: `Magic for our ${p.eventType.toLowerCase()} event`,
      participants: [email, MICHAEL],
      lastDate: d2,
      messages: [
        {
          from: email,
          fromName: name,
          date: d1,
          body: `Hi Michael,\n\nWe'd love to have you for our event. Can you share availability and what the experience would look like?\n\nThanks,\n${fname}`,
        },
        {
          from: MICHAEL,
          fromName: 'Michael Bloemeke',
          date: d2,
          body: `Hi ${fname},\n\nThank you for reaching out! I'd love to be a part of it. I'll send over a few details and we can find a time to chat.\n\nThanks!`,
        },
      ],
    },
    {
      id: `${p.id}-t2`,
      subject: `Re: ${p.client} - planning details`,
      participants: [email, MICHAEL],
      lastDate: d2,
      messages: [
        {
          from: email,
          fromName: name,
          date: d2,
          body: `Quick question on timing and what you need from us the day of. Let me know!`,
        },
      ],
    },
  ]
}

export async function loadThreads(projectId) {
  const p = getProject(projectId)
  if (!p)
    return { connected: false, hasCredentials: credentialsPresent(), demo: true, contacts: [], threads: [], noEmail: true }

  const emails = emailsForProject(p.id) // real addresses of the project's linked contacts
  const leadName = (linkedContactsForProject(p.id)[0]?.name || '').trim()

  if (gmailConnected()) {
    if (emails.length === 0) {
      return { connected: true, hasCredentials: true, demo: false, contacts: [], threads: [], noEmail: true }
    }
    try {
      // { threads, stale?, error?, asOf? }: when Gmail cannot be reached the last complete copy comes
      // back marked stale, so the page shows it with a note rather than "no conversations".
      const mail = await projectMail(emails)
      return { connected: true, hasCredentials: true, demo: false, canMarkRead: hasModifyScope(), contacts: emails, ...mail }
    } catch (e) {
      return {
        connected: true,
        hasCredentials: true,
        demo: false,
        contacts: emails,
        threads: [],
        error: String(e?.message || e),
      }
    }
  }

  return {
    connected: false,
    hasCredentials: credentialsPresent(),
    demo: true,
    contacts: emails,
    threads: demoThreads(p, emails, leadName),
    noEmail: emails.length === 0,
  }
}

// Inbox: every thread touching a contact on any ACTIVE project, newest first,
// each tagged with the project it belongs to. Mail unrelated to the pipeline is
// filtered out because we only search the active projects' contact addresses.
//
// Since 2026-12-11 the saved copy and its refreshing live in crm-mail-sync.mjs, which re-downloads
// only the conversations that changed. `cachedOnly` hands back the last Inbox at once (the page
// paints that, then asks for the fresh one).
export async function loadInbox({ cachedOnly = false } = {}) {
  const active = loadAll().projects.filter((p) => p.bucket === 'active')

  // email (lowercased) -> { id, client }, resolved from each project's linked contacts
  const idx = resolveProjectEmails()
  const emailToProject = {}
  for (const p of active) {
    for (const e of idx[p.id] || []) {
      if (!emailToProject[e]) emailToProject[e] = { id: p.id, client: p.client }
    }
  }
  const emails = Object.keys(emailToProject)

  if (!gmailConnected()) {
    // Demo inbox: a few sample threads so the page is not empty before connecting.
    const demo = active.slice(0, 4).flatMap((p) =>
      demoThreads(p, idx[p.id] || [], linkedContactsForProject(p.id)[0]?.name || '')
        .slice(0, 1)
        .map((t) => ({ ...t, project: { id: p.id, client: p.client } })),
    )
    return { connected: false, hasCredentials: credentialsPresent(), demo: true, count: demo.length, threads: demo }
  }

  if (emails.length === 0) {
    return { connected: true, hasCredentials: true, demo: false, count: 0, threads: [] }
  }

  try {
    const mail = await inboxMail(emails, 100, { cachedOnly })
    const tagged = mail.threads.map((t) => {
      const hit = (t.participants || []).map((e) => String(e).toLowerCase()).find((e) => emailToProject[e])
      return { ...t, project: hit ? emailToProject[hit] : null }
    })
    // Already newest first; keep that order.
    return { connected: true, hasCredentials: true, demo: false, canMarkRead: hasModifyScope(), ...mail, count: tagged.length, threads: tagged }
  } catch (e) {
    return { connected: true, hasCredentials: true, demo: false, count: 0, threads: [], error: String(e?.message || e) }
  }
}

// Demo draft in Michael's voice (real Claude drafting comes with the Anthropic key).
export function draftReply({ projectId }) {
  const fname = firstName(linkedContactsForProject(projectId)[0]?.name || '')
  const draft = `Hi ${fname},\n\nThanks for the note! Everything's on track on my end. I'll get the next details over to you shortly, and let me know if any questions come up in the meantime.\n\nThanks!\nMichael`
  return { draft, demo: !isClaudeConnected() }
}

// Exported for crm-drafts.mjs: sending a draft from the CRM must refresh the Inbox like a reply does.
// The change shows up in Gmail's change feed; this only makes the next request look straight away.
export function invalidateInbox() {
  pokeMail()
}

// Mark a thread read in Gmail. Returns {ok:false, needsReconnect} if the token
// lacks the modify scope (so the UI can offer a one-time reconnect).
export async function markRead({ threadId }) {
  if (!gmailConnected()) return { ok: true, demo: true }
  try {
    await markThreadRead(threadId)
    invalidateInbox()
    return { ok: true }
  } catch (e) {
    const msg = String(e?.message || e)
    return { ok: false, error: msg, needsReconnect: /insufficient|scope|permission/i.test(msg) }
  }
}

// Star / unstar a conversation (the star in the conversations list). Writes the STARRED label to
// Gmail so the same star shows there. A no-op demo when Gmail isn't connected.
export async function starThread({ threadId, starred }) {
  if (!gmailConnected()) return { ok: true, demo: true, threadId, starred: !!starred }
  try {
    const r = await gmailStarThread(threadId, !!starred)
    invalidateInbox()
    return r
  } catch (e) {
    const msg = String(e?.message || e)
    return { ok: false, error: msg, needsReconnect: /insufficient|scope|permission/i.test(msg) }
  }
}

// Star / unstar a single message (the per-message star in the thread reader).
export async function starMessage({ messageId, starred }) {
  if (!gmailConnected()) return { ok: true, demo: true, messageId, starred: !!starred }
  try {
    const r = await gmailStarMessage(messageId, !!starred)
    invalidateInbox()
    return r
  } catch (e) {
    const msg = String(e?.message || e)
    return { ok: false, error: msg, needsReconnect: /insufficient|scope|permission/i.test(msg) }
  }
}

export async function sendEmail({ projectId, threadId, to, subject, body, format, attachments, inlineImages, mode }) {
  if (gmailConnected()) {
    const p = getProject(projectId)
    const subj = subject || `Re: ${p?.client || 'your event'}`
    // An HTML email (a rich thread reply) is run through the same compose pipeline as a per-project
    // email: chips stripped, spacing tightened, the signature appended, and any data: image turned
    // into an inline cid: attachment. That keeps a reply identical to what the compose box previews
    // and to every other email the CRM sends. A plain email keeps using `body` untouched. Any
    // explicitly-passed inlineImages (rare on this path) are merged with the signature's.
    const isHtml = format === 'html'
    const composed = isHtml ? composeOutgoing(stripMergeFields(body || '')) : null
    const payload = {
      to,
      subject: subj,
      threadId,
      attachments: Array.isArray(attachments) ? attachments : [],
      inlineImages: [...(Array.isArray(inlineImages) ? inlineImages : []), ...(composed ? composed.inlineImages : [])],
      ...(isHtml ? { html: composed.sendHtml, body: '' } : { body }),
    }
    // receiptHtml = the data:-image version of what went out, so a caller (sendProjectEmail) can
    // store an in-app receipt that matches the delivered email WITHOUT composing a second time.
    const receiptHtml = composed ? composed.receiptHtml : undefined
    if (mode === 'draft') {
      const r = await createDraft(payload)
      return { ok: true, demo: false, mode: 'draft', id: r.id, receiptHtml }
    }
    const r = await sendMessage(payload)
    // Replying clears the unread flag (best-effort; needs the modify scope).
    if (threadId) {
      try {
        await markThreadRead(threadId)
      } catch {
        // ignore; the send still succeeded
      }
      invalidateInbox()
    }
    return { ok: true, demo: false, mode: 'send', id: r.id, receiptHtml }
  }
  return { ok: true, demo: true, mode: mode || 'send' }
}
