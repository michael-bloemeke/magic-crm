export type Relationship = 'active' | 'yes' | 'maybe' | 'no' | '' | 'blacklist'
export const relationships: { v: Relationship; label: string; color: string }[]
export const relationshipHelp: string
export function normalizeRelationship(value: unknown): Relationship
type Person = Role & { id: string; relationship: Relationship; emails: string[]; name?: string }
export type Recipient = { email: string; first: string; last: string }
export type TopGroup = 'monthly' | 'client' | 'vendor'
export const monthlyGroups: {key:TopGroup; label:string}[]
export function priorityCount(contacts: (Role & { id: string })[], group: TopGroup): number
export function isTopTag(t: string): boolean
export function isTop(c: Role, role: 'client' | 'vendor'): boolean
export function matchesMonthly(c: Role, group: TopGroup | ''): boolean
export function matchesRoles(c: Role, client: boolean, vendor: boolean): boolean
export function topPatch(c: Role & { relationship: Relationship }, role: 'client' | 'vendor'): {tags:string[]}
export function availableAddresses(contacts: Person[], suppressed?: string[]): Map<string, string[]>
export function outreachAddresses(contacts: Person[], available?: Map<string, string[]>): Map<string, string[]>
export function recipientRows(filtered: Person[], available: Map<string, string[]>): Recipient[]
export function copyList(rows: Recipient[]): string
export function contactCsv(rows: Recipient[]): string
export function downloadContacts(rows: Recipient[]): void
export const exportHelp: string
export const outreachHelp: string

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
