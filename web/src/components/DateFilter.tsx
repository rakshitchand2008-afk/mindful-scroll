import type { RangeKey } from '../lib/types'

const options: { id: RangeKey; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'custom', label: 'Custom' },
]

export function DateFilter({
  value,
  custom,
  onChange,
  onCustom,
}: {
  value: RangeKey
  custom: { start: string; end: string }
  onChange: (value: RangeKey) => void
  onCustom: (custom: { start: string; end: string }) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onChange(option.id)}
          className={`rounded-full px-3 py-1.5 text-sm ${value === option.id ? 'bg-navy text-paper-2' : 'border border-line bg-paper-2 text-navy'}`}
        >
          {option.label}
        </button>
      ))}
      {value === 'custom' ? (
        <div className="flex flex-wrap gap-2">
          <input className="rounded-xl border border-line bg-paper-2 px-2 py-1 text-sm" type="date" value={custom.start} onChange={(event) => onCustom({ ...custom, start: event.target.value })} />
          <input className="rounded-xl border border-line bg-paper-2 px-2 py-1 text-sm" type="date" value={custom.end} onChange={(event) => onCustom({ ...custom, end: event.target.value })} />
        </div>
      ) : null}
    </div>
  )
}
