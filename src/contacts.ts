import { relationships } from '../mobile/contact-core.js'
import type { Contact, ProjectLinks, Relationship } from './api'
import type { Project } from './pipeline'

// Shared contact metadata + project-linking helpers, used by the Contacts page,
// the contact drawer, and the archive/complete dialogs so they all agree.

export const RELATIONSHIP_OPTIONS = relationships.map(r =>
  r.v === 'yes' ? { ...r, color: 'var(--color-umb-booked)' } : r,
)
export const REL_COLOR: Record<string, string> = Object.fromEntries(
  RELATIONSHIP_OPTIONS.map((o) => [o.v, o.color]),
)
export type ContactFilter = Relationship | 'all' | 'outreach'
export const REL_FILTER_VALUES: ContactFilter[] = ['all', 'outreach', ...relationships.map(r => r.v)]

// The contacts attached to a single project, from the explicit stored links
// (links[projectId] = contact ids). Order follows the stored link order.
export function contactsForProject(project: Project, contacts: Contact[], links: ProjectLinks): Contact[] {
  const ids = links[project.id] || []
  const byId = new Map(contacts.map((c) => [c.id, c]))
  return ids.map((id) => byId.get(id)).filter((c): c is Contact => !!c)
}

// The projects a contact is attached to (reverse lookup over the same links).
export function linkedProjectsFor(contact: Contact, projects: Project[], links: ProjectLinks): Project[] {
  return projects.filter((p) => (links[p.id] || []).includes(contact.id))
}
