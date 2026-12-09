// PLAYBOOK CORE: the Playbook's pages, read the same way on the Mac and the phone (2026-12-09).
//
// The text of every page is a markdown file in `Business/Playbook pages/` (see crm-playbook.mjs).
// The Mac reads the folder; the phone reads the same pages from Supabase (`playbook_pages`, which the
// Mac keeps in step with the folder). Both then use THIS file to turn a page into blocks, find pages
// by name, split off the Sources, and search, so the two apps can never disagree about what a page
// says. The Mac draws the blocks with React (src/components/PlaybookPage.tsx); the phone draws them
// as HTML with pageHtml() below. Pure functions, no DOM, no network. Typed for the Mac in
// playbook-core.d.ts.
//
// Supported markdown, and nothing else:
//   ## Heading / ### Heading / #### Heading
//   paragraphs (a blank line ends one)
//   1. numbered lists and - bullet lists, nested by indenting two or more spaces
//   > [!kind] Title        a callout; kind is quote, script, rule, open, or note
//   > plain quote lines
//   | a | b | tables with a |---|---| line under the header
//   ---                    a rule
//   **bold**  *italic*  `code`  [text](https://...)  [[Page]]  [[Page#Heading|label]]
//
// Why hand-rolled instead of a library: the pages use a deliberately small set of markdown, neither
// app has a markdown dependency, and the same files have to read correctly in Obsidian, which is
// where the [[link]] and `> [!quote]` forms come from.

export const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

// ---- inline -------------------------------------------------------------------------------------

export function parseInline(src) {
  const out = []
  let buf = ''
  const flush = () => {
    if (buf) out.push({ t: 'text', v: buf })
    buf = ''
  }
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    // A backslash keeps the next character literal (\* or \[).
    if (ch === '\\' && i + 1 < src.length) {
      buf += src[i + 1]
      i += 2
      continue
    }
    if (ch === '`') {
      const end = src.indexOf('`', i + 1)
      if (end > i) {
        flush()
        out.push({ t: 'code', v: src.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }
    if (src.startsWith('[[', i)) {
      const end = src.indexOf(']]', i + 2)
      if (end > i) {
        const inner = src.slice(i + 2, end)
        const bar = inner.indexOf('|')
        const target = (bar >= 0 ? inner.slice(0, bar) : inner).trim()
        const hash = target.indexOf('#')
        const page = (hash >= 0 ? target.slice(0, hash) : target).trim()
        const heading = hash >= 0 ? target.slice(hash + 1).trim() : ''
        const label = bar >= 0 ? inner.slice(bar + 1).trim() : heading || page.replace(/^\d+(\.\d+)*\s+/, '')
        flush()
        out.push({ t: 'wiki', page, heading, c: parseInline(label) })
        i = end + 2
        continue
      }
    }
    if (ch === '[') {
      const close = src.indexOf('](', i + 1)
      if (close > i && !src.slice(i + 1, close).includes('[')) {
        const end = src.indexOf(')', close + 2)
        if (end > close) {
          flush()
          out.push({ t: 'link', href: src.slice(close + 2, end).trim(), c: parseInline(src.slice(i + 1, close)) })
          i = end + 1
          continue
        }
      }
    }
    if (src.startsWith('**', i)) {
      const end = src.indexOf('**', i + 2)
      if (end > i + 2) {
        flush()
        out.push({ t: 'strong', c: parseInline(src.slice(i + 2, end)) })
        i = end + 2
        continue
      }
    }
    // Italic: *text* or _text_. The opening mark must touch a word and not sit inside one, so
    // "5 * 3", a_file_name, and a stray asterisk are left alone.
    if ((ch === '*' || ch === '_') && src[i + 1] && !/\s/.test(src[i + 1]) && !(ch === '_' && /\w/.test(src[i - 1] || ''))) {
      let end = src.indexOf(ch, i + 1)
      while (end > 0 && (/\s/.test(src[end - 1]) || (ch === '_' && /\w/.test(src[end + 1] || '')))) end = src.indexOf(ch, end + 1)
      if (end > i + 1) {
        flush()
        out.push({ t: 'em', c: parseInline(src.slice(i + 1, end)) })
        i = end + 1
        continue
      }
    }
    buf += ch
    i += 1
  }
  flush()
  return out
}

export function inlineText(nodes) {
  return nodes.map((n) => (n.t === 'text' || n.t === 'code' ? n.v : inlineText(n.c))).join('')
}

// ---- blocks -------------------------------------------------------------------------------------

const LIST_RE = /^(\s*)(\d+[.)]|[-*+])\s+(.*)$/
const isTableLine = (l) => /^\s*\|.*\|\s*$/.test(l)
const isTableRule = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l)
const cells = (l) =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => parseInline(c.trim().replace(/\\\|/g, '|')))

