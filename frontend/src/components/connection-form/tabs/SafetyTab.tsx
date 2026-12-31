import { LockKeyhole, ShieldCheck } from 'lucide-react'
import type { ConnectionFormData, ValidationError } from '../ConnectionFormTypes'

interface SafetyTabProps {
  data: ConnectionFormData
  errors: ValidationError[]
  onChange: (updates: Partial<ConnectionFormData>) => void
}

export function SafetyTab({ data, errors, onChange }: SafetyTabProps) {
  const AccessIcon = data.readOnly ? LockKeyhole : ShieldCheck
  const error = errors.find(issue => issue.field === 'destructiveDelay')
  return (
    <div className="connection-stack">
      <div className="connection-section">
        <div className="connection-permissions">
          <AccessIcon size={17} className={data.readOnly ? 'text-warning' : 'text-primary'} />
          <div className="flex-1">
            <label htmlFor="connection-access" className="font-semibold">Connection access</label>
            <p className="text-xs text-text-muted">
              {data.readOnly ? 'MongoPal blocks writes, updates and deletes.' : 'Writes depend on your MongoDB permissions.'}
            </p>
          </div>
          <select className="input" id="connection-access" value={data.readOnly ? 'read' : 'write'}
            onChange={event => onChange({ readOnly: event.target.value === 'read' })}>
            <option value="write">Read and write</option>
            <option value="read">Read-only</option>
          </select>
        </div>
      </div>
      <section className="connection-stack">
        <h3 className="font-semibold">Destructive Operation Safety</h3>
        <div className="connection-field">
          <label htmlFor="field-destructiveDelay">Delay Before Destructive Operations</label>
          <div className="flex items-center gap-4">
            <input type="range" min={0} max={10} value={data.destructiveDelay} className="flex-1"
              id="field-destructiveDelay" aria-valuetext={`${data.destructiveDelay} seconds`}
              onChange={event => onChange({ destructiveDelay: Number(event.target.value) })} />
            <output className="connection-seconds" htmlFor="field-destructiveDelay">{data.destructiveDelay}s</output>
          </div>
          <p className={error ? 'text-error' : 'text-text-muted'}>
            {error?.message || 'Set a countdown of up to 10 seconds before confirming a drop or delete.'}
          </p>
        </div>
        <label className="connection-check">
          <input type="checkbox" id="requireDeleteConfirmation" checked={data.requireDeleteConfirmation}
            onChange={event => onChange({ requireDeleteConfirmation: event.target.checked })} />
          <span>
            Require typing "DELETE" to confirm destructive operations
            <span className="text-xs text-text-muted block mt-1">Both safeguards apply when dropping databases or collections, clearing collections, or deleting one or more documents on this connection.</span>
          </span>
        </label>
      </section>
    </div>
  )
}
