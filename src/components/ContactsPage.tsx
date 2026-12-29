import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import type { Project } from '../pipeline'
import {
  addContact as apiAdd,
  deleteContact as apiDelete,
  loadConfig,
  loadContacts,
  loadLinks,
  saveConfig,
  updateContact as apiUpdate,
  type Contact,
  type ProjectLinks,
} from '../api'
import {
  matchesRelationship, matchesRoles, outreachAddresses, roleLabel, isVendorTag,
  isTopTag, matchesMonthly, priorityCount, monthlyGroups, type TopGroup, availableAddresses,
  recipientRows, exportHelp, outreachHelp, copyList, downloadContacts,
} from '../../mobile/contact-core.js'
import { type ContactFilter, linkedProjectsFor, REL_COLOR, REL_FILTER_VALUES } from '../contacts'
import { phoneDigits } from '../phone'
import { ContactDetail } from './ContactDetail'
import { ContactChip, RoleButtons } from './ContactChip'

const actionClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-2 text-[13px] font-semibold text-parchment enabled:hover:border-brass enabled:hover:text-brass-bright disabled:opacity-40'
const labelClass = 'mr-1 text-[11px] font-semibold uppercase tracking-wider text-muted'
const emptyContacts: Contact[] = []

type Props = {
  projects: Project[]
  onOpenProject: (id: string) => void
  // When set (e.g. from the global search), open that contact's panel.
  openContactId?: string | null
  onContactOpened?: () => void
}

