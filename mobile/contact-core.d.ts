export type Relationship = 'active' | 'yes' | 'maybe' | 'no' | '' | 'blacklist'
export const relationships: { v: Relationship; label: string; color: string }[]
export const relationshipHelp: string
export function normalizeRelationship(value: unknown): Relationship
export function outreachAddresses(contacts: { id: string; type: string; relationship: Relationship; tags: string[]; emails: string[] }[]): Map<string, string[]>
