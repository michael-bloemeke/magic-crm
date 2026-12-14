// Types for timeline-core.js, for the Mac's TypeScript (src/timeline.ts re-exports it). The phone
// loads the .js directly.

export type TimelineKind = 'me' | 'perform' | 'event'

export type TimelineEntry = {
  id: string
  time: string // "4:15 PM"; free text is kept, but only a readable time is placed on the line
  end?: string // only for a stretch
  label: string
  kind: TimelineKind
}

export type PlacedEntry = TimelineEntry & { start: number | null; stop: number | null }

export type LaidBlock = {
  entry: PlacedEntry
  lane: number
  x0: number
  x1: number
  range: string // "5:30 to 7:00 PM"
  lines: string[] // the range as drawn: one line, or two ("8:35 to", "9:05 PM") when the block is narrow
  text: 'inside' | 'wrap' | 'right' | 'left' // 'wrap' = inside, with the range on two lines
  textW: number // width of the text box when it sits beside the block
}
export type LaidMoment = { entry: PlacedEntry; x: number; time: string; row: number; side: 'right' | 'left'; w: number }
export type LaidMark = { x: number; text: string; left: number; w: number; tick: boolean; show: boolean }
export type TimelineLayout = {
  width: number
  lanes: number
  laneH: number
  blocks: LaidBlock[]
  moments: LaidMoment[]
  momentRows: number
  marks: LaidMark[]
  lineY: number // top of the line
  height: number
}

export const KIND_LABEL: Record<TimelineKind, string>
export const KIND_ORDER: TimelineKind[]
export const LAYOUT: { laneGap: number; line: number; markRow: number; momentRow: number }

export function newEntryId(): string
export function parseTimeline(raw: string | undefined | null): TimelineEntry[]
export function serializeTimeline(entries: TimelineEntry[]): string
export function parseMinutes(value: string | undefined): number | null
export function formatMinutes(total: number): string
export function tidyTime(value: string): string
export function placeEntries(entries: TimelineEntry[]): PlacedEntry[]
export function shortRange(a: number, b: number): string
export function timelineSpan(entries: TimelineEntry[]): number
export function layoutTimeline(entries: TimelineEntry[], width: number): TimelineLayout | null
export function sortEntries(entries: TimelineEntry[]): TimelineEntry[]
