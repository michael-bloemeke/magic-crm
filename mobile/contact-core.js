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

// Normalize addresses before checking exclusions, even when the matching
// record is hidden by search. Some older records have "(personal)" after them.
function address(value) {
  const email = String(value || '').trim().replace(/\s+\([^()@\r\n]*\)$/, '').trim().toLowerCase()
  const [local, domain, extra] = email.split('@')
  if (extra !== undefined || !local || !domain || local.length > 64 || email.length > 254) return ''
  if (!/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+$/.test(local) || /^\.|\.$|\.\./.test(local)) return ''
  const labels = domain.split('.')
  return labels.length > 1 && /^[a-z]{2,}$/.test(labels.at(-1)) &&
    labels.every(part => /^[a-z0-9-]{1,63}$/.test(part) && !/^-|-$/.test(part)) ? email : ''
}

// An opt-out survives deletion of the contact. Only address keys reach the UI.
function blockedAddresses(contacts, suppressed) {
  const blocked = new Set(suppressed.map(address).filter(Boolean))
  for (const c of contacts) {
    if (c.relationship === 'blacklist' || (c.tags || []).some(t =>
      ["don't reach out again", 'email bounced', 'do not contact', 'do not email', 'unsubscribed', 'opted out', 'email hold']
        .includes(String(t).toLowerCase().trim().replaceAll('’', "'")))) {
      for (const email of c.emails || []) blocked.add(address(email))
    }
  }
  return blocked
}