function parseList(lines, from, indent, ids) {
  const first = LIST_RE.exec(lines[from])
  const ordered = /\d/.test(first[2])
  const items = []
  let i = from
  while (i < lines.length) {
    const m = LIST_RE.exec(lines[i])
    if (!m || m[1].length !== indent || /\d/.test(m[2]) !== ordered) break
    let text = m[3]
    i += 1
    const childLines = []
    // Everything indented deeper than this item belongs to it: wrapped text, or a nested list.
    while (i < lines.length) {
      const l = lines[i]
      if (!l.trim()) {
        // A blank line stays inside the item only when the next non-blank line is still indented.
        let j = i + 1
        while (j < lines.length && !lines[j].trim()) j += 1
        if (j < lines.length && /^\s+/.test(lines[j]) && lines[j].search(/\S/) > indent) {
          childLines.push('')
          i += 1
          continue
        }
        break
      }
      const depth = l.search(/\S/)
      if (depth <= indent) break
      if (!childLines.length && !LIST_RE.test(l) && !l.trim().startsWith('>')) {
        text += ' ' + l.trim()
        i += 1
        continue
      }
      childLines.push(l)
      i += 1
    }
    const min = childLines.filter((l) => l.trim()).reduce((a, l) => Math.min(a, l.search(/\S/)), 99)
    const children = childLines.length ? parseBlocks(childLines.map((l) => l.slice(Math.min(min, l.length))), ids) : []
    items.push({ c: parseInline(text.trim()), children })
    // Blank lines between items of the same list do not end it.
    let j = i
    while (j < lines.length && !lines[j].trim()) j += 1
    const nextItem = j < lines.length ? LIST_RE.exec(lines[j]) : null
    if (j > i && nextItem && nextItem[1].length === indent && /\d/.test(nextItem[2]) === ordered) i = j
  }
  return { block: { t: 'list', ordered, start: ordered ? parseInt(first[2], 10) || 1 : 1, items }, next: i }
}

function parseBlocks(lines, ids) {
  const out = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i += 1
      continue
    }
    const h = /^(#{2,4})\s+(.+?)\s*#*$/.exec(line)
    if (h) {
      const c = parseInline(h[2])
      const text = inlineText(c)
      const base = slug(text) || 'section'
      const seen = ids.get(base) || 0
      ids.set(base, seen + 1)
      out.push({ t: 'heading', level: h[1].length, c, text, id: seen ? `${base}-${seen + 1}` : base })
      i += 1
      continue
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push({ t: 'hr' })
      i += 1
      continue
    }
    if (/^\s*>/.test(line)) {
      const inner = []
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        inner.push(lines[i].replace(/^\s*>\s?/, ''))
        i += 1
      }
      const call = /^\[!([a-zA-Z]+)\][+-]?\s*(.*)$/.exec(inner[0] || '')
      if (call) out.push({ t: 'callout', kind: call[1].toLowerCase(), title: parseInline(call[2].trim()), blocks: parseBlocks(inner.slice(1), ids) })
      else out.push({ t: 'quote', blocks: parseBlocks(inner, ids) })
      continue
    }
    if (isTableLine(line) && i + 1 < lines.length && isTableRule(lines[i + 1])) {
      const head = cells(line)
      const rows = []
      i += 2
      while (i < lines.length && isTableLine(lines[i])) {
        rows.push(cells(lines[i]))
        i += 1
      }
      out.push({ t: 'table', head, rows })
      continue
    }
    const li = LIST_RE.exec(line)
    if (li) {
      const { block, next } = parseList(lines, i, li[1].length, ids)
      out.push(block)
      i = next
      continue
    }
    const para = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{2,4})\s+/.test(lines[i]) &&
      !/^\s*>/.test(lines[i]) &&
      !LIST_RE.test(lines[i]) &&
      !(isTableLine(lines[i]) && i + 1 < lines.length && isTableRule(lines[i + 1]))
    ) {
      para.push(lines[i].trim())
      i += 1
    }
    if (para.length) out.push({ t: 'para', c: parseInline(para.join(' ')) })
    else i += 1
  }
  return out
}

