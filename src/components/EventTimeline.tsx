import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Project } from '../pipeline'
import { to12h } from '../format'
import {
  KIND_COLOR,
  KIND_LABEL,
  type PlacedEntry,
  type TimelineEntry,
  type TimelineKind,
  formatMinutes,
  newEntryId,
  parseTimeline,
  placeEntries,
  serializeTimeline,
  sortEntries,
  tidyTime,
} from '../timeline'

// The gig's run of show as a horizontal line (Michael, 2026-12-14), at the very top of Event details.
// Stretches (mingling, dinner, the show) are bars above the line; every start, end and moment is a
// marker on the line with its time and what happens. Click Edit to change it. Below about 520px wide
// (the narrow side pane) it falls back to a simple list, because forty labels on a short line is noise.
//
// Text is always full ink (the no-faded-text rule): secondary things get a smaller size or weight.

const KIND_ORDER: TimelineKind[] = ['me', 'perform', 'event']

export function EventTimeline({ project, onSave }: { project: Project; onSave: (value: string) => void }) {
  const entries = useMemo(() => parseTimeline(project.timeline), [project.timeline])
  // The parent keys this by project id, so switching projects always leaves edit mode.
  const [editing, setEditing] = useState(false)

  const kindsUsed = KIND_ORDER.filter((k) => entries.some((e) => e.kind === k))

  return (
    <div className="mb-5 rounded-xl border border-line-strong bg-surface px-4 py-3 shadow-[0_2px_8px_-3px_rgba(0,0,0,0.10)]">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="text-[13px] font-semibold text-parchment">Timeline</p>
        {!editing && kindsUsed.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            {kindsUsed.map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5 text-[11.5px] text-parchment">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: KIND_COLOR[k] }} />
                {KIND_LABEL[k]}
              </span>
            ))}
          </div>
        )}
        {!editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="ml-auto rounded-lg border border-line px-2.5 py-1 text-[11.5px] font-medium text-parchment transition-colors hover:border-brass-dim hover:text-brass-bright"
          >
            {entries.length ? 'Edit' : 'Build the timeline'}
          </button>
        )}
      </div>

      {editing ? (
        <TimelineEditor
          initial={entries.length ? entries : seedFromProject(project)}
          onCancel={() => setEditing(false)}
          onSave={(next) => {
            onSave(serializeTimeline(next))
            setEditing(false)
          }}
        />
      ) : entries.length ? (
        <TimelineView entries={entries} />
      ) : (
        <p className="text-[12.5px] italic text-parchment">
          No timeline yet. Build the timeline to lay out the evening from your arrival to when you leave.
        </p>
      )}
    </div>
  )
}

// A first draft from the fields already on the project, so a new timeline never starts blank.
function seedFromProject(p: Project): TimelineEntry[] {
  const rows: TimelineEntry[] = []
  const add = (time: string, label: string, kind: TimelineKind) => {
    const t = to12h(time || '').trim()
    if (t) rows.push({ id: newEntryId(), time: tidyTime(t), label, kind })
  }
  add(p.arrivalTime, 'Michael arrives', 'me')
  add(p.eventStartTime, 'Guests arrive', 'event')
  add(p.showStartTime, 'Michael starts performing', 'perform')
  if (!rows.length) rows.push({ id: newEntryId(), time: '', label: '', kind: 'me' })
  return sortEntries(rows)
}

// ---------------------------------------------------------------------------------------------------
// The drawing

type Marker = { at: number; lines: { text: string; kind: TimelineKind }[] }

const BAR_H = 26
const BAR_GAP = 6
const HOUR_STRIP = 18
const AXIS_GAP = 14

