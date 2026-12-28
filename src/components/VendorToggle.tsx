import { vendorHelp } from '../../mobile/contact-core.js'

export function VendorToggle({ checked, onChange, compact = false }: {
  checked: boolean
  onChange: (enabled: boolean) => void
  compact?: boolean
}) {
  return (
    <div>
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        title={vendorHelp} className="inline-flex items-center gap-2 rounded-md py-1 text-[13px] font-semibold text-parchment focus-visible:outline-2 focus-visible:outline-brass">
        <span aria-hidden className={'flex h-5 w-9 items-center rounded-full px-0.5 transition-colors ' + (checked ? 'bg-brass' : 'bg-faint')}>
          <span className={'h-4 w-4 rounded-full bg-white shadow-sm transition-transform ' + (checked ? 'translate-x-4' : '')} />
        </span>
        Vendor
      </button>
      {!compact && <p className="mt-1 text-[11px] text-faint">{vendorHelp}</p>}
    </div>
  )
}