export function parseMarkdown(md) {
  return parseBlocks(String(md || '').replace(/\r\n?/g, '\n').split('\n'), new Map())
}

// Plain text of a block, for search.
export function blockText(b) {
  switch (b.t) {
    case 'heading':
      return b.text
    case 'para':
      return inlineText(b.c)
    case 'list':
      return b.items.map((it) => [inlineText(it.c), ...it.children.map(blockText)].join(' ')).join(' ')
    case 'callout':
      return [inlineText(b.title), ...b.blocks.map(blockText)].join(' ')
    case 'quote':
      return b.blocks.map(blockText).join(' ')
    case 'table':
      return [...b.head.map(inlineText), ...b.rows.flat().map(inlineText)].join(' ')
    default:
      return ''
  }
}

// ---- pages --------------------------------------------------------------------------------------

export const HOME = ''
export const BIG = '00'

// A raw page ({ id, num, parentNum, title, summary, updated, body }) with its blocks, its plain text
// for search, and its "On this page" outline (the level-2 headings, without Sources).
export function preparePage(raw) {
  const blocks = parseMarkdown(raw.body)
  const outline = blocks
    .filter((b) => b.t === 'heading' && b.level === 2 && b.text.toLowerCase() !== 'sources')
    .map((b) => ({ id: b.id, text: b.text }))
  return { ...raw, blocks, outline, text: [raw.title, raw.summary, ...blocks.map(blockText)].join(' \n ') }
}

// Number order: 1, 1.1, 1.2, 2, 10, 10.1 (never 1, 10, 2).
export function byNumber(a, b) {
  const x = String(a.num).split('.').map(Number)
  const y = String(b.num).split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const d = (x[i] ?? -1) - (y[i] ?? -1)
    if (d) return d
  }
  return String(a.title).localeCompare(String(b.title))
}

// "04 The sales call" -> "The sales call". The number stays in the contents, where it helps; in a
// title or a link it is noise.
export const bare = (title) => String(title || '').replace(/^\d+(\.\d+)*\s+/, '')

// A link may name a page by its full file name ("04.1 The call step by step"), by its title without
// the number, or by either in a different case.
export function resolver(pages) {
  const map = new Map()
  for (const p of pages) {
    map.set(p.id.toLowerCase(), p)
    map.set(p.title.toLowerCase(), p)
    map.set(bare(p.id).toLowerCase(), p)
  }
  return (name) => map.get(String(name || '').trim().toLowerCase()) || null
}

// The "Sources" section closes every page; both apps draw it smaller, under a rule.
export function splitSources(blocks) {
  const at = blocks.findIndex((b) => b.t === 'heading' && b.level === 2 && b.text.toLowerCase() === 'sources')
  return at < 0 ? { main: blocks, sources: [] } : { main: blocks.slice(0, at), sources: blocks.slice(at + 1) }
}

// Every word must appear; title hits rank first. Up to 40 results, each with a short snippet.
export function searchPages(pages, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const hits = []
  for (const p of pages) {
    const hay = p.text.toLowerCase()
    if (!words.every((w) => hay.includes(w))) continue
    const inTitle = words.filter((w) => p.title.toLowerCase().includes(w)).length
    const flat = p.text.replace(/\s+/g, ' ')
    const at = flat.toLowerCase().indexOf(words[0])
    const start = Math.max(0, at - 70)
    const snippet = at < 0 ? p.summary : (start > 0 ? '…' : '') + flat.slice(start, start + 190).trim() + (start + 190 < flat.length ? '…' : '')
    hits.push({ page: p, snippet, score: inTitle * 10 + (hay.split(words[0]).length - 1) })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 40)
}

// The pages around one page: its trail up to the front page, the pages inside it, and the previous
// and next pages in reading order (00 Big projects is on the front page, so it is not in the order).
export function neighbours(pages, page) {
  const byNum = new Map(pages.map((p) => [p.num, p]))
  const trail = []
  for (let n = page.parentNum; n; n = n.includes('.') ? n.slice(0, n.lastIndexOf('.')) : '') {
    const up = byNum.get(n)
    if (up) trail.unshift(up)
  }
  const children = pages.filter((p) => p.parentNum === page.num)
  const order = pages.filter((p) => p.num !== BIG)
  const at = order.findIndex((p) => p.id === page.id)
  return { trail, children, prev: at > 0 ? order[at - 1] : null, next: at >= 0 && at < order.length - 1 ? order[at + 1] : null }
}

