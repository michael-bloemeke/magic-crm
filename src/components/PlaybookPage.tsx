import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { blockText, parseMarkdown, slug, type Block, type Inline } from '../playbook/parse'

// THE PLAYBOOK (rebuilt from scratch 2026-12-08).
//
// Michael: "describe my business and how it runs, the protocol for certain things... something that
// I could give to a potential new employee or an assistant... and also something that I can
// reference... what was the thing that Jonah said that I should do in this situation?" And on the
// shape: "pages inside of pages", the way Notion works, with his big business to-do list at the very
// top, and NOT dialogs ("I think sometimes I default to asking you to make dialogues when that's not
// the best").
//
// So this is a reader, nothing more:
//   1. The front page: the Big projects list in full (page 00), then the contents, one row per
//      chapter with its pages listed underneath.
//   2. Any page: a trail back up, the title, its one-line summary, "On this page" jump links, the
//      text, the pages inside it, and the next and previous pages.
//   3. A contents tree on the left (wide windows) with a search box that looks through every page.
//
// ⚠️ THE TEXT LIVES IN `Business/Playbook pages/*.md`, NOT IN THIS FILE. The server reads that folder
// on every request (crm-playbook.mjs, GET /api/playbook), and src/playbook/parse.ts turns each file
// into blocks. Editing a page means editing its markdown file; nothing here changes.
//
// ⚠️ It is reference, not a workflow (the 2026-10-13 rule for this page stands): no buttons that
// change anything, no state saved anywhere except which page was open last.
//
// ⚠️ Layout rules this page has to keep (crm-page-layout-traps): it owns its own scroller (the root
// below), and everything sits on a `bg-surface` card so it stays dark-on-light after the navy band
// scrolls away. No faded text and no all-caps labels anywhere (Michael's hard rules): secondary text
// is marked by size, italic, or weight.
//
// ⚠️ Every piece of rendering below is a plain FUNCTION that returns elements, called as
// `{renderBlocks(...)}`, never a component declared inside PlaybookPage (react-inner-component-trap).

type RawPage = { id: string; num: string; parentNum: string; title: string; summary: string; updated: string; body: string }
type PbPage = RawPage & { blocks: Block[]; text: string; outline: { id: string; text: string }[] }

const LAST_KEY = 'crm:playbook-page'
const HOME = ''
const BIG = '00'

const anchorId = (id: string) => `pb-${id}`

function prepare(raw: RawPage): PbPage {
  const blocks = parseMarkdown(raw.body)
  const outline = blocks
    .filter((b): b is Extract<Block, { t: 'heading' }> => b.t === 'heading' && b.level === 2 && b.text.toLowerCase() !== 'sources')
    .map((b) => ({ id: b.id, text: b.text }))
  return { ...raw, blocks, outline, text: [raw.title, raw.summary, ...blocks.map(blockText)].join(' \n ') }
}

// "04 The sales call" -> "The sales call". The number stays in the contents, where it helps; in a
// title or a link it is noise.
const bare = (title: string) => title.replace(/^\d+(\.\d+)*\s+/, '')

// A link may name a page by its full file name ("04.1 The call step by step"), by its title without
// the number, or by either in a different case.
function resolver(pages: PbPage[]) {
  const map = new Map<string, PbPage>()
  for (const p of pages) {
    map.set(p.id.toLowerCase(), p)
    map.set(p.title.toLowerCase(), p)
    map.set(bare(p.id).toLowerCase(), p)
  }
  return (name: string) => map.get(name.trim().toLowerCase()) || null
}

// ---- rendering: inline ----------------------------------------------------------------------------

type Ctx = { go: (pageId: string, heading?: string) => void; find: (name: string) => PbPage | null }

const linkCls =
  'font-medium text-brass-bright underline decoration-brass-dim decoration-[1.5px] underline-offset-[3px] hover:decoration-brass'

