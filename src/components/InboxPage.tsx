import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  keepOnError,
  loadInbox,
  mailErrorText,
  mailTime,
  markThreadRead as apiMarkThreadRead,
  peekInbox,
  type InboxData,
  type InboxThread,
} from '../api'

// One inbox for the whole pipeline: every thread that touches a contact on an
// active project, newest first. Mail unrelated to the pipeline is filtered out.
// Unread threads are highlighted; the composer stays in each project's tab.

const ME = 'michael@michaelbloemeke.com'

type Props = {
  onOpenProject: (projectId: string) => void
  onThreadRead: (projectId: string, count: number) => void
}

export function InboxPage({ onOpenProject, onThreadRead }: Props) {
  // Shown at once (2026-12-11): the copy from the last visit this session, or else the server's saved
  // copy (built in the background when the app starts). The fresh one replaces it when it arrives.
  const [data, setData] = useState<InboxData | null>(() => peekInbox())
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [checking, setChecking] = useState(true) // the page always opens by checking Gmail
  const alive = useRef(true)

  const refresh = () => {
    setChecking(true)
    return loadInbox()
      .then((d) => {
        if (!alive.current) return
        setData((prev) => keepOnError(prev, d))
        setError(null)
      })
      .catch((e) => {
        if (alive.current && !peekInbox()) setError(String(e?.message || e))
      })
      .finally(() => alive.current && setChecking(false))
  }

  useEffect(() => {
    alive.current = true
    const first = peekInbox()
      ? Promise.resolve()
      : loadInbox({ cached: true })
          .then((d) => alive.current && setData(d))
          .catch(() => {})
    void first.then(() => {
      if (!alive.current) return
      return loadInbox()
        .then((d) => alive.current && setData((prev) => keepOnError(prev, d)))
        .catch((e) => {
          if (alive.current && !peekInbox()) setError(String(e?.message || e))
        })
    }).finally(() => alive.current && setChecking(false))
    return () => {
      alive.current = false
    }
  }, [])

  // Clear a thread's unread highlight locally + drop its count from the badge.
  const clearThread = (threadId: string) => {
    const t = data?.threads.find((x) => x.id === threadId)
    const count = t?.unread ?? 0
    setData((d) => (d ? { ...d, threads: d.threads.map((x) => (x.id === threadId ? { ...x, unread: 0 } : x)) } : d))
    if (count > 0 && t?.project) onThreadRead(t.project.id, count)
  }

  // Open a thread in the side panel. Opening marks it read, like opening an email.
  const openRow = (t: InboxThread) => {
    setOpenId(t.id)
    if ((t.unread ?? 0) > 0 && data?.canMarkRead !== false) {
      apiMarkThreadRead(t.id)
        .then((r) => r.ok && clearThread(t.id))
        .catch(() => {})
    }
  }

  if (error) {
    return <p className="px-8 pt-10 text-center text-[13px] text-muted">{error}</p>
  }
  if (!data) {
    return <p className="animate-pulse px-8 pt-10 text-center text-[13px] text-faint">Loading inbox…</p>
  }

  const unreadTotal = data.threads.reduce((n, t) => n + (t.unread ?? 0), 0)
  const openThread = openId ? data.threads.find((t) => t.id === openId) ?? null : null

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35 }}
      className="board-scroll h-full overflow-y-auto px-8 pb-12"
    >
      {!data.connected && (
        <div className="mb-4 flex items-start justify-between gap-4 rounded-xl border border-brass-dim/40 bg-surface-2/60 px-4 py-3">
          <p className="text-[12.5px] leading-relaxed text-muted">
            <span className="font-semibold text-parchment">Showing sample mail.</span> Connect Gmail to load real
            conversations across your active projects.
          </p>
          <a
            href="/api/gmail/auth"
            className="shrink-0 self-center rounded-lg border border-brass-dim/60 bg-gradient-to-b from-surface-3 to-surface px-3 py-1.5 text-[12px] font-semibold text-brass-bright transition-all hover:border-brass"
          >
            Connect Gmail
          </a>
        </div>
      )}

      {data.connected && data.canMarkRead === false && (
        <div className="mb-4 flex items-start justify-between gap-4 rounded-xl border border-brass-dim/40 bg-surface-2/60 px-4 py-3">
          <p className="text-[12.5px] leading-relaxed text-muted">
            <span className="font-semibold text-parchment">Reconnect Gmail</span> to enable marking messages as read
            from the CRM (a one-time permission update).
          </p>
          <a
            href="/api/gmail/auth"
            className="shrink-0 self-center rounded-lg border border-brass-dim/60 bg-gradient-to-b from-surface-3 to-surface px-3 py-1.5 text-[12px] font-semibold text-brass-bright transition-all hover:border-brass"
          >
            Reconnect Gmail
          </a>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-[#dfe3e8] bg-[#f5f7f9] shadow-[0_24px_60px_-34px_rgba(0,0,0,0.17)]">
        <div className="flex items-center justify-between gap-4 border-b border-[#dfe3e8] bg-white px-5 py-3">
          <div>
            <p className="text-[13px] font-semibold text-[#14171b]">Pipeline inbox</p>
            <p className="text-[11.5px] text-[#545b64]">Conversations with contacts on your active projects</p>
          </div>
          <span className="shrink-0 text-[11.5px] tabular-nums text-[#858d97]">
            {checking && <span className="mr-2 italic text-[#14171b]">Checking for new mail…</span>}
            {data.threads.length} {data.threads.length === 1 ? 'thread' : 'threads'}
            {unreadTotal > 0 ? ` · ${unreadTotal} unread` : ''}
          </span>
        </div>

        {data.error && (
          <p className="px-5 py-3 text-[12.5px] text-[#14171b]">
            {mailErrorText(data.error)}
            {data.stale && data.asOf ? ` Showing mail as of ${mailTime(data.asOf)}.` : ''}{' '}
            <button type="button" onClick={() => void refresh()} className="font-semibold text-[#1a4fd0] hover:underline">
              Try again
            </button>
          </p>
        )}

        {data.threads.length === 0 ? (
          <p className="mx-auto max-w-md px-5 py-14 text-center text-[13px] leading-relaxed text-[#858d97]">
            No conversations found with any active project's contacts yet.
          </p>
        ) : (
          <div className="space-y-2.5 p-4">
            {data.threads.map((t) => (
              <InboxRow
                key={t.id}
                thread={t}
                canMarkRead={data.canMarkRead !== false}
                onRead={() => clearThread(t.id)}
                onOpen={() => openRow(t)}
                onOpenProject={onOpenProject}
              />
            ))}
          </div>
        )}
      </div>

      <InboxThreadDrawer
        thread={openThread}
        onClose={() => setOpenId(null)}
        onOpenProject={(id) => {
          setOpenId(null)
          onOpenProject(id)
        }}
      />
    </motion.div>
  )
}

// Reading pane: clicking an inbox row opens the thread in a right-side panel (a
// light "email window"). Read-only; replying still happens inside the project.
function InboxThreadDrawer({
  thread,
  onClose,
  onOpenProject,
}: {
  thread: InboxThread | null
  onClose: () => void
  onOpenProject: (projectId: string) => void
}) {
  useEffect(() => {
    if (!thread) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [thread, onClose])

  return (
    <AnimatePresence>
      {thread && (
        <motion.div
          className="fixed inset-0 z-[60] flex justify-end"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
          <motion.aside
            className="board-scroll relative flex h-full w-[560px] max-w-[94vw] flex-col overflow-y-auto border-l border-[#dfe3e8] bg-[#f5f7f9] shadow-[-30px_0_60px_-30px_rgba(0,0,0,0.18)]"
            initial={{ x: 40, opacity: 0.4 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[#dfe3e8] bg-white px-5 py-3.5">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold text-[#14171b]">{thread.subject}</p>
                {thread.project && (
                  <button
                    type="button"
                    onClick={() => onOpenProject(thread.project!.id)}
                    className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#c3d6f8] bg-[#eaf0fd] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#545b64] transition-colors hover:bg-[#dbe6fb]"
                    title="Open project"
                  >
                    {thread.project.client}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="shrink-0 rounded-lg border border-[#d1d7de] bg-white p-1.5 text-[#545b64] transition-colors hover:bg-[#f7f9fb]"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            <div className="flex-1 space-y-2.5 px-4 py-4">
              {thread.messages.map((m, i) => {
                const mine = m.from === ME
                // Unsent Gmail draft: never dress it up as a sent message (see crm-gmail.mjs).
                if (m.isDraft) {
                  return (
                    <div key={i} className="rounded-lg border border-dashed border-[#a9c2f6] bg-[#f4f8fe] p-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="font-semibold text-[#545b64]">Unsent draft</span>
                        <span className="shrink-0 font-medium text-[#545b64]">Not sent</span>
                      </div>
                      <p className="whitespace-pre-line text-[13px] leading-relaxed text-[#4a5058]">{m.body}</p>
                      <p className="mt-2 text-[11px] text-[#545b64]">Open the project to edit or send this draft. It opens in the reply box.</p>
                    </div>
                  )
                }
                return (
                  <div
                    key={i}
                    className={['rounded-lg border p-3', mine ? 'border-[#cfe0f5] bg-[#eef4fc]' : 'border-[#e4e8ec] bg-white'].join(' ')}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
                      <span className={mine ? 'font-semibold text-[#2c5a9e]' : 'font-semibold text-[#14171b]'}>
                        {mine ? 'Michael Bloemeke' : m.fromName}
                      </span>
                      <span className="shrink-0 tabular-nums text-[#858d97]">{m.date}</span>
                    </div>
                    <p className="whitespace-pre-line text-[13px] leading-relaxed text-[#1f2429]">{m.body}</p>
                  </div>
                )
              })}
            </div>

            {thread.project && (
              <div className="sticky bottom-0 border-t border-[#eaedf1] bg-[#f5f7f9] px-4 py-3">
                <button
                  type="button"
                  onClick={() => onOpenProject(thread.project!.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d1d7de] bg-white px-3 py-1.5 text-[12px] font-medium text-[#3f454c] transition-colors hover:bg-[#f7f9fb]"
                >
                  Open {thread.project.client} to reply
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </button>
              </div>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function InboxRow({
  thread,
  canMarkRead,
  onRead,
  open = false,
  onToggle,
  onOpen,
  onOpenProject,
}: {
  thread: InboxThread
  canMarkRead: boolean
  onRead: () => void
  // Inline-expand mode (UnreadMailModal): open + onToggle, expands the thread below.
  open?: boolean
  onToggle?: () => void
  // Side-panel mode (Inbox page): onOpen opens the thread in a drawer; no inline expand.
  onOpen?: () => void
  onOpenProject: (projectId: string) => void
}) {
  const [marking, setMarking] = useState(false)
  const unread = thread.unread ?? 0
  // Preview the last SENT message, never an unsent draft.
  const sentMsgs = thread.messages.filter((m) => !m.isDraft)
  const last = sentMsgs[sentMsgs.length - 1]
  const who = last ? (last.from === ME ? 'You' : last.fromName.split(' ')[0]) : ''
  const preview = last ? `${who}: ${last.body.replace(/\s+/g, ' ').trim()}` : 'Nothing sent yet.'
  // Newest message on top, first message at the bottom (inline-expand mode).
  const ordered = [...thread.messages].reverse()
  const act = onOpen ?? onToggle ?? (() => {})

  const doMarkRead = async () => {
    setMarking(true)
    try {
      const r = await apiMarkThreadRead(thread.id)
      if (r.ok) onRead()
    } finally {
      setMarking(false)
    }
  }

  return (
    <div
      className={[
        'overflow-hidden rounded-xl border',
        unread > 0 ? 'border-[#e0c386] bg-[#fcf6ea]' : 'border-[#dfe3e8] bg-white',
      ].join(' ')}
    >
      <div className="flex w-full items-center gap-2 px-4 py-3">
        <button type="button" onClick={act} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {unread > 0 && <span className="h-2 w-2 shrink-0 self-start mt-1 rounded-full bg-[#2563eb]" title={`${unread} unread`} />}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className={['truncate text-[14px]', unread > 0 ? 'font-bold text-[#17130d]' : 'font-semibold text-[#14171b]'].join(' ')}>
                {thread.subject}
              </p>
              {thread.project && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenProject(thread.project!.id)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      onOpenProject(thread.project!.id)
                    }
                  }}
                  className="shrink-0 rounded-full border border-[#c3d6f8] bg-[#eaf0fd] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#545b64] transition-colors hover:bg-[#dbe6fb]"
                  title="Open project"
                >
                  {thread.project.client}
                </span>
              )}
              {unread > 0 && (
                <span className="shrink-0 rounded-full bg-[#2563eb] px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                  {unread} new
                </span>
              )}
            </div>
            <p className={['mt-0.5 truncate text-[12px]', unread > 0 ? 'text-[#3b4148]' : 'text-[#545b64]'].join(' ')}>
              {preview}
            </p>
          </div>
        </button>

        {unread > 0 && canMarkRead && (
          <button
            type="button"
            onClick={doMarkRead}
            disabled={marking}
            title="Mark as read"
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#d1d7de] bg-white px-2 py-1 text-[10.5px] font-medium text-[#545b64] transition-colors hover:bg-[#f7f9fb] disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6L9 17l-5-5" />
            </svg>
            {marking ? '…' : 'Mark read'}
          </button>
        )}

        <span className="shrink-0 text-[11px] tabular-nums text-[#858d97]">{thread.lastDate}</span>
        <button type="button" onClick={act} aria-label={onOpen ? 'Open' : open ? 'Collapse' : 'Expand'} className="shrink-0">
          <svg
            viewBox="0 0 24 24"
            className={['h-4 w-4 text-[#949ba4] transition-transform', !onOpen && open ? 'rotate-180' : ''].join(' ')}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={onOpen ? 'M9 6l6 6-6 6' : 'M6 9l6 6 6-6'} />
          </svg>
        </button>
      </div>

      {open && (
        <div className="border-t border-[#eaedf1] bg-[#fafbfc] px-4 pb-4 pt-3">
          <div className="space-y-2.5">
            {ordered.map((m, i) => {
              const mine = m.from === ME
              return (
                <div
                  key={i}
                  className={['rounded-lg border p-3', mine ? 'border-[#cfe0f5] bg-[#eef4fc]' : 'border-[#e4e8ec] bg-white'].join(' ')}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
                    <span className={mine ? 'font-semibold text-[#2c5a9e]' : 'font-semibold text-[#14171b]'}>
                      {mine ? 'Michael Bloemeke' : m.fromName}
                    </span>
                    <span className="shrink-0 tabular-nums text-[#858d97]">{m.date}</span>
                  </div>
                  <p className="whitespace-pre-line text-[13px] leading-relaxed text-[#1f2429]">{m.body}</p>
                </div>
              )
            })}
          </div>
          {thread.project && (
            <button
              type="button"
              onClick={() => onOpenProject(thread.project!.id)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#d1d7de] bg-white px-3 py-1.5 text-[12px] font-medium text-[#3f454c] transition-colors hover:bg-[#f7f9fb]"
            >
              Open {thread.project.client} to reply
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
