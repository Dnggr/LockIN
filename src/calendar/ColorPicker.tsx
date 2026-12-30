import { COLOR_IDS, COLORS, type ColorId } from './colors'

export function ColorPicker({ value, onChange, own }: { value: ColorId | null; onChange(c: ColorId | null): void; /** Offers "the calendar's color". */ own?: ColorId }) {
  const dot = (id: ColorId | null, hex: string, label: string) => (
    <button key={label} type="button" aria-label={label} title={label} aria-pressed={value === id} onClick={() => onChange(id)} style={{ backgroundColor: hex, color: '#fff' }} className={`h-7 w-7 rounded-full text-xs ${value === id ? 'ring-2 ring-neutral-900 ring-offset-2 ring-offset-white dark:ring-white dark:ring-offset-neutral-900' : ''}`}>
      {id === null ? 'A' : ''}
    </button>
  )
  return (
    <div role="group" aria-label="Color" className="flex flex-wrap gap-2">
      {own && dot(null, COLORS[own].hex, "The calendar's color")}
      {COLOR_IDS.map((id) => dot(id, COLORS[id].hex, COLORS[id].label))}
    </div>
  )
}
