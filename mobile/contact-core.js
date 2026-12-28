// Shared by the Mac, phone, and local CRM tools. Empty means awaiting review.
export const relationships = [
  { v: 'active', label: 'Active', color: '#0e7490' },
  { v: 'yes', label: 'Yes', color: '#15803d' },
  { v: 'maybe', label: 'Maybe', color: '#b45309' },
  { v: 'no', label: 'No', color: '#dc2626' },
  { v: '', label: 'Unclassified', color: '#64748b' },
  { v: 'blacklist', label: 'Blacklist', color: '#7c3aed' },
]

export function normalizeRelationship(value) {
  return relationships.some(r => r.v === value) ? value : ''
}

export const relationshipHelp = 'Active means you have a current conversation. Yes usually stays Yes after a past performance. Unclassified needs review. Blacklist excludes all follow-ups.'

// Apply exclusions by address across duplicates. This is a review filter, not
// proof of consent or deliverability. Keep the original emails for the record.
function address(value) { return String(value || '').trim().toLowerCase() }

export function outreachAddresses(contacts) {
  const blocked = new Set()
  const addresses = new Map()
  for (const c of contacts) {
    if (c.relationship === 'blacklist' || (c.tags || []).some(t =>
      ["don't reach out again", "email bounced"].includes(t.toLowerCase().trim()))) {
      for (const email of c.emails || []) blocked.add(address(email))
    }
  }
  for (const c of contacts) {
    if (String(c.type).toLowerCase() !== 'client' || !['yes', 'maybe', 'no'].includes(c.relationship)) continue
    const eligible = (c.emails || []).map(address)
      .filter(email => /^[^@\s,;<>]+@[^@\s,;<>]+\.[a-z]{2,}$/.test(email) && !blocked.has(email))
    if (eligible.length) addresses.set(c.id, [...new Set(eligible)])
  }
  return addresses
}
