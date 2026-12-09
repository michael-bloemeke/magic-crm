// PLAYBOOK: reads the Playbook's pages off disk for the Playbook page in the app.
//
// Michael, 2026-12-08: "completely scrap the entire page and start over... describe my business and
// how it runs, the protocol for certain things... something that I could give to a potential new
// employee or an assistant... kind of like the way Notion has like pages inside of pages."
//
// THE TEXT IS NOT IN THIS APP. Every page is a plain markdown file in `Business/Playbook pages/`, one
// folder up from this code, so the same files open in Obsidian, sit in the nightly business backup,
// and can be edited by hand or by Claude without touching any code (the CRM is never the only home
// of anything). This file only lists and reads them; nothing is cached, so an edit shows the next
// time the page is opened or the window regains focus.
//
// How a file becomes a page:
//   "04 The sales call.md"            number 04, a chapter on the front page
//   "04.2 Questions clients ask.md"   number 04.2, a page INSIDE chapter 04
//   "00 Big projects.md"              number 00 is special: the list at the top of the front page
// The number sets the order and the nesting; the rest of the name is the title. An optional block at
// the very top between two `---` lines carries `summary:` (the one line shown in the contents) and
// `updated:` (a date).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const PLAYBOOK_DIR = path.resolve(HERE, '..', 'Playbook pages')

const NAME_RE = /^(\d+(?:\.\d+)*)\s+(.+)\.md$/i

function splitFrontMatter(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n').replace(/^﻿/, '')
  const meta = {}
  if (!src.startsWith('---\n')) return { meta, body: src }
  const end = src.indexOf('\n---', 4)
  if (end < 0) return { meta, body: src }
  for (const line of src.slice(4, end).split('\n')) {
    const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (m) meta[m[1].toLowerCase()] = m[2].trim().replace(/^["']|["']$/g, '')
  }
  return { meta, body: src.slice(src.indexOf('\n', end + 1) + 1) }
}

const numKey = (num) => num.split('.').map((n) => Number(n))
function byNumber(a, b) {
  const x = numKey(a.num)
  const y = numKey(b.num)
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const d = (x[i] ?? -1) - (y[i] ?? -1)
    if (d) return d
  }
  return a.title.localeCompare(b.title)
}

export function loadPlaybook() {
  let names = []
  try {
    names = fs.readdirSync(PLAYBOOK_DIR)
  } catch {
    return { pages: [], folder: PLAYBOOK_DIR, missing: true }
  }
  const pages = []
  for (const name of names) {
    const m = NAME_RE.exec(name)
    if (!m) continue
    let raw = ''
    try {
      raw = fs.readFileSync(path.join(PLAYBOOK_DIR, name), 'utf8')
    } catch {
      continue
    }
    const { meta, body } = splitFrontMatter(raw)
    const num = m[1]
    const parentNum = num.includes('.') ? num.slice(0, num.lastIndexOf('.')) : ''
    pages.push({
      id: name.replace(/\.md$/i, ''),
      num,
      parentNum,
      title: meta.title || m[2].trim(),
      summary: meta.summary || '',
      updated: meta.updated || '',
      body,
    })
  }
  pages.sort(byNumber)
  return { pages, folder: PLAYBOOK_DIR, missing: false }
}

// ---- the phone's copy (2026-12-09) ----------------------------------------------------------------
// The phone cannot read this Mac's disk, so the pages are copied to the Supabase table
// `playbook_pages`, which the phone reads (mobile/supabase-data.js loadPlaybookPages). The FILES stay
// the source: this only ever makes the table match the folder, adding, changing, and removing rows.
// Nothing is ever written back to the files.
//
// When it runs: once when the app starts, then whenever a file in the folder changes (watched, with
// a short pause so a burst of saves is one sync), plus a ten-minute check in case the watch missed
// something. Each run compares the folder with what it last sent and does nothing, with no network
// at all, when the two match. Only the real app runs it (never a CRM_QUIET test copy).

const pageRow = (p) => ({ id: p.id, num: p.num, parent_num: p.parentNum, title: p.title, summary: p.summary, updated: p.updated, body: p.body })
const rowKey = (r) => JSON.stringify([r.num, r.parent_num, r.title, r.summary, r.updated, r.body])

let sent = null // id -> rowKey, as last confirmed in Supabase
let syncing = false
let again = false

export async function syncPlaybookToSupabase(sb) {
  if (syncing) {
    again = true
    return { skipped: true }
  }
  syncing = true
  try {
    const { pages, missing } = loadPlaybook()
    // A missing or unreadable folder must never empty the phone's copy.
    if (missing || !pages.length) return { ok: false, reason: 'no pages on disk' }
    const local = new Map(pages.map((p) => [p.id, pageRow(p)]))
    if (!sent) {
      const { data, error } = await sb().from('playbook_pages').select('id,num,parent_num,title,summary,updated,body')
      if (error) throw new Error(error.message)
      sent = new Map((data || []).map((r) => [r.id, rowKey(r)]))
    }
    const changed = [...local.values()].filter((r) => sent.get(r.id) !== rowKey(r))
    const removed = [...sent.keys()].filter((id) => !local.has(id))
    if (!changed.length && !removed.length) return { ok: true, changed: 0, removed: 0 }
    const now = new Date().toISOString()
    for (let i = 0; i < changed.length; i += 20) {
      const batch = changed.slice(i, i + 20).map((r) => ({ ...r, synced_at: now }))
      const { error } = await sb().from('playbook_pages').upsert(batch, { onConflict: 'id' })
      if (error) throw new Error(error.message)
      for (const r of batch) sent.set(r.id, rowKey(r))
    }
    if (removed.length) {
      const { error } = await sb().from('playbook_pages').delete().in('id', removed)
      if (error) throw new Error(error.message)
      for (const id of removed) sent.delete(id)
    }
    return { ok: true, changed: changed.length, removed: removed.length }
  } catch (e) {
    sent = null // re-read the table next time rather than trust a half-finished run
    throw e
  } finally {
    syncing = false
    if (again) {
      again = false
      setTimeout(() => void syncPlaybookToSupabase(sb).catch(() => {}), 1000)
    }
  }
}

// Starts the watcher and the ten-minute check. Returns a function that stops both.
export function watchPlaybook(sb, log = console) {
  const run = (why) =>
    syncPlaybookToSupabase(sb)
      .then((r) => { if (r?.changed || r?.removed) log.log(`[playbook] phone copy updated (${why}): ${r.changed} changed, ${r.removed} removed`) })
      .catch((e) => log.error('[playbook] could not update the phone copy:', e?.message || e))
  let timer = null
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => run('a page changed'), 2000) }
  let watcher = null
  try {
    watcher = fs.watch(PLAYBOOK_DIR, soon)
    watcher.on('error', () => {})
  } catch {
    /* folder missing: the ten-minute check still runs */
  }
  const first = setTimeout(() => run('app start'), 25_000)
  const every = setInterval(() => run('ten-minute check'), 10 * 60 * 1000)
  return () => {
    clearTimeout(timer)
    clearTimeout(first)
    clearInterval(every)
    watcher?.close()
  }
}
