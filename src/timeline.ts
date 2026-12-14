// The evening's run of show for one gig (Michael, 2026-12-14). Drawn at the top of Event details by
// EventTimeline.tsx.
//
// ⚠️ THE RULES LIVE IN mobile/timeline-core.js (moved there 2026-12-14, when the phone got the
// timeline too). Parsing, ordering, past-midnight handling and the whole pixel layout are shared, so
// the Mac and the phone can never draw the same evening differently. This file only re-exports them
// and adds the Mac's colours. Change the rules in timeline-core.js, never here.

export {
  KIND_LABEL,
  KIND_ORDER,
  LAYOUT,
  formatMinutes,
  layoutTimeline,
  newEntryId,
  parseMinutes,
  parseTimeline,
  placeEntries,
  serializeTimeline,
  shortRange,
  sortEntries,
  tidyTime,
  timelineSpan,
} from '../mobile/timeline-core.js'
export type {
  LaidBlock,
  LaidMark,
  LaidMoment,
  PlacedEntry,
  TimelineEntry,
  TimelineKind,
  TimelineLayout,
} from '../mobile/timeline-core.js'

import type { TimelineKind } from '../mobile/timeline-core.js'

// Each kind in the Mac's own colour tokens, so the line follows the light page and the navy brand
// ground alike. The phone uses the same three colours from its own tokens (TL_COLOR in mobile/app.js).
export const KIND_COLOR: Record<TimelineKind, string> = {
  me: 'var(--color-umb-booked)',
  perform: 'var(--color-brass)',
  event: 'var(--color-umb-archive)',
}
