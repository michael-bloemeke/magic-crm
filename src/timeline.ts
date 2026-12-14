// The evening's run of show for one gig (Michael, 2026-12-14): "an actual timeline, like a horizontal
// line, that shows the sequence of events", from whichever comes first (his arrival or the guests')
// until he leaves. Stored on the project as a JSON string (projects.timeline) and drawn at the top of
// Event details by EventTimeline.tsx.
//
// Each entry is a moment ("Michael arrives", 4:15 PM) or a stretch with an end ("Mingling mentalism",
// 5:30 to 7:00 PM). Three kinds, so the line reads at a glance:
//   me       Michael's own logistics: arrive, set up, leave
//   perform  Michael performing: mingling, the show
//   event    the event's own schedule: guests arrive, dinner, awards, speeches, the end

export type TimelineKind = 'me' | 'perform' | 'event'

export type TimelineEntry = {
  id: string
  time: string // "4:15 PM"; free text is kept, but only a readable time is placed on the line
  end?: string // only for a stretch
  label: string
  kind: TimelineKind
}

export const KIND_LABEL: Record<TimelineKind, string> = {
  me: 'Michael',
  perform: 'Performing',
  event: 'Event schedule',
}

// The CRM's own colour tokens, so the line follows the light page and the navy brand ground alike.
export const KIND_COLOR: Record<TimelineKind, string> = {
  me: 'var(--color-umb-booked)',
  perform: 'var(--color-brass)',
  event: 'var(--color-umb-archive)',
}

const KINDS = new Set<TimelineKind>(['me', 'perform', 'event'])

export function newEntryId(): string {
  return Math.random().toString(36).slice(2, 9)
}

export function parseTimeline(raw: string | undefined | null): TimelineEntry[] {
  const s = (raw || '').trim()
  if (!s) return []
  try {
    const data = JSON.parse(s)
    if (!Array.isArray(data)) return []
    return data
      .filter((e) => e && typeof e === 'object' && String(e.label || '').trim())
      .map((e) => ({
        id: String(e.id || newEntryId()),
        time: String(e.time || '').trim(),
        end: String(e.end || '').trim() || undefined,
        label: String(e.label).trim(),
        kind: KINDS.has(e.kind) ? e.kind : 'event',
      }))
  } catch {
    return []
  }
}

export function serializeTimeline(entries: TimelineEntry[]): string {
  if (!entries.length) return ''
  return JSON.stringify(
    entries.map((e) => (e.end ? { id: e.id, time: e.time, end: e.end, label: e.label, kind: e.kind } : { id: e.id, time: e.time, label: e.label, kind: e.kind })),
  )
}

// Minutes after midnight, or null. Reads "4:15 PM", "4:15pm", "4 PM", "16:15", "about 8:15 PM",
// "~8:15 PM". A bare "4:15" with no AM/PM is read the way gigs run: 1:00 to 11:59 as PM.
export function parseMinutes(value: string | undefined): number | null {
  const s = (value || '').toLowerCase().replace(/about|around|approx\.?|approximately|~/g, '').trim()
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/)
  if (!m) return null
  let h = parseInt(m[1], 10)
  const min = m[2] ? parseInt(m[2], 10) : 0
  if (min > 59 || h > 23) return null
  const ap = m[3] ? m[3][0] : ''
  if (ap === 'p' && h < 12) h += 12
  else if (ap === 'a' && h === 12) h = 0
  else if (!ap && !m[2]) return null // a bare number is not a time
  else if (!ap && h >= 1 && h <= 11) h += 12
  return h * 60 + min
}

// "4:15 PM" from minutes (wraps past midnight).
export function formatMinutes(total: number): string {
  const t = ((Math.round(total) % 1440) + 1440) % 1440
  let h = Math.floor(t / 60)
  const m = t % 60
  const ap = h >= 12 ? 'PM' : 'AM'
  h = h % 12 || 12
  return `${h}:${String(m).padStart(2, '0')} ${ap}`
}

// Tidy a typed time into "4:15 PM". Anything unreadable ("TBD", "after dinner") is kept as typed.
export function tidyTime(value: string): string {
  const v = value.trim()
  if (!v) return ''
  const n = parseMinutes(v)
  if (n == null) return v
  const approx = /about|around|approx|~/i.test(v)
  return (approx ? 'about ' : '') + formatMinutes(n)
}

export type PlacedEntry = TimelineEntry & { start: number | null; stop: number | null }

