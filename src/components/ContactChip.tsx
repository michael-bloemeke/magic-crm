import { vendorHelp } from '../../mobile/contact-core.js'

type ChipProps = {
  active: boolean
  label: string
  color?: string
  count?: number
  title?: string
  disabled?: boolean
  onClick: () => void
}

export function ContactChip({active, label, color, count, title, disabled, onClick}: ChipProps) {
  return (
    <button type="button" aria-pressed={active} disabled={disabled} onClick={onClick} title={title}
      className={'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:opacity-50 ' +
        (active ? 'border-blue-700 bg-blue-700 text-white shadow-sm' :
          'border-line-strong bg-surface text-muted enabled:hover:border-brass enabled:hover:text-brass-bright')}>
      {active ? <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none">
        <path d="m3 8 3.25 3.25L13 4.75" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
      </svg> : color ? <span className="h-2 w-2 rounded-full" style={{backgroundColor:color}} /> : null}
      {label}
      {count !== undefined && <span className={'tabular-nums ' + (active ? 'text-white' : 'text-muted')}>{count}</span>}
    </button>
  )
}

export function RoleButtons({client, vendor, onClient, onVendor}: {
  client: boolean
  vendor: boolean
  onClient: (on:boolean) => void
  onVendor: (on:boolean) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Contact type">
      <ContactChip label="Client" active={client} onClick={() => onClient(!client)} />
      <ContactChip label="Vendor" active={vendor} onClick={() => onVendor(!vendor)} title={vendorHelp} />
    </div>
  )
}