function renderInline(nodes: Inline[], ctx: Ctx): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text':
        return <Fragment key={i}>{n.v}</Fragment>
      case 'strong':
        return (
          <strong key={i} className="font-semibold">
            {renderInline(n.c, ctx)}
          </strong>
        )
      case 'em':
        return <em key={i}>{renderInline(n.c, ctx)}</em>
      case 'code':
        return (
          <code key={i} className="rounded bg-surface-3 px-1 py-px text-[0.92em]">
            {n.v}
          </code>
        )
      case 'link':
        return (
          <a key={i} href={n.href} target="_blank" rel="noreferrer" className={linkCls}>
            {renderInline(n.c, ctx)}
          </a>
        )
      case 'wiki': {
        const target = n.page ? ctx.find(n.page) : null
        // A link to a section of the SAME page has no page name ("[[#Sources]]").
        if (!n.page && n.heading) {
          return (
            <button key={i} type="button" className={linkCls} onClick={() => ctx.go('', n.heading)}>
              {renderInline(n.c, ctx)}
            </button>
          )
        }
        if (!target) return <Fragment key={i}>{renderInline(n.c, ctx)}</Fragment>
        return (
          <button key={i} type="button" className={linkCls} onClick={() => ctx.go(target.id, n.heading)}>
            {renderInline(n.c, ctx)}
          </button>
        )
      }
    }
  })
}

// ---- rendering: blocks ----------------------------------------------------------------------------

// Each kind of callout is told apart by its ground and its edge, never by fading anything.
const CALLOUT: Record<string, string> = {
  quote: 'border-l-[3px] border-brass bg-surface-2',
  script: 'border border-[#c7d7f7] bg-[#eef3fd]',
  rule: 'border-l-[3px] border-parchment bg-surface-2',
  open: 'border-l-[3px] border-[#c27a0e] bg-[#fdf6e9]',
  note: 'border border-line bg-surface-2',
}

