import type { ConnectionFormData, ValidationError } from '../ConnectionFormTypes'
import { FieldWithError } from '../components/FieldWithError'

interface OptionsTabProps {
  data: ConnectionFormData
  errors: ValidationError[]
  onChange: (updates: Partial<ConnectionFormData>) => void
  showAdvanced?: boolean
}

const compressors = [
  ['snappy', 'Snappy'],
  ['zlib', 'Zlib'],
  ['zstd', 'Zstandard'],
]

export function OptionsTab({ data, errors, onChange, showAdvanced }: OptionsTabProps) {
  const poolSizes = [10, 25, 50, 100, 200]
  function toggleCompressor(value: string) {
    const current = data.compressors
    onChange({ compressors: current.includes(value) ? current.filter(item => item !== value) : [...current, value] })
  }
  return (
    <div className="connection-stack">
      <section>
        <h3 className="font-semibold mb-2">Connection Pool</h3>
        <div className={showAdvanced ? 'connection-grid three' : 'connection-grid'}>
          <FieldWithError field="maxPoolSize" label="Max Pool Size" errors={errors}>
            <select className="input" value={data.maxPoolSize}
              onChange={event => onChange({ maxPoolSize: Number(event.target.value) })}>
              {!poolSizes.includes(data.maxPoolSize) && <option value={data.maxPoolSize}>{data.maxPoolSize}</option>}
              {poolSizes.map(size => <option value={size} key={size}>{size}{size === 100 && ' (default)'}</option>)}
            </select>
          </FieldWithError>
          <FieldWithError field="readPreference" label="Read Preference">
            <select className="input" value={data.readPreference}
              onChange={event => onChange({ readPreference: event.target.value as ConnectionFormData['readPreference'] })}>
              <option value="primary">Primary (default)</option>
              <option value="primaryPreferred">Primary Preferred</option>
              <option value="secondary">Secondary</option>
              <option value="secondaryPreferred">Secondary Preferred</option>
              <option value="nearest">Nearest</option>
            </select>
          </FieldWithError>
          {showAdvanced && (
            <FieldWithError field="appName" label="Application Name">
              <input className="input" value={data.appName} onChange={event => onChange({ appName: event.target.value })}
                placeholder="mongopal" />
            </FieldWithError>
          )}
        </div>
      </section>
      <section className="connection-options">
        <h3 className="font-semibold">Write Operations</h3>
        {showAdvanced && (
          <div className="connection-grid three">
            <FieldWithError field="writeConcernW" label="Write Concern (w)" helpText="Acknowledgments required.">
              <input className="input" value={data.writeConcernW ?? ''} onChange={event => onChange({ writeConcernW: event.target.value || 1 })}
                placeholder="1, majority, or number" />
            </FieldWithError>
            <FieldWithError field="writeConcernJ" label="Journal (j)" helpText="Wait for the journal commit.">
              <select className="input" value={String(data.writeConcernJ)}
                onChange={event => onChange({ writeConcernJ: event.target.value === 'true' })}>
                <option value="false">False</option>
                <option value="true">True</option>
              </select>
            </FieldWithError>
            <FieldWithError field="writeConcernWTimeout" label="Timeout (ms)" errors={errors} helpText="Write concern timeout.">
              <input className="input" type="number" min={0} value={data.writeConcernWTimeout ?? 0}
                onChange={event => onChange({ writeConcernWTimeout: Number(event.target.value) })} />
            </FieldWithError>
          </div>
        )}
        <label className="connection-check">
          <input type="checkbox" checked={data.retryWrites} onChange={event => onChange({ retryWrites: event.target.checked })} />
          Retry writes on network errors (recommended)
        </label>
      </section>
      {showAdvanced && (
        <fieldset>
          <legend className="font-semibold mb-2">Compressors</legend>
          <div className="connection-section connection-compressors">
            {compressors.map(([value, label]) => (
              <label key={value} className="connection-check">
                <input type="checkbox" checked={data.compressors.includes(value)} onChange={() => toggleCompressor(value)} />
                {label}
              </label>
            ))}
          </div>
          <p className="text-xs text-text-muted mt-1">
            {data.compressors.length ? `Preference order · ${data.compressors.join(' → ')}` : 'Select compression algorithms in order of preference.'}
          </p>
        </fieldset>
      )}
    </div>
  )
}
