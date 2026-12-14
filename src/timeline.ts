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
