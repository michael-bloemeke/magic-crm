// PLAYBOOK MARKDOWN: turns one Playbook page (a plain .md file in `Business/Playbook pages/`) into a
// small tree the page component can draw.
//
// Why hand-rolled instead of a library: the pages use a deliberately small set of markdown (headings,
// paragraphs, numbered lists, tables, Obsidian-style callouts, and [[wiki links]] between pages), the
// app has no markdown dependency, and the same files have to read correctly in Obsidian, which is
// where the [[link]] and `> [!quote]` forms come from. Pure functions, no React, so the phone can use
// the same file later.
//
// Supported, and nothing else:
//   ## Heading / ### Heading / #### Heading
//   paragraphs (a blank line ends one)
//   1. numbered lists and - bullet lists, nested by indenting two or more spaces
//   > [!kind] Title        a callout; kind is quote, script, rule, open, or note
//   > plain quote lines
//   | a | b | tables with a |---|---| line under the header
//   ---                    a rule
//   **bold**  *italic*  `code`  [text](https://...)  [[Page]]  [[Page#Heading|label]]

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'wiki'; page: string; heading: string; c: Inline[] }

export type ListItem = { c: Inline[]; children: Block[] }

export type Block =
  | { t: 'heading'; level: 2 | 3 | 4; c: Inline[]; text: string; id: string }
  | { t: 'para'; c: Inline[] }
  | { t: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { t: 'callout'; kind: string; title: Inline[]; blocks: Block[] }
  | { t: 'quote'; blocks: Block[] }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { t: 'hr' }

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

// ---- inline -------------------------------------------------------------------------------------

export function parseInline(src: string): Inline[] {
  const out: Inline[] = []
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

export function inlineText(nodes: Inline[]): string {
  return nodes
    .map((n) => (n.t === 'text' || n.t === 'code' ? n.v : inlineText(n.c)))
    .join('')
}

// ---- blocks -------------------------------------------------------------------------------------

const LIST_RE = /^(\s*)(\d+[.)]|[-*+])\s+(.*)$/
const isTableLine = (l: string) => /^\s*\|.*\|\s*$/.test(l)
const isTableRule = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l)
const cells = (l: string) =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => parseInline(c.trim().replace(/\\\|/g, '|')))

function parseList(lines: string[], from: number, indent: number, ids: Map<string, number>): { block: Block; next: number } {
  const first = LIST_RE.exec(lines[from])!
  const ordered = /\d/.test(first[2])
  const items: ListItem[] = []
  let i = from
  while (i < lines.length) {
    const m = LIST_RE.exec(lines[i])
    if (!m || m[1].length !== indent || /\d/.test(m[2]) !== ordered) break
    let text = m[3]
    i += 1
    const childLines: string[] = []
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

function parseBlocks(lines: string[], ids: Map<string, number>): Block[] {
  const out: Block[] = []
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
      out.push({ t: 'heading', level: h[1].length as 2 | 3 | 4, c, text, id: seen ? `${base}-${seen + 1}` : base })
      i += 1
      continue
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push({ t: 'hr' })
      i += 1
      continue
    }
    if (/^\s*>/.test(line)) {
      const inner: string[] = []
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
      const rows: Inline[][][] = []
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
    const para: string[] = []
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

export function parseMarkdown(md: string): Block[] {
  return parseBlocks(String(md || '').replace(/\r\n?/g, '\n').split('\n'), new Map())
}

// Plain text of a block, for search and for the one-line summaries on the Playbook's front page.
export function blockText(b: Block): string {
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
