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