// Put every entry on one clock. A gig that runs past midnight keeps going forward: when anything
// happens in the afternoon or evening, a time before 6:00 AM is taken as the next day. (Not "earlier
// than the first row", because rows are not always in order yet.)
export function placeEntries(entries: TimelineEntry[]): PlacedEntry[] {
  const all = entries.flatMap((e) => [parseMinutes(e.time), parseMinutes(e.end)]).filter((n): n is number => n != null)
  const evening = all.some((n) => n >= 720)
  const fwd = (n: number | null) => (n != null && evening && n < 360 ? n + 1440 : n)
  return entries.map((e) => {
    const start = fwd(parseMinutes(e.time))
    let stop = fwd(parseMinutes(e.end))
    if (start != null && stop != null && stop < start) stop += 1440
    return { ...e, start, stop }
  })
}

// ---------------------------------------------------------------------------------------------------
// The drawing's layout, in pixels (Michael, 2026-12-14, second version). ONE horizontal line is the
// evening. Anything that lasts (mingling, dinner, the show) is a block sitting right on the line
// between its start and end; overlapping blocks stack upward, so every block stays anchored to the
// line. A one-time moment (arrival, leaving, "meet the MC at 8:15") is a tick on the line with its
// label hanging below. There are no separate start and end entries: the block's edges are the times.
// Under the line, a small tick and time mark every point where a block starts or stops. No hour marks
// (Michael, 2026-12-14: "remove the markers at every hour... Just have markers where an event stops
// and starts").
//
// Pure arithmetic on purpose: the CRM's EventTimeline draws it with positioned divs, and the email
// version (a table, because email clients ignore positioning) draws the very same layout.

export const LAYOUT = {
  laneGap: 3, // between stacked blocks
  line: 2, // the line's thickness
  markRow: 22, // a tick and a time wherever a block starts or stops, right under the line
  momentRow: 36, // one row of moment labels (time, then what happens)
}

// Text widths are estimated rather than measured, so the CRM and an email lay out identically.
const LABEL_CHAR = 6.5 // 11.5px semibold
const RANGE_CHAR = 5.2 // 10.5px (Arial digits are about 5.8px, spaces and colons much less)
const BLOCK_PAD = 13 // 3px colour edge plus padding
const MOMENT_MAX = 230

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

const KIND_RANK: Record<TimelineKind, number> = { event: 0, perform: 1, me: 2 }

// "5:30 to 7:00 PM", or "11:30 AM to 12:30 PM" when the halves differ.
export function shortRange(a: number, b: number): string {
  const s = formatMinutes(a), e = formatMinutes(b)
  return s.slice(-2) === e.slice(-2) ? `${s.slice(0, -3)} to ${e}` : `${s} to ${e}`
}

const overlaps = (a0: number, a1: number, b0: number, b1: number, gap = 0) => a0 < b1 + gap && b0 < a1 + gap

// "8:35 to 9:05 PM" -> ["8:35 to", "9:05 PM"]
function splitRange(range: string): string[] {
  const i = range.indexOf(' to ')
  return i < 0 ? [range] : [range.slice(0, i) + ' to', range.slice(i + 4)]
}