// Refuse the entire message, including a reply or a CC, rather than silently
// dropping a recipient. Check display-name forms as well as plain addresses.
export function checkRecipients(fields, contacts, suppressed) {
  const blocked = blockedAddresses(contacts, suppressed)
  blocked.delete('')
  for (const field of [fields.to, fields.cc, fields.bcc]) {
    const recipients = (Array.isArray(field) ? field.join(',') : String(field || ''))
      .split(/[<>,;\s"()\[\]]+/)
    for (const token of recipients) {
      if (blocked.has(address(token))) {
        throw new Error('Email stopped. Remove the blocked recipient ' + token + ' before sending.')
      }
    }
  }
}

export function availableAddresses(contacts, suppressed = []) {
  const blocked = blockedAddresses(contacts, suppressed)
  const addresses = new Map()
  for (const c of contacts) {
    const valid = (c.emails || []).map(address).filter(e => e && !blocked.has(e))
    if (valid.length) addresses.set(c.id, [...new Set(valid)])
  }
  return addresses
}

export function outreachAddresses(contacts, available = availableAddresses(contacts)) {
  return new Map(contacts.filter(c => c.type === 'client' && ['yes','no','maybe'].includes(c.relationship)
    && available.has(c.id)).map(c => [c.id, available.get(c.id)]))
}

export const outreachHelp = 'Outreach shows Yes, No and Maybe clients with a usable email. Active, Unclassified and Blacklist are excluded.'
export const exportHelp = 'Copy and CSV skip missing, invalid, blocked, bounced and duplicate addresses. Check permission, SendFox opt-outs and campaign holds separately.'

export function recipientRows(filtered, available) {
  const seen = new Set()
  const rows = []
  for (const c of filtered) {
    for (const email of available.get(c.id) || []) {
      if (seen.has(email)) continue
      seen.add(email)
      const [first, ...rest] = String(c.name || '').trim().split(/\s+/)
      rows.push({email, first, last: rest.join(' ')})
    }
  }
  return rows
}

export function copyList(rows) {
  return rows.map(row => row.email).join(', ')
}

export function contactCsv(rows) {
  const cell = value => {
    // Keep a spreadsheet from interpreting contact data as formulas.
    const safe = /^[\s\uFEFF]*[=+\-@]/.test(value) ? "'" + value : value
    return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"','""') + '"' : safe
  }
  return ['Email,First Name,Last Name', ...rows.map(r => [r.email, r.first, r.last].map(cell).join(','))].join('\r\n') + '\r\n'
}

export function downloadContacts(rows) {
  const url = URL.createObjectURL(new Blob([contactCsv(rows)], {type:'text/csv;charset=utf-8'}))
  const a = document.createElement('a')
  a.download = 'Bloom-contacts-' + rows.length + '.csv'
  a.href = url
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

// Top membership is stored in two ordinary tags. Monthly is their union,
// so editing a single card never forces another person into the group.
export const monthlyGroups = [
  { key: 'monthly', label: 'Monthly' },
  { key: 'client', label: 'Top clients' },
  { key: 'vendor', label: 'Top vendors' },
]
export function isTopTag(t) { return /^top (client|vendor)$/i.test(String(t).trim()) }
export function isTop(c, role) {
  return (c.tags || []).some(t => String(t).trim().toLowerCase() === 'top ' + role)
}
export function matchesMonthly(c, group) {
  if (!group) return true
  return group === 'monthly' ? isTop(c,'client') || isTop(c,'vendor') : isTop(c,group)
}
// A shared client slot is explicit. A shared project or email domain alone
// does not establish that two people represent the same buyer.
export function priorityCount(contacts, group) {
  const selected = contacts.filter(c => matchesMonthly(c, group))
  if (group !== 'client') return selected.length
  const slots = new Set()
  for (const c of selected) {
    const tag = (c.tags || []).find(t => /^client group:\s*\S/i.test(String(t).trim()))
    const groupName = tag && tag.slice(tag.indexOf(':') + 1).trim().toLowerCase()
    slots.add(groupName ? 'group:' + groupName : 'person:' + c.id)
  }
  return slots.size
}

export function topPatch(c, role) {
  const filtered = (c.tags || []).filter(t => String(t).trim().toLowerCase() !== 'top ' + role)
  if (isTop(c,role)) return { tags: filtered }
  if (c.relationship === 'blacklist' || !matchesRole(c,role)) return { tags: c.tags }
  return { tags: [...filtered, 'Top ' + role] }
}
export function matchesRoles(c, client, vendor) {
  return (!client || c.type === 'client') && (!vendor || isVendor(c))
}

// Client + vendor is a client with the Vendor tag. Older vendor-only rows
// keep their original type until edited. Both formats work on either device.
export const vendorHelp = 'Plans or hosts events for different clients, including independent planners, agencies and venue teams.'
export function isVendorTag(t) {
  return String(t).trim().toLowerCase() === 'vendor'
}
export function isVendor(c) {
  return c.type === 'vendor' || (c.tags || []).some(isVendorTag)
}
export function baseType(c) {
  return c.type === 'vendor' ? 'other' : c.type
}
export function roleLabel(c) {
  if (isVendor(c)) return c.type === 'client' ? 'client + vendor' : 'vendor'
  return c.type === 'client' ? 'client' : 'No role'
}
export function matchesRole(c, filter) {
  if (filter === 'all') return true
  if (filter === 'vendor') return isVendor(c)
  if (filter === 'nonvendor') return !isVendor(c)
  return c.type === filter && (filter !== 'other' || !isVendor(c))
}
export function rolePatch(c, vendor, type = baseType(c)) {
  const tags = (c.tags || []).filter(t => {
    if (isVendorTag(t)) return false
    if (!isTopTag(t)) return true
    return String(t).trim().toLowerCase() === 'top vendor' ? vendor : type === 'client'
  })
  // Use the existing vendor-only format when there is no other role.
  if (vendor && type !== 'other') tags.push('Vendor')
  const next = vendor && type === 'other' ? 'vendor' : type
  return next === c.type ? { tags } : { type: next, tags }
}

// A booking status chosen in a project also makes a vendor a client.
export function relationshipPatch(c, relationship) {
  if (relationship === 'blacklist') {
    return { relationship, tags: (c.tags || []).filter(t => !isTopTag(t)) }
  }
  if (c.type === 'vendor' && relationship) {
    return { ...rolePatch(c, true, 'client'), relationship }
  }
  return { relationship }
}

export function matchesRelationship(c, filter, outreach) {
  if (filter === 'all') return true
  if (filter === 'outreach') return outreach.has(c.id)
  if (filter === '') return c.type === 'client' && !c.relationship
  return c.relationship === filter
}