function TimelineView({ entries }: { entries: TimelineEntry[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  const placed = useMemo(() => placeEntries(sortEntries(entries)), [entries])
  const timed = placed.filter((e) => e.start != null)
  const untimed = placed.filter((e) => e.start == null)

  return (
    <div ref={ref}>
      {width > 0 && (width < 520 || timed.length === 0 ? <TimelineList placed={placed} /> : <TimelineLine placed={timed} width={width} />)}
      {width >= 520 && untimed.length > 0 && timed.length > 0 && (
        <p className="mt-2 text-[12px] text-parchment">
          <span className="font-semibold">No time yet:</span> {untimed.map((e) => e.label).join(', ')}
        </p>
      )}
    </div>
  )
}

function TimelineLine({ placed, width }: { placed: PlacedEntry[]; width: number }) {
  const starts = placed.map((e) => e.start as number)
  const ends = placed.map((e) => (e.stop ?? e.start) as number)
  let lo = Math.min(...starts)
  let hi = Math.max(...ends)
  if (hi - lo < 60) hi = lo + 60
  const pad = (hi - lo) * 0.03
  lo -= pad
  hi += pad
  const x = (t: number) => ((t - lo) / (hi - lo)) * width

  // Bars: greedy lanes, so overlapping stretches (cocktail hour and mingling) sit on separate rows.
  const bars = placed.filter((e) => e.stop != null && (e.stop as number) > (e.start as number))
  const laneEnds: number[] = []
  const barLane = new Map<string, number>()
  for (const b of bars) {
    let lane = laneEnds.findIndex((end) => end <= (b.start as number))
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(0)
    }
    laneEnds[lane] = b.stop as number
    barLane.set(b.id, lane)
  }
  const barsH = laneEnds.length ? laneEnds.length * (BAR_H + BAR_GAP) : 0
  const axisY = barsH + HOUR_STRIP + 6

  // Markers: every start, every end, grouped by minute.
  const byMinute = new Map<number, Marker>()
  const push = (at: number, text: string, kind: TimelineKind) => {
    const m = byMinute.get(at) || { at, lines: [] }
    m.lines.push({ text, kind })
    byMinute.set(at, m)
  }
  for (const e of placed) {
    push(e.start as number, e.label, e.kind)
    if (e.stop != null && (e.stop as number) > (e.start as number)) push(e.stop as number, `${e.label} ends`, e.kind)
  }
  const markers = [...byMinute.values()].sort((a, b) => a.at - b.at)

  // Label boxes below the line, placed in rows so none overlap.
  const boxes = markers.map((m) => {
    const longest = Math.max(...m.lines.map((l) => l.text.length), 8)
    const w = Math.min(160, Math.max(96, longest * 6.3 + 14))
    const lineCount = m.lines.reduce((n, l) => n + Math.max(1, Math.ceil((l.text.length * 6.3) / (w - 14))), 0)
    const h = 18 + lineCount * 15 + 6
    const cx = x(m.at)
    const left = Math.max(0, Math.min(width - w, cx - w / 2))
    return { m, w, h, cx, left, row: 0 }
  })
  const rowRight: number[] = []
  for (const b of boxes) {
    let row = rowRight.findIndex((r) => r + 8 <= b.left)
    if (row === -1) {
      row = rowRight.length
      rowRight.push(-Infinity)
    }
    rowRight[row] = b.left + b.w
    b.row = row
  }
  const rowH = rowRight.map((_, r) => Math.max(...boxes.filter((b) => b.row === r).map((b) => b.h)))
  const rowTop = rowH.map((_, r) => axisY + AXIS_GAP + rowH.slice(0, r).reduce((s, h) => s + h + 8, 0))
  const totalH = (rowTop.length ? rowTop[rowTop.length - 1] + rowH[rowH.length - 1] : axisY) + 4

  // Hour ticks on the line.
  const hours: number[] = []
  for (let t = Math.ceil(lo / 60) * 60; t <= hi; t += 60) hours.push(t)

  return (
    <div className="relative" style={{ height: totalH }}>
      {bars.map((b) => {
        const left = x(b.start as number)
        const w = Math.max(6, x(b.stop as number) - left)
        const lane = barLane.get(b.id) || 0
        const color = KIND_COLOR[b.kind]
        return (
          <div
            key={b.id}
            title={`${b.label}: ${formatMinutes(b.start as number)} to ${formatMinutes(b.stop as number)}`}
            className="absolute flex items-center overflow-hidden rounded-md px-2 text-[11.5px] font-semibold text-parchment"
            style={{
              left,
              width: w,
              top: lane * (BAR_H + BAR_GAP),
              height: BAR_H,
              backgroundColor: `color-mix(in oklab, ${color} 18%, var(--color-surface))`,
              borderLeft: `3px solid ${color}`,
            }}
          >
            <span className="truncate">{b.label}</span>
          </div>
        )
      })}

      {hours.map((t) => (
        <div key={t} className="absolute" style={{ left: x(t), top: barsH }}>
          <span className="absolute -translate-x-1/2 whitespace-nowrap text-[10.5px] font-semibold text-parchment" style={{ top: 0 }}>
            {formatMinutes(t).replace(':00', '')}
          </span>
          <span className="absolute w-px bg-line-strong" style={{ top: HOUR_STRIP - 2, height: 6 }} />
        </div>
      ))}

      <div className="absolute left-0 right-0 rounded-full bg-line-strong" style={{ top: axisY - 1, height: 2 }} />

      {boxes.map((b) => {
        const color = KIND_COLOR[b.m.lines[0].kind]
        return (
          <div key={b.m.at}>
            <span
              className="absolute rounded-full border-2 border-surface"
              style={{ left: b.cx - 6, top: axisY - 6, width: 12, height: 12, backgroundColor: color }}
            />
            <span className="absolute w-px bg-line-strong" style={{ left: b.cx, top: axisY + 6, height: rowTop[b.row] - axisY - 6 }} />
            <div
              className="absolute rounded-md border border-line bg-surface px-1.5 py-1"
              style={{ left: b.left, top: rowTop[b.row], width: b.w }}
            >
              <p className="text-[12px] font-bold leading-[18px] text-parchment">{formatMinutes(b.m.at)}</p>
              {b.m.lines.map((l, i) => (
                <p key={i} className="flex gap-1 text-[11.5px] leading-[15px] text-parchment">
                  <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: KIND_COLOR[l.kind] }} />
                  <span>{l.text}</span>
                </p>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// The narrow fallback: the same run of show as a list, in order.
function TimelineList({ placed }: { placed: PlacedEntry[] }) {
  return (
    <ol className="space-y-1.5">
      {placed.map((e) => (
        <li key={e.id} className="flex items-start gap-2 text-[12.5px] text-parchment">
          <span className="mt-[5px] h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: KIND_COLOR[e.kind] }} />
          <span className="w-[8.5rem] shrink-0 font-semibold">
            {e.start == null ? e.time || 'No time yet' : e.stop != null ? `${formatMinutes(e.start)} to ${formatMinutes(e.stop)}` : formatMinutes(e.start)}
          </span>
          <span>{e.label}</span>
        </li>
      ))}
    </ol>
  )
}

// ---------------------------------------------------------------------------------------------------
// The editor: one row per moment or stretch. Saved in time order.

function TimelineEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: TimelineEntry[]
  onSave: (entries: TimelineEntry[]) => void
  onCancel: () => void
}) {
  const [rows, setRows] = useState<TimelineEntry[]>(() => initial.map((e) => ({ ...e })))
  const set = (id: string, patch: Partial<TimelineEntry>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const input =
    'rounded-md border border-line bg-surface-2 px-2 py-1.5 text-[12.5px] text-parchment placeholder:text-faint focus:border-brass-dim focus:outline-none'

  const save = () => {
    const clean = rows
      .filter((r) => r.label.trim())
      .map((r) => ({ ...r, label: r.label.trim(), time: tidyTime(r.time), end: tidyTime(r.end || '') || undefined }))
    onSave(sortEntries(clean))
  }

  return (
    <div className="space-y-2">
      <p className="text-[12px] text-parchment">
        One row per moment. Give a row an end time to draw it as a stretch (mingling, dinner, the show).
      </p>
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2">
          <input className={`${input} w-[6.5rem]`} placeholder="Start" value={r.time} onChange={(e) => set(r.id, { time: e.target.value })} />
          <input className={`${input} w-[6.5rem]`} placeholder="End (optional)" value={r.end || ''} onChange={(e) => set(r.id, { end: e.target.value })} />
          <input className={`${input} min-w-[12rem] flex-1`} placeholder="What happens" value={r.label} onChange={(e) => set(r.id, { label: e.target.value })} />
          <select className={input} value={r.kind} onChange={(e) => set(r.id, { kind: e.target.value as TimelineKind })}>
            {KIND_ORDER.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
            title="Remove this row"
            className="rounded-md border border-line px-2 py-1 text-[12px] text-parchment hover:border-red-400 hover:text-red-600"
          >
            Remove
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => setRows((rs) => [...rs, { id: newEntryId(), time: '', label: '', kind: 'event' }])}
          className="rounded-lg border border-dashed border-line px-3 py-1.5 text-[12px] font-medium text-parchment hover:border-brass-dim hover:text-brass-bright"
        >
          Add a row
        </button>
        <span className="flex-1" />
        <button type="button" onClick={onCancel} className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-parchment hover:border-line-strong">
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          className="rounded-lg border border-brass-dim/60 bg-surface-3 px-3 py-1.5 text-[12px] font-semibold text-brass-bright hover:border-brass"
        >
          Save timeline
        </button>
      </div>
    </div>
  )
}