// ---- the phone's HTML ---------------------------------------------------------------------------
// The phone draws pages as HTML strings (the Mac uses React). Links between pages come out as
// <button class="pb-link" data-page="..." data-heading="...">, which the phone wires up itself.
// Class names are the phone's own (mobile/index.html, "Playbook").

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export function inlineHtml(nodes, find) {
  return nodes
    .map((n) => {
      switch (n.t) {
        case 'text':
          return esc(n.v)
        case 'strong':
          return `<strong>${inlineHtml(n.c, find)}</strong>`
        case 'em':
          return `<em>${inlineHtml(n.c, find)}</em>`
        case 'code':
          return `<code>${esc(n.v)}</code>`
        case 'link':
          return /^(https?:|mailto:|tel:)/i.test(n.href)
            ? `<a class="pb-a" href="${esc(n.href)}" target="_blank" rel="noreferrer">${inlineHtml(n.c, find)}</a>`
            : inlineHtml(n.c, find)
        case 'wiki': {
          if (!n.page && n.heading) return `<button type="button" class="pb-link" data-page="" data-heading="${esc(n.heading)}">${inlineHtml(n.c, find)}</button>`
          const target = n.page ? find(n.page) : null
          if (!target) return inlineHtml(n.c, find)
          return `<button type="button" class="pb-link" data-page="${esc(target.id)}" data-heading="${esc(n.heading)}">${inlineHtml(n.c, find)}</button>`
        }
        default:
          return ''
      }
    })
    .join('')
}

const KINDS = ['quote', 'script', 'rule', 'open', 'note']

export function blocksHtml(blocks, find) {
  return blocks
    .map((b) => {
      switch (b.t) {
        case 'heading':
          return `<h${b.level} id="pb-${esc(b.id)}" class="pb-h${b.level}">${inlineHtml(b.c, find)}</h${b.level}>`
        case 'para':
          return `<p>${inlineHtml(b.c, find)}</p>`
        case 'list': {
          const items = b.items
            .map((it) => `<li>${inlineHtml(it.c, find)}${it.children.length ? `<div class="pb-sub">${blocksHtml(it.children, find)}</div>` : ''}</li>`)
            .join('')
          return b.ordered ? `<ol start="${b.start}">${items}</ol>` : `<ul>${items}</ul>`
        }
        case 'callout': {
          const kind = KINDS.includes(b.kind) ? b.kind : 'note'
          const title = b.title.length ? inlineHtml(b.title, find) : ''
          if (kind === 'quote') {
            return `<figure class="pb-call pb-quote"><blockquote>${blocksHtml(b.blocks, find)}</blockquote>${title ? `<figcaption>${title}</figcaption>` : ''}</figure>`
          }
          return `<aside class="pb-call pb-${kind}">${title ? `<p class="pb-call-t">${title}</p>` : ''}${blocksHtml(b.blocks, find)}</aside>`
        }
        case 'quote':
          return `<blockquote class="pb-bq">${blocksHtml(b.blocks, find)}</blockquote>`
        case 'table':
          return `<div class="pb-table"><table><thead><tr>${b.head.map((c) => `<th>${inlineHtml(c, find)}</th>`).join('')}</tr></thead><tbody>${b.rows
            .map((r) => `<tr>${b.head.map((_, k) => `<td>${r[k] ? inlineHtml(r[k], find) : ''}</td>`).join('')}</tr>`)
            .join('')}</tbody></table></div>`
        case 'hr':
          return '<hr>'
        default:
          return ''
      }
    })
    .join('')
}

