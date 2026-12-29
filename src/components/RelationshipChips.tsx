import { ContactChip } from './ContactChip'
import type { Relationship } from '../api'
import { RELATIONSHIP_OPTIONS } from '../contacts'

// Shared by contact details and the archive and completion dialogs.
export function RelationshipChips({
  value,
  onChange,
}: {
  value: Relationship
  onChange: (v: Relationship) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {RELATIONSHIP_OPTIONS.map((r) => {
        const active = value === r.v
        return (
          <ContactChip key={r.v} label={r.label} active={active} color={r.color}
            onClick={() => { if (!active) onChange(r.v) }} />
        )
      })}
    </div>
  )
}
