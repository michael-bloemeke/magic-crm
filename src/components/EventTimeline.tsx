import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Project } from '../pipeline'
import { to12h } from '../format'
import {
  KIND_COLOR,
  KIND_LABEL,
  LAYOUT,
  layoutTimeline,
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
// Redrawn the same day at his request: anything that lasts (mingling, dinner, the show) is a block
// sitting ON the line between its start and end, and a one-time moment (arrival, leaving) is a tick on
// the line. No separate start and end markers. Click Edit to change it. Below about 520px wide (the
// narrow side pane) it falls back to a simple list.
//
// Text is always full ink (the no-faded-text rule): secondary things get a smaller size or weight.

const KIND_ORDER: TimelineKind[] = ['me', 'perform', 'event']

export function EventTimeline({ project, onSave }: { project: Project; onSave: (value: string) => void }) {
  const entries = useMemo(() => parseTimeline(project.timeline), [project.timeline])
  // The parent keys this by project id, so switching projects always leaves edit mode.
  const [editing, setEditing] = useState(false)

  return (
    <div className="mb-5 rounded-xl border border-line-strong bg-surface px-4 py-3 shadow-[0_2px_8px_-3px_rgba(0,0,0,0.10)]">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="text-[13px] font-semibold text-parchment">Timeline</p>
        {/* No colour key: Michael knows the colours (2026-12-14, "I really don't need a key"). */}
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
// The drawing (second version, Michael, 2026-12-14): one line for the evening. Blocks for anything
// that lasts sit right on it, ticks mark one-time moments, and a small time sits under every point
// where a block starts or stops (no hour marks). The positions come from layoutTimeline() in ../timeline, which the email version uses too.

// The line and hour ticks: a solid mid-tone of the ink, so it reads on the light page and the navy one.
const LINE_COLOR = 'color-mix(in oklab, var(--color-parchment) 45%, var(--color-surface))'
const clamp2 = { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden' }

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
      {width > 0 && (width < 520 || timed.length === 0 ? <TimelineList placed={placed} /> : <TimelineLine entries={entries} width={width} />)}
      {width >= 520 && untimed.length > 0 && timed.length > 0 && (
        <p className="mt-2 text-[12px] text-parchment">
          <span className="font-semibold">No time yet:</span> {untimed.map((e) => e.label).join(', ')}
        </p>
      )}
    </div>
  )
}

function TimelineLine({ entries, width }: { entries: TimelineEntry[]; width: number }) {
  const L = useMemo(() => layoutTimeline(entries, width), [entries, width])
  if (!L) return null
  const { lineY, laneH } = L
  const underLine = lineY + LAYOUT.line
  const momentTop = (row: number) => underLine + LAYOUT.markRow + row * LAYOUT.momentRow

  return (
    <div className="relative mt-1" style={{ height: L.height }}>
      {L.blocks.map((b) => {
        const color = KIND_COLOR[b.entry.kind]
        const top = lineY - laneH - b.lane * (laneH + LAYOUT.laneGap)
        const tip = `${b.entry.label}: ${b.range}`
        const words = (
          <>
            <span className="text-[11.5px] font-semibold leading-[14px]" style={clamp2}>
              {b.entry.label}
            </span>
            {b.lines.map((line) => (
              <span key={line} className="block whitespace-nowrap text-[10.5px] font-medium leading-[13px]">
                {line}
              </span>
            ))}
          </>
        )
        return (
          <Fragment key={b.entry.id}>
            <div
              title={tip}
              className="absolute flex flex-col justify-center overflow-hidden rounded-[5px] pl-[5px] pr-1 text-parchment"
              style={{
                left: b.x0,
                width: Math.max(4, b.x1 - b.x0 - 1),
                top,
                height: laneH,
                backgroundColor: `color-mix(in oklab, ${color} 20%, var(--color-surface))`,
                borderLeft: `3px solid ${color}`,
              }}
            >
              {(b.text === 'inside' || b.text === 'wrap') && words}
            </div>
            {(b.text === 'right' || b.text === 'left') && (
              <div
                title={tip}
                className={`absolute flex flex-col justify-center text-parchment ${b.text === 'left' ? 'items-end text-right' : ''}`}
                style={{ left: b.text === 'right' ? b.x1 + 4 : b.x0 - 4 - b.textW, width: b.textW, top, height: laneH }}
              >
                {words}
              </div>
            )}
          </Fragment>
        )
      })}

      <div className="absolute left-0 right-0 rounded-full" style={{ top: lineY, height: LAYOUT.line, backgroundColor: LINE_COLOR }} />

      {L.marks.map((m) => (
        <Fragment key={m.x}>
          {m.tick && <span className="absolute w-px" style={{ left: Math.min(m.x, width - 1), top: underLine, height: 6, backgroundColor: LINE_COLOR }} />}
          {m.show && (
            <span
              className="absolute whitespace-nowrap text-center text-[10.5px] font-semibold leading-[13px] text-parchment"
              style={{ left: m.left, width: m.w, top: underLine + 7 }}
            >
              {m.text}
            </span>
          )}
        </Fragment>
      ))}

      {L.moments.map((m) => {
        const color = KIND_COLOR[m.entry.kind]
        const top = momentTop(m.row)
        return (
          <Fragment key={m.entry.id}>
            <span
              className="absolute rounded-full"
              style={{ left: m.x - 1, top: lineY - 7, width: 2, height: top + 31 - (lineY - 7), backgroundColor: color, boxShadow: '0 0 0 1.5px var(--color-surface)' }}
            />
            <div
              className={`absolute text-parchment ${m.side === 'left' ? 'text-right' : ''}`}
              style={{ left: m.side === 'right' ? m.x + 6 : m.x - 6 - m.w, top: top + 2, width: m.w }}
              title={`${m.time}: ${m.entry.label}`}
            >
              <p className="text-[11.5px] font-bold leading-[14px]">{m.time}</p>
              <p className="truncate text-[11.5px] leading-[15px]">{m.entry.label}</p>
            </div>
          </Fragment>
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
        Leave End empty for a one-time moment (arrival, leaving): it shows as a tick on the line. Give a row an end time for anything that lasts (mingling, dinner, the show): it shows as a block.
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