export function ContactsPage({ projects, onOpenProject, openContactId, onContactOpened }: Props) {
  const [contacts, setContacts] = useState<Contact[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [client, setClient] = useState(false)
  const [vendor, setVendor] = useState(false)
  const [group, setGroup] = useState<TopGroup | ''>('')
  const [relFilter, setRelFilter] = useState<ContactFilter>('all')
  const [suppressed, setSuppressed] = useState<string[] | null>(null)
  const [tagLibrary, setTagLibrary] = useState<string[]>([])
  const [links, setLinks] = useState<ProjectLinks>({})

  useEffect(() => {
    loadContacts()
      .then(setContacts)
      .catch(() => setContacts([]))
    loadLinks()
      .then(setLinks)
      .catch(() => {})
    loadConfig()
      .then((c) => {
        setTagLibrary(c.contactTags ?? [])
        if (Array.isArray(c.suppressedEmails)) setSuppressed(c.suppressedEmails)
      })
      .catch(() => setSuppressed(null))
  }, [])

  const list = contacts ?? emptyContacts
  // Reusable tag suggestions = the saved library plus every tag already in use.
  const knownTags = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const t of [...tagLibrary, ...list.flatMap((c) => c.tags)]) {
      const s = t.trim()
      if (!s || seen.has(s.toLowerCase())) continue
      seen.add(s.toLowerCase())
      out.push(s)
    }
    return out
  }, [tagLibrary, list])
  const registerTag = (tag: string) => {
    setTagLibrary((prev) => (prev.some((t) => t.toLowerCase() === tag.toLowerCase()) ? prev : [...prev, tag]))
    saveConfig({ contactTags: [...tagLibrary, tag] }).catch(() => {})
  }

  // Open a contact requested from outside (e.g. the global search palette).
  if (openContactId && selectedId !== openContactId) setSelectedId(openContactId)
  useEffect(() => {
    if (openContactId) onContactOpened?.()
  }, [openContactId, onContactOpened])
  const counts = useMemo(() => {
    const byCount: Record<string, number> = {}
    for (const c of list) byCount[c.id] = linkedProjectsFor(c, projects, links).length
    return byCount
  }, [list, projects, links])

  // Do not offer exports while the separate suppression list is unavailable.
  const available = useMemo(() => suppressed === null ? new Map<string, string[]>() :
    availableAddresses(list, suppressed), [list, suppressed])
  const outreach = useMemo(() => outreachAddresses(list, available), [list, available])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return list
      .filter((c) => matchesRoles(c, client, vendor) && matchesMonthly(c, group))
      .filter((c) => matchesRelationship(c, relFilter, outreach))
      .filter((c) => {
        if (!q) return true
        const hay = [c.name, c.emails.join(' '), c.phones.join(' '), c.notes, roleLabel(c), c.tags.join(' ')].join(' ').toLowerCase()
        if (hay.includes(q)) return true
        // Phone: match any digit substring, ignoring formatting.
        const qd = phoneDigits(query)
        if (qd.length >= 3 && phoneDigits(c.phones.join(' ')).includes(qd)) return true
        return false
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [list, query, client, vendor, group, relFilter, outreach])

  const rows = useMemo(() => recipientRows(filtered, available), [filtered, available])
  const hasFilters = client || vendor || group || relFilter !== 'all' || query
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 5500)
    return () => clearTimeout(timer)
  }, [notice])

  async function copyEmails() {
    if (!rows.length) return
    try {
      await navigator.clipboard.writeText(copyList(rows))
      setNotice('Copied ' + rows.length + '. Use Gmail mail merge or Bcc for privacy.')
    } catch {
      setNotice('Clipboard unavailable. Use Export CSV instead.')
    }
  }

  const selected = list.find((c) => c.id === selectedId) ?? null

  // A fast pair of role or priority taps must reach the server in order.
  const pending = useRef(Promise.resolve())
  const patch = (id: string, p: Partial<Contact>) => {
    setContacts((prev) => (prev ? prev.map((c) => (c.id === id ? { ...c, ...p } : c)) : prev))
    pending.current = pending.current.then(async () => {
      try {
        await apiUpdate({ id, ...p })
      } catch {
        setNotice('Change could not be saved. Reload to check this contact.')
        await loadContacts().then(setContacts).catch(() => {})
      }
    })
  }
  const removeContact = (id: string) => {
    setContacts((prev) => (prev ? prev.filter((c) => c.id !== id) : prev))
    setSelectedId(null)
    pending.current = pending.current.then(async () => {
      try { await apiDelete(id) } catch {
        setNotice('Could not delete this contact.')
        await loadContacts().then(setContacts).catch(() => {})
      }
    })
  }
  const newContact = async () => {
    const c = await apiAdd({ name: 'New contact', type: 'client' })
    setContacts((prev) => [...(prev ?? []), c])
    setSelectedId(c.id)
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35 }}
      className="board-scroll h-full overflow-y-auto px-8 pb-12"
    >
      <div className="mb-4 space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
            </svg>
            <input value={query} onChange={e => setQuery(e.target.value)} aria-label="Search contacts"
              type="search" placeholder="Search contacts…" className="w-full rounded-lg border border-line bg-surface-2 py-2 pr-3 pl-9 text-[13px] text-parchment focus:border-brass focus:outline-none" />
          </div>
          <button type="button" className={actionClass} disabled={!rows.length} onClick={copyEmails}>
            <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4" stroke="currentColor" fill="none" strokeWidth="1.5"><rect x="7" y="7" width="10" height="11" rx="2"/><path d="M13 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2"/></svg>
            Copy emails
          </button>
          <button type="button" className={actionClass} disabled={!rows.length}
            onClick={() => { try { downloadContacts(rows); setNotice('CSV prepared for ' + rows.length + ' addresses.') } catch { setNotice('Download failed. Try Copy emails.') } }}>
            <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4" stroke="currentColor" fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10 2v10m-4-4 4 4 4-4M3 13v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>
            Export CSV
          </button>
          <button type="button" onClick={newContact} className="rounded-lg bg-blue-700 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-blue-800">+ New contact</button>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={labelClass}>Type</span>
            <RoleButtons client={client} vendor={vendor} onClient={setClient} onVendor={setVendor} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Monthly audience">
            <span className={labelClass}>Priority</span>
            {monthlyGroups.map(({key, label}) =>
              <ContactChip key={key} label={label} active={group === key}
                count={priorityCount(list, key)}
                title={key === 'monthly' ? 'Everyone in either top group, counted once' :
                  key === 'client' ? 'Contacts with the same Client group tag share one client slot' : 'Show top vendors'}
                onClick={() => setGroup(group === key ? '' : key)} />)}
          </div>
          {hasFilters && <button className="ml-auto px-1 text-xs font-semibold text-brass-bright hover:underline" type="button"
            onClick={() => { setClient(false); setVendor(false); setGroup(''); setRelFilter('all'); setQuery('') }}>Clear filters</button>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Relationship">
          <span className={labelClass}>Relationship</span>
          {REL_FILTER_VALUES.map(r => (
            <ContactChip key={r} active={relFilter === r}
              label={r === 'all' ? 'All' : r === 'outreach' ? 'Outreach' : r ? r[0].toUpperCase() + r.slice(1) : 'Unclassified'}
              title={r === 'outreach' ? outreachHelp : r === 'all' ? 'All relationships, including Blacklist' : undefined}
              color={REL_COLOR[r]} onClick={() => setRelFilter(relFilter === r ? 'all' : r)} />
          ))}
        </div>
        {contacts && <div className="border-t border-line pt-3 text-xs text-muted">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong className="text-[13px] font-semibold text-parchment tabular-nums" aria-live="polite">
              {filtered.length} of {list.length} contacts · {rows.length} unique {rows.length === 1 ? 'email' : 'emails'}
            </strong>
            {client && vendor && <span>Both client and vendor</span>}
            {group === 'monthly' && <span>Each person appears once, including people in both groups.</span>}
            {group === 'client' && <span>{priorityCount(filtered, 'client')} client slots · People with the same Client group tag share a slot and keep their own emails.</span>}
            <span role="status" className="font-semibold text-brass-bright">{notice}</span>
          </div>
          {relFilter === 'outreach' && <p className="mt-1.5">{outreachHelp}</p>}
          <p className="mt-1.5">{suppressed === null ? 'Copy and export require the email exclusions. Reload if this message persists.' : exportHelp}</p>
        </div>}
      </div>
      {!contacts ? (
        <p className="animate-pulse text-[13px] text-faint">Loading contacts…</p>
      ) : list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-4 py-16 text-center">
          <p className="text-[13px] text-muted">No contacts yet.</p>
          <p className="mt-1 text-[12px] text-faint">
            Contacts are created automatically from your projects. Add a new project and its contact shows up here, or
            add someone manually.
          </p>
          <button
            type="button"
            onClick={newContact}
            className="mt-4 rounded-lg border border-brass-dim/60 bg-surface-3 px-4 py-2 text-[12.5px] font-semibold text-brass-bright transition-colors hover:border-brass"
          >
            + New contact
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-[12.5px] text-faint">
          No contacts match these filters.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {filtered.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedId(c.id)}
              className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/60 px-4 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-surface-3/70"
            >
              {c.relationship ? (
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: REL_COLOR[c.relationship] }} title={`Relationship: ${c.relationship}`} />
              ) : (
                <span className="h-2 w-2 shrink-0 rounded-full border border-line" title={c.type === 'client' ? 'Unclassified' : 'No client status'} />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[14px] text-parchment">{c.name}</span>
                  {c.relationship === 'blacklist' && <span className="text-xs font-medium text-parchment">No outreach</span>}
                  <span className="shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-faint">
                    {roleLabel(c)}
                  </span>
                  {matchesMonthly(c, 'monthly') && (
                    <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800" title={c.tags.filter(isTopTag).join(' + ')}>★ Monthly</span>
                  )}
                  {c.tags.filter(t => !isVendorTag(t) && !isTopTag(t)).slice(0, 2).map((t) => (
                    <span key={t} className="hidden shrink-0 rounded-full bg-surface-3 px-1.5 py-0.5 text-[9.5px] text-muted sm:inline">
                      {t}
                    </span>
                  ))}
                </div>
                <p className="mt-0.5 truncate text-[11.5px] text-faint">{(relFilter === 'outreach' ? outreach.get(c.id)?.[0] : c.emails[0]) || c.phones[0] || 'No contact info'}</p>
              </div>
              {counts[c.id] > 0 && (
                <span className="shrink-0 text-[11px] tabular-nums text-muted">
                  {counts[c.id]} {counts[c.id] === 1 ? 'project' : 'projects'}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      <ContactDetail
        contact={selected}
        linkedProjects={selected ? linkedProjectsFor(selected, projects, links) : []}
        knownTags={knownTags}
        onNewTag={registerTag}
        onChange={(p) => selected && patch(selected.id, p)}
        onDelete={() => selected && removeContact(selected.id)}
        onClose={() => setSelectedId(null)}
        onOpenProject={(id) => {
          setSelectedId(null)
          onOpenProject(id)
        }}
      />
    </motion.div>
  )
}