export function layoutTimeline(entries: TimelineEntry[], width: number): TimelineLayout | null {
  const placed = placeEntries(sortEntries(entries)).filter((e) => e.start != null)
  if (!placed.length || width <= 0) return null
  const isBlock = (e: PlacedEntry) => e.stop != null && (e.stop as number) > (e.start as number)

  // The span: everything plus a few minutes either side. There are no hour marks (2026-12-14), so it
  // no longer stretches out to whole hours, which leaves more room for the blocks themselves.
  const t0 = Math.min(...placed.map((e) => e.start as number))
  const t1 = Math.max(...placed.map((e) => (e.stop ?? e.start) as number))
  const pad = Math.max(5, Math.round((t1 - t0) * 0.02))
  const lo = t0 - pad
  let hi = t1 + pad
  if (hi - lo < 60) hi = lo + 60
  const x = (t: number) => ((t - lo) / (hi - lo)) * width

  // Blocks: the event's own schedule claims the line first, then the performing, then Michael's own
  // logistics, each in the lowest lane where it overlaps nothing.
  const lanes: [number, number][][] = []
  const blocks: LaidBlock[] = placed
    .filter(isBlock)
    .sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || (a.start as number) - (b.start as number))
    .map((e) => {
      const x0 = x(e.start as number), x1 = x(e.stop as number)
      let lane = lanes.findIndex((l) => l.every(([a, b]) => !overlaps(x0, x1, a, b, -0.5)))
      if (lane === -1) lane = lanes.push([]) - 1
      lanes[lane].push([x0, x1])
      const range = shortRange(e.start as number, e.stop as number)
      return { entry: e, lane, x0, x1, range, lines: [range], text: 'inside' as LaidBlock['text'], textW: 0 }
    })

  // A block too narrow for its words puts them beside it, in the same lane, where there is room.
  const taken: [number, number][][] = lanes.map((l) => l.map(([a, b]) => [a, b] as [number, number]))
  let twoLines = false
  for (const b of [...blocks].sort((p, q) => p.x0 - q.x0)) {
    const labelW = b.entry.label.length * LABEL_CHAR
    const rangeW = b.range.length * RANGE_CHAR
    const inner = b.x1 - b.x0 - BLOCK_PAD
    if (inner >= rangeW && inner * 2 >= labelW * 1.1) {
      if (labelW > inner) twoLines = true
      continue
    }
    // Next best (Michael wants the words inside the block): the range on two lines under the label.
    const split = splitRange(b.range)
    if (split.length === 2 && inner >= labelW && inner >= Math.max(...split.map((l) => l.length)) * RANGE_CHAR) {
      b.text = 'wrap'
      b.lines = split
      twoLines = true
      continue
    }
    const need = Math.min(Math.max(rangeW, labelW / 1.9), 190) + 8
    const lineNeeded = labelW > need - 10
    const free = (a: number, z: number) => a >= 0 && z <= width && taken[b.lane].every(([p, q]) => !overlaps(a, z, p, q, 2))
    if (free(b.x1 + 2, b.x1 + 2 + need)) {
      b.text = 'right'
      b.textW = need
      taken[b.lane].push([b.x1 + 2, b.x1 + 2 + need])
    } else if (free(b.x0 - 2 - need, b.x0 - 2)) {
      b.text = 'left'
      b.textW = need
      taken[b.lane].push([b.x0 - 2 - need, b.x0 - 2])
    } else continue // stays inside, cut short (the full text is in its tooltip)
    if (lineNeeded) twoLines = true
  }
  const laneH = twoLines ? 46 : 34

  // Moments: a label box hanging from each tick, to the right unless it would run off the end.
  const rows: [number, number][][] = []
  const moments: LaidMoment[] = placed
    .filter((e) => !isBlock(e))
    .map((e) => {
      const time = formatMinutes(e.start as number)
      const w = Math.min(MOMENT_MAX, Math.max(time.length * LABEL_CHAR, e.label.length * (LABEL_CHAR - 0.3)) + 10)
      const mx = x(e.start as number)
      const side: 'right' | 'left' = mx + w <= width ? 'right' : 'left'
      const box: [number, number] = side === 'right' ? [mx, mx + w] : [mx - w, mx]
      let row = rows.findIndex((r) => r.every(([a, b]) => !overlaps(box[0], box[1], a, b, 8)))
      if (row === -1) row = rows.push([]) - 1
      rows[row].push(box)
      return { entry: e, x: mx, time, row, side, w }
    })

  // Marks: every time a block starts or stops, once each, with the time centred under its tick. A
  // label that would collide with the one before it, or that a moment's tick would cut through, is
  // dropped (the tick stays, and the block itself still says its times).
  const times = [...new Set(blocks.flatMap((b) => [b.entry.start as number, b.entry.stop as number]))].sort((a, b) => a - b)
  const marks: LaidMark[] = []
  let lastRight = -Infinity
  for (const t of times) {
    const mx = x(t)
    const text = formatMinutes(t)
    const w = Math.ceil(text.length * 5.6) + 2 // "7:00 PM" is about 40px in 10.5px bold Arial
    const left = Math.max(0, Math.min(width - w, mx - w / 2))
    const onMoment = moments.some((m) => Math.abs(m.x - mx) < 2)
    const cut = moments.some((m) => m.x > left - 2 && m.x < left + w + 2)
    const show = !onMoment && !cut && left >= lastRight + 4
    if (show) lastRight = left + w
    marks.push({ x: mx, text, left, w, tick: !onMoment, show })
  }

  const lineY = lanes.length * laneH + Math.max(0, lanes.length - 1) * LAYOUT.laneGap
  const height = lineY + LAYOUT.line + LAYOUT.markRow + rows.length * LAYOUT.momentRow + 2
  return { width, lanes: lanes.length, laneH, blocks, moments, momentRows: rows.length, marks, lineY, height }
}

// Order by start time; entries without a readable time keep their place at the end.
export function sortEntries(entries: TimelineEntry[]): TimelineEntry[] {
  const placed = placeEntries(entries)
  return placed
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const x = a.e.start, y = b.e.start
      if (x == null && y == null) return a.i - b.i
      if (x == null) return 1
      if (y == null) return -1
      return x - y || a.i - b.i
    })
    .map(({ e }) => entries.find((o) => o.id === e.id) as TimelineEntry)
}
