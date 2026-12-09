// Types for playbook-core.js, for the Mac's TypeScript (src/components/PlaybookPage.tsx). The phone
// loads the .js directly.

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

export type RawPage = { id: string; num: string; parentNum: string; title: string; summary: string; updated: string; body: string }
export type PbPage = RawPage & { blocks: Block[]; text: string; outline: { id: string; text: string }[] }

export function slug(s: string): string
export function parseInline(src: string): Inline[]
export function inlineText(nodes: Inline[]): string
export function parseMarkdown(md: string): Block[]
export function blockText(b: Block): string

export const HOME: ''
export const BIG: '00'
export function preparePage(raw: RawPage): PbPage
export function byNumber(a: { num: string; title: string }, b: { num: string; title: string }): number
export function bare(title: string): string
export function resolver(pages: PbPage[]): (name: string) => PbPage | null
export function splitSources(blocks: Block[]): { main: Block[]; sources: Block[] }
export function searchPages(pages: PbPage[], query: string): { page: PbPage; snippet: string; score: number }[]
export function neighbours(pages: PbPage[], page: PbPage): { trail: PbPage[]; children: PbPage[]; prev: PbPage | null; next: PbPage | null }

export function inlineHtml(nodes: Inline[], find: (name: string) => PbPage | null): string
export function blocksHtml(blocks: Block[], find: (name: string) => PbPage | null): string
export function pageHtml(pages: PbPage[], page: PbPage): string
export function frontHtml(pages: PbPage[]): string
export function resultsHtml(pages: PbPage[], query: string): string
