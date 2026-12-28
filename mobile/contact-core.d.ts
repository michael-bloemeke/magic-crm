export type Relationship = 'active' | 'yes' | 'maybe' | 'no' | '' | 'blacklist'
export const relationships: { v: Relationship; label: string; color: string }[]
export const relationshipHelp: string
export function normalizeRelationship(value: unknown): Relationship
export function outreachAddresses(contacts: { id: string; type: string; relationship: Relationship; tags: string[]; emails: string[] }[]): Map<string, string[]>

type BaseType = 'client' | 'associate' | 'other'
type Role = { type: BaseType | 'vendor'; tags: string[] }
export const vendorHelp: string
export function isVendorTag(t: string): boolean
export function isVendor(c: Role): boolean
export function baseType(c: Role): BaseType
export function roleLabel(c: Role): string
export function matchesRole(c: Role, filter: Role['type'] | 'all' | 'nonvendor'): boolean
export function rolePatch(c: Role, vendor: boolean, type?: BaseType): { type?: Role['type']; tags: string[] }
export function relationshipPatch(c: Role, relationship: Relationship): { type?: Role['type']; tags?: string[]; relationship: Relationship }
export function matchesRelationship(c: Role & { id: string; relationship: Relationship }, filter: Relationship | 'all' | 'outreach', outreach: Map<string, string[]>): boolean
