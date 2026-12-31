import { Check, LockKeyhole, Server } from 'lucide-react'
import type { Folder } from '../../contexts/ConnectionContext'
import type { ConnectionFormData, ValidationError } from '../ConnectionFormTypes'
import { ConnectionIdentityFields } from './ConnectionTab'

interface AppearanceTabProps {
  data: ConnectionFormData
  errors: ValidationError[]
  folders: Folder[]
  initialColor?: string
  onChange: (updates: Partial<ConnectionFormData>) => void
}

const colors = [
  ['#4CC38A', 'Green'], ['#3B82F6', 'Blue'], ['#8B5CF6', 'Purple'], ['#EC4899', 'Pink'],
  ['#F59E0B', 'Amber'], ['#EF4444', 'Red'], ['#10B981', 'Emerald'], ['#6366F1', 'Indigo'], ['#64748B', 'Slate'],
]

export function AppearanceTab(props: AppearanceTabProps) {
  const { data, initialColor, onChange } = props
  const selected = data.color.toUpperCase()
  const original = initialColor?.toUpperCase()
  const palette = original && !colors.some(([value]) => value === original)
    ? [[original, original], ...colors] : colors
  return (
    <div className="connection-stack">
      <ConnectionIdentityFields {...props} />
      <fieldset>
        <legend className="font-semibold mb-2">Connection Color</legend>
        <div className="connection-palette">
          {palette.map(([value, label]) => (
            <button key={value} title={label} aria-label={label} aria-pressed={selected === value}
              onClick={() => onChange({ color: value })} style={{ backgroundColor: value }}>
              {selected === value && <Check size={15} />}
            </button>
          ))}
          <span className="text-text-muted">{palette.find(([value]) => value === selected)?.[1] || data.color}</span>
        </div>
      </fieldset>
      <section className="connection-section connection-preview">
        <h3>Preview</h3>
        <div>
          <span className="connection-swatch" style={{ backgroundColor: data.color }} />
          <Server size={16} className="text-text-muted" />
          <strong className="truncate flex-1" title={data.name}>{data.name || 'Connection Name'}</strong>
          {data.readOnly && <span className="connection-access"><LockKeyhole size={13} />Read-only</span>}
        </div>
      </section>
      <label className="connection-check">
        <input type="checkbox" id="readOnly" checked={data.readOnly} onChange={event => onChange({ readOnly: event.target.checked })} />
        <span>Read-Only Mode<span className="block text-xs text-text-muted">Prevents writes, updates and deletes on this connection.</span></span>
      </label>
    </div>
  )
}