function renderBlocks(blocks: Block[], ctx: Ctx, small = false): ReactNode[] {
  const body = small ? 'text-[13.5px] leading-[1.6]' : 'text-[15.5px] leading-[1.7]'
  return blocks.map((b, i) => {
    switch (b.t) {
      case 'heading':
        if (b.level === 2)
          return (
            <h2 key={i} id={anchorId(b.id)} className="mt-11 mb-3 scroll-mt-6 font-display text-[25px] leading-[1.2] text-parchment first:mt-0">
              {renderInline(b.c, ctx)}
            </h2>
          )
        if (b.level === 3)
          return (
            <h3 key={i} id={anchorId(b.id)} className="mt-8 mb-2 scroll-mt-6 text-[17px] font-semibold leading-snug text-parchment">
              {renderInline(b.c, ctx)}
            </h3>
          )
        return (
          <h4 key={i} id={anchorId(b.id)} className="mt-6 mb-1.5 scroll-mt-6 text-[15.5px] font-semibold text-parchment">
            {renderInline(b.c, ctx)}
          </h4>
        )
      case 'para':
        return (
          <p key={i} className={`my-3 max-w-[70ch] ${body} text-parchment`}>
            {renderInline(b.c, ctx)}
          </p>
        )
      case 'list': {
        const items = b.items.map((it, j) => (
          <li key={j} className="pl-1.5 marker:font-semibold marker:text-parchment">
            {renderInline(it.c, ctx)}
            {it.children.length > 0 && <div className="mt-1">{renderBlocks(it.children, ctx, small)}</div>}
          </li>
        ))
        return b.ordered ? (
          <ol key={i} start={b.start} className={`my-3 max-w-[70ch] list-decimal space-y-1.5 pl-7 ${body} text-parchment`}>
            {items}
          </ol>
        ) : (
          <ul key={i} className={`my-3 max-w-[70ch] list-disc space-y-1.5 pl-7 ${body} text-parchment`}>
            {items}
          </ul>
        )
      }
      case 'callout': {
        const kind = CALLOUT[b.kind] ? b.kind : 'note'
        const title = b.title.length ? renderInline(b.title, ctx) : null
        if (kind === 'quote') {
          // The words first, in the serif; who said it and when underneath.
          return (
            <figure key={i} className={`my-5 max-w-[70ch] rounded-r-xl px-5 py-4 ${CALLOUT.quote}`}>
              <blockquote className="font-display text-[17.5px] italic leading-[1.55] text-parchment [&_p]:my-1.5">
                {renderBlocks(b.blocks, ctx)}
              </blockquote>
              {title && <figcaption className="mt-2 text-[13.5px] font-semibold text-parchment">{title}</figcaption>}
            </figure>
          )
        }
        return (
          <aside key={i} className={`my-5 max-w-[70ch] rounded-xl px-5 py-4 ${CALLOUT[kind]}`}>
            {title && <p className="text-[14.5px] font-semibold leading-snug text-parchment">{title}</p>}
            <div className="[&>*:first-child]:mt-1.5 [&>*:last-child]:mb-0 [&_p]:my-2">{renderBlocks(b.blocks, ctx, small)}</div>
          </aside>
        )
      }
      case 'quote':
        return (
          <blockquote key={i} className="my-4 max-w-[70ch] border-l-[3px] border-line-strong pl-4 italic text-parchment">
            {renderBlocks(b.blocks, ctx, small)}
          </blockquote>
        )
      case 'table':
        return (
          <div key={i} className="my-5 overflow-x-auto rounded-xl border border-line">
            <table className={`w-full border-collapse text-left ${small ? 'text-[13px]' : 'text-[14px]'} leading-[1.5] text-parchment`}>
              <thead className="bg-surface-2">
                <tr>
                  {b.head.map((c, j) => (
                    <th key={j} className="border-b border-line-strong px-3.5 py-2.5 align-bottom font-semibold">
                      {renderInline(c, ctx)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j} className="border-b border-line last:border-b-0">
                    {b.head.map((_, k) => (
                      <td key={k} className="px-3.5 py-2.5 align-top">
                        {r[k] ? renderInline(r[k], ctx) : null}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      case 'hr':
        return <hr key={i} className="my-8 border-line" />
    }
  })
}

// The "Sources" section closes every page. It is drawn smaller, under a rule, so it reads as the
// footnotes it is. Smaller, not lighter.
function splitSources(blocks: Block[]) {
  const at = blocks.findIndex((b) => b.t === 'heading' && b.level === 2 && b.text.toLowerCase() === 'sources')
  return at < 0 ? { main: blocks, sources: [] as Block[] } : { main: blocks.slice(0, at), sources: blocks.slice(at + 1) }
}

// ---- search ---------------------------------------------------------------------------------------

function searchPages(pages: PbPage[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const hits: { page: PbPage; snippet: string; score: number }[] = []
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

// Draws the snippet with the searched words in bold (weight, the one emphasis allowed).
function highlight(text: string, query: string): ReactNode[] {
  const words = query.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!words.length) return [text]
  const re = new RegExp(`(${words.join('|')})`, 'gi')
  return text.split(re).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold">{part}</strong> : <Fragment key={i}>{part}</Fragment>))
}

// ---- the page -------------------------------------------------------------------------------------

export function PlaybookPage() {
  const [pages, setPages] = useState<PbPage[] | null>(null)
  const [err, setErr] = useState('')
  const [folder, setFolder] = useState('')
  // Which page is open, and the section to land on when it opens (from a link to "Page#Heading").
  // Both live in one value so a navigation is one change and the scroll effect needs no state of its own.
  const [nav, setNav] = useState<{ id: string; jump: string }>(() => ({ id: localStorage.getItem(LAST_KEY) || HOME, jump: '' }))
  const current = nav.id
  const [query, setQuery] = useState('')
  const scroller = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    fetch('/api/playbook')
      .then((r) => r.json())
      .then((data) => {
        if (data?.error) throw new Error(data.error)
        setFolder(String(data?.folder || ''))
        setPages((Array.isArray(data?.pages) ? data.pages : []).map(prepare))
        setErr('')
      })
      .catch((e) => setErr(e?.message || 'Could not load the Playbook.'))
  }, [])

  // Pages are files on disk, so an edit made elsewhere shows when the window comes back to the front.
  useEffect(() => {
    load()
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [load])

  const find = useMemo(() => resolver(pages || []), [pages])
  const byId = useMemo(() => new Map((pages || []).map((p) => [p.id, p])), [pages])
  const byNum = useMemo(() => new Map((pages || []).map((p) => [p.num, p])), [pages])
  const childrenOf = useCallback((num: string) => (pages || []).filter((p) => p.parentNum === num), [pages])
  const chapters = useMemo(() => (pages || []).filter((p) => !p.parentNum && p.num !== BIG), [pages])
  // Reading order for next and previous: every page in number order, the Big projects list excepted.
  const order = useMemo(() => (pages || []).filter((p) => p.num !== BIG), [pages])

  // A page renamed or removed since it was last open simply shows the front page.
  const page = current ? byId.get(current) || null : null

  useEffect(() => {
    if (current) localStorage.setItem(LAST_KEY, current)
    else localStorage.removeItem(LAST_KEY)
  }, [current])

  // After a page change, land at the top, or on the section a link pointed at.
  useEffect(() => {
    const target = nav.jump ? document.getElementById(anchorId(nav.jump)) : null
    if (target) target.scrollIntoView({ block: 'start' })
    else if (scroller.current) scroller.current.scrollTop = 0
  }, [nav])

  const go = useCallback(
    (pageId: string, heading?: string) => {
      setQuery('')
      const slugged = heading ? slug(heading) : ''
      if ((!pageId && slugged) || (pageId && pageId === current)) {
        // Same page: just scroll.
        if (slugged) document.getElementById(anchorId(slugged))?.scrollIntoView({ block: 'start' })
        return
      }
      setNav({ id: pageId, jump: slugged })
    },
    [current],
  )
  const ctx: Ctx = { go, find }

  // ---- pieces, as plain functions ----

  const crumbs = (p: PbPage) => {
    const trail: PbPage[] = []
    let up = p.parentNum ? byNum.get(p.parentNum) : undefined
    while (up) {
      trail.unshift(up)
      up = up.parentNum ? byNum.get(up.parentNum) : undefined
    }
    return (
      <nav className="mb-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-parchment">
        <button type="button" className="hover:underline" onClick={() => go(HOME)}>
          Playbook
        </button>
        {trail.map((t) => (
          <Fragment key={t.id}>
            <span aria-hidden="true">/</span>
            <button type="button" className="hover:underline" onClick={() => go(t.id)}>
              {bare(t.title)}
            </button>
          </Fragment>
        ))}
      </nav>
    )
  }

  const searchBox = (extra = '') => (
    <label className={`block ${extra}`}>
      <span className="sr-only">Search the Playbook</span>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search the Playbook"
        className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[14px] text-parchment placeholder:text-muted focus:border-brass focus:outline-none"
      />
    </label>
  )

  const treeRow = (p: PbPage, depth: number) => {
    const active = p.id === current
    return (
      <button
        key={p.id}
        type="button"
        onClick={() => go(p.id)}
        className={[
          'flex w-full items-baseline gap-2 rounded-md py-1 pr-2 text-left leading-snug transition-colors',
          depth ? 'pl-7 text-[13.5px]' : 'pl-2 text-[14px] font-medium',
          active ? 'bg-surface-3 font-semibold text-parchment' : 'text-parchment hover:bg-surface-2',
        ].join(' ')}
      >
        {!depth && <span className="w-5 shrink-0 tabular-nums">{p.num === BIG ? '' : Number(p.num)}</span>}
        <span>{bare(p.title)}</span>
      </button>
    )
  }

  const tree = () => {
    const open = page ? (page.parentNum ? page.parentNum : page.num) : ''
    const big = byNum.get(BIG)
    return (
      <div className="space-y-0.5">
        <button
          type="button"
          onClick={() => go(HOME)}
          className={`w-full rounded-md px-2 py-1 text-left text-[14px] font-semibold text-parchment ${!current ? 'bg-surface-3' : 'hover:bg-surface-2'}`}
        >
          Front page
        </button>
        {big && treeRow(big, 0)}
        <div className="my-2 border-t border-line" />
        {chapters.map((c) => (
          <Fragment key={c.id}>
            {treeRow(c, 0)}
            {c.num === open && childrenOf(c.num).map((k) => treeRow(k, 1))}
          </Fragment>
        ))}
      </div>
    )
  }

  const results = () => {
    const hits = searchPages(pages || [], query)
    return (
      <article className="rounded-2xl border border-line bg-surface px-10 py-8">
        <h2 className="font-display text-[24px] text-parchment">
          {hits.length ? `${hits.length} page${hits.length === 1 ? '' : 's'} mention “${query.trim()}”` : `Nothing in the Playbook mentions “${query.trim()}”`}
        </h2>
        {!hits.length && <p className="mt-2 text-[15px] text-parchment">Try fewer words, or a different word for the same thing.</p>}
        <ol className="mt-5 divide-y divide-line">
          {hits.map((h) => (
            <li key={h.page.id}>
              <button type="button" onClick={() => go(h.page.id)} className="block w-full py-3.5 text-left hover:bg-surface-2">
                <span className="block text-[15.5px] font-semibold text-parchment">{bare(h.page.title)}</span>
                <span className="mt-1 block max-w-[75ch] text-[14px] leading-[1.55] text-parchment">{highlight(h.snippet, query)}</span>
              </button>
            </li>
          ))}
        </ol>
      </article>
    )
  }

  const pageList = (list: PbPage[]) => (
    <ol className="divide-y divide-line">
      {list.map((k) => (
        <li key={k.id}>
          <button type="button" onClick={() => go(k.id)} className="group block w-full py-3 text-left">
            <span className="block text-[15.5px] font-semibold text-brass-bright group-hover:underline">{bare(k.title)}</span>
            {k.summary && <span className="mt-0.5 block max-w-[72ch] text-[14px] italic leading-[1.5] text-parchment">{k.summary}</span>}
          </button>
        </li>
      ))}
    </ol>
  )

  const front = () => {
    const big = byNum.get(BIG)
    const bigParts = big ? splitSources(big.blocks) : null
    return (
      <div className="space-y-7">
        {big && bigParts && (
          <article className="rounded-2xl border border-line bg-surface px-10 py-8">
            <h2 className="font-display text-[30px] leading-tight text-parchment">{bare(big.title)}</h2>
            {big.summary && <p className="mt-1.5 max-w-[70ch] text-[15.5px] italic text-parchment">{big.summary}</p>}
            <div className="mt-5">{renderBlocks(bigParts.main, ctx)}</div>
          </article>
        )}
        <article className="rounded-2xl border border-line bg-surface px-10 py-8">
          <h2 className="font-display text-[30px] leading-tight text-parchment">Contents</h2>
          <p className="mt-1.5 max-w-[70ch] text-[15.5px] italic text-parchment">
            How the business runs, start to finish. Open any chapter for its pages.
          </p>
          <ol className="mt-6 divide-y divide-line">
            {chapters.map((c) => {
              const kids = childrenOf(c.num)
              return (
                <li key={c.id} className="grid grid-cols-[2.25rem_1fr] gap-x-3 py-4">
                  <span className="pt-0.5 font-display text-[20px] leading-none tabular-nums text-parchment">{Number(c.num)}</span>
                  <div>
                    <button type="button" onClick={() => go(c.id)} className="text-left font-display text-[20px] leading-tight text-parchment hover:underline">
                      {bare(c.title)}
                    </button>
                    {c.summary && <p className="mt-1 max-w-[70ch] text-[14.5px] italic leading-[1.5] text-parchment">{c.summary}</p>}
                    {kids.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                        {kids.map((k) => (
                          <li key={k.id}>
                            <button type="button" onClick={() => go(k.id)} className={`${linkCls} text-[14px]`}>
                              {bare(k.title)}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        </article>
      </div>
    )
  }

  const reader = (p: PbPage) => {
    const { main, sources } = splitSources(p.blocks)
    const kids = childrenOf(p.num)
    const at = order.findIndex((x) => x.id === p.id)
    const prev = at > 0 ? order[at - 1] : null
    const next = at >= 0 && at < order.length - 1 ? order[at + 1] : null
    return (
      <article className="rounded-2xl border border-line bg-surface px-10 py-8">
        {crumbs(p)}
        <h1 className="font-display text-[34px] leading-[1.12] text-parchment">{bare(p.title)}</h1>
        {p.summary && <p className="mt-2 max-w-[70ch] text-[16px] italic leading-[1.5] text-parchment">{p.summary}</p>}

        {p.outline.length >= 3 && (
          <nav className="mt-6 rounded-xl border border-line bg-surface-2 px-5 py-4">
            <p className="text-[14px] font-semibold text-parchment">On this page</p>
            <ol className="mt-2 grid gap-x-8 gap-y-1 sm:grid-cols-2">
              {p.outline.map((h) => (
                <li key={h.id}>
                  <button type="button" className={`${linkCls} text-left text-[14px]`} onClick={() => go('', h.id)}>
                    {h.text}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        )}

        <div className="mt-7">{renderBlocks(main, ctx)}</div>

        {kids.length > 0 && (
          <section className="mt-10 rounded-xl border border-line bg-surface-2 px-5 py-3">
            <h2 className="pt-2 font-display text-[21px] text-parchment">Pages in this chapter</h2>
            {pageList(kids)}
          </section>
        )}

        {sources.length > 0 && (
          <footer className="mt-10 border-t border-line pt-5">
            <h2 className="text-[14px] font-semibold text-parchment">Sources</h2>
            <div className="mt-1">{renderBlocks(sources, ctx, true)}</div>
          </footer>
        )}

        {(prev || next) && (
          <nav className="mt-8 grid grid-cols-2 gap-4 border-t border-line pt-5 text-[14px] text-parchment">
            <div>
              {prev && (
                <button type="button" onClick={() => go(prev.id)} className="text-left">
                  <span className="block italic">Previous</span>
                  <span className={linkCls}>{bare(prev.title)}</span>
                </button>
              )}
            </div>
            <div className="text-right">
              {next && (
                <button type="button" onClick={() => go(next.id)} className="text-right">
                  <span className="block italic">Next</span>
                  <span className={linkCls}>{bare(next.title)}</span>
                </button>
              )}
            </div>
          </nav>
        )}
      </article>
    )
  }

  // ---- states ----

  let mainView: ReactNode
  if (err && !pages) {
    mainView = (
      <article className="rounded-2xl border border-line bg-surface px-10 py-8">
        <h2 className="font-display text-[24px] text-parchment">The Playbook did not load</h2>
        <p className="mt-2 text-[15px] text-parchment">{err}</p>
      </article>
    )
  } else if (!pages) {
    mainView = <p className="px-2 text-[14px] text-parchment">Loading the Playbook…</p>
  } else if (!pages.length) {
    mainView = (
      <article className="rounded-2xl border border-line bg-surface px-10 py-8">
        <h2 className="font-display text-[24px] text-parchment">The Playbook has no pages yet</h2>
        <p className="mt-2 max-w-[70ch] text-[15px] leading-[1.6] text-parchment">
          Its pages are the markdown files in <code className="rounded bg-surface-3 px-1">{folder || 'Business/Playbook pages'}</code>.
        </p>
      </article>
    )
  } else if (query.trim()) {
    mainView = results()
  } else if (page) {
    mainView = reader(page)
  } else {
    mainView = front()
  }

  return (
    <div ref={scroller} className="board-scroll h-full overflow-y-auto px-8 pb-12">
      <div className="mx-auto flex max-w-[1240px] items-start gap-7">
        <aside className="sticky top-0 hidden max-h-[calc(100vh-9rem)] w-[268px] shrink-0 overflow-y-auto rounded-2xl border border-line bg-surface p-3.5 xl:block">
          {searchBox('mb-3')}
          {pages && pages.length > 0 && tree()}
        </aside>
        <main className="min-w-0 flex-1">
          {searchBox('mb-4 xl:hidden')}
          {mainView}
        </main>
      </div>
    </div>
  )
}