// One whole page for the phone: trail, title, summary, "On this page", the text, the pages inside
// it, the Sources, and previous / next.
export function pageHtml(pages, page) {
  const find = resolver(pages)
  const { trail, children, prev, next } = neighbours(pages, page)
  const { main, sources } = splitSources(page.blocks)
  const crumb = (p) => `<button type="button" class="pb-link" data-page="${esc(p.id)}" data-heading="">${esc(bare(p.title))}</button>`
  const parts = []
  parts.push(`<nav class="pb-trail"><button type="button" class="pb-link" data-page="" data-heading="">Playbook</button>${trail.map((p) => ` <span>/</span> ${crumb(p)}`).join('')}</nav>`)
  parts.push(`<h1 class="pb-title">${esc(bare(page.title))}</h1>`)
  if (page.summary) parts.push(`<p class="pb-summary">${esc(page.summary)}</p>`)
  if (page.outline.length >= 3) {
    parts.push(`<div class="pb-toc"><p class="pb-toc-t">On this page</p><ol>${page.outline
      .map((o) => `<li><button type="button" class="pb-link" data-page="" data-heading="${esc(o.text)}">${esc(o.text)}</button></li>`)
      .join('')}</ol></div>`)
  }
  parts.push(`<div class="pb-body">${blocksHtml(main, find)}</div>`)
  if (children.length) {
    parts.push(`<div class="pb-kids"><h2 class="pb-h2">Pages in this chapter</h2>${children
      .map((c) => `<button type="button" class="pb-row" data-page="${esc(c.id)}" data-heading=""><span class="pb-row-t">${esc(c.num)} ${esc(bare(c.title))}</span>${c.summary ? `<span class="pb-row-s">${esc(c.summary)}</span>` : ''}</button>`)
      .join('')}</div>`)
  }
  if (sources.length) parts.push(`<div class="pb-sources"><p class="pb-toc-t">Sources</p>${blocksHtml(sources, find)}</div>`)
  if (prev || next) {
    parts.push(`<div class="pb-pn">${prev ? `<button type="button" class="pb-row" data-page="${esc(prev.id)}" data-heading=""><span class="pb-row-s">Previous</span><span class="pb-row-t">${esc(bare(prev.title))}</span></button>` : '<span></span>'}${
      next ? `<button type="button" class="pb-row pb-next" data-page="${esc(next.id)}" data-heading=""><span class="pb-row-s">Next</span><span class="pb-row-t">${esc(bare(next.title))}</span></button>` : ''
    }</div>`)
  }
  return parts.join('')
}

// The front page for the phone: Big projects in full, then the contents by chapter.
export function frontHtml(pages) {
  const find = resolver(pages)
  const big = pages.find((p) => p.num === BIG)
  const chapters = pages.filter((p) => !p.parentNum && p.num !== BIG)
  const parts = []
  if (big) {
    const { main } = splitSources(big.blocks)
    parts.push(`<section class="pb-card"><h2 class="pb-h2">${esc(bare(big.title))}</h2>${big.summary ? `<p class="pb-summary">${esc(big.summary)}</p>` : ''}<div class="pb-body">${blocksHtml(main, find)}</div></section>`)
  }
  parts.push(`<section class="pb-card"><h2 class="pb-h2">Contents</h2>${chapters
    .map((c) => {
      const kids = pages.filter((p) => p.parentNum === c.num)
      return `<div class="pb-chap"><button type="button" class="pb-row" data-page="${esc(c.id)}" data-heading=""><span class="pb-row-t">${esc(c.num)} ${esc(bare(c.title))}</span>${c.summary ? `<span class="pb-row-s">${esc(c.summary)}</span>` : ''}</button>${
        kids.length ? `<div class="pb-chap-kids">${kids.map((k) => `<button type="button" class="pb-link" data-page="${esc(k.id)}" data-heading="">${esc(k.num)} ${esc(bare(k.title))}</button>`).join('')}</div>` : ''
      }</div>`
    })
    .join('')}</section>`)
  return parts.join('')
}

// Search results for the phone, with the searched words in bold.
export function resultsHtml(pages, query) {
  const hits = searchPages(pages, query)
  const q = String(query).trim()
  if (!hits.length) return `<p class="pb-count">Nothing in the Playbook mentions “${esc(q)}”</p>`
  const count = `<p class="pb-count">${hits.length} page${hits.length === 1 ? '' : 's'} mention “${esc(q)}”</p>`
  const words = String(query).split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const re = new RegExp(`(${words.join('|')})`, 'gi')
  const mark = (t) => String(t).split(re).map((part, i) => (i % 2 ? `<strong>${esc(part)}</strong>` : esc(part))).join('')
  return count + hits
    .map((h) => `<button type="button" class="pb-row" data-page="${esc(h.page.id)}" data-heading=""><span class="pb-row-t">${esc(bare(h.page.title))}</span><span class="pb-row-s">${mark(h.snippet)}</span></button>`)
    .join('')
}
