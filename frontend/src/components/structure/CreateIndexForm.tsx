import { useId, useRef, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, ListPlus, Plus, Trash2, X } from 'lucide-react'
import type { CreateIndexOptions } from '../IndexView'

interface IndexKey {
  id: number
  field: string
  direction: 1 | -1
}

interface Props {
  target: string
  creating: boolean
  error?: string
  onSubmit: (keys: Record<string, number>, options: CreateIndexOptions) => void
  onCancel: () => void
}

export default function CreateIndexForm({ target, creating, error, onSubmit, onCancel }: Props) {
  const heading = useId()
  const description = useId()
  const nextKey = useRef(1)
  const [keys, setKeys] = useState<IndexKey[]>([{ id: 0, field: '', direction: 1 }])
  const [options, setOptions] = useState({ unique: false, sparse: false, background: true })
  const [name, setName] = useState('')
  const [ttl, setTTL] = useState('')
  const seconds = Number(ttl)
  const fields = keys.map((key) => key.field)
  const duplicate = fields.find((field, i) => field && fields.indexOf(field) !== i)
  const validation = duplicate
    ? `Field “${duplicate}” appears more than once.`
    : !Number.isInteger(seconds) || seconds < 0 || seconds > 2147483647
      ? 'Use a whole number of seconds from 0 to 2,147,483,647.'
      : seconds > 0 && fields.length > 1
        ? 'TTL requires a single date field.'
        : ''
  const valid = !validation && fields.every((field) => field.trim() && !field.includes('\0'))

  function update(id: number, value: Partial<IndexKey>) {
    setKeys(keys.map((key) => (key.id === id ? { ...key, ...value } : key)))
  }

  function move(index: number, offset: number) {
    const next = [...keys]
    const [key] = next.splice(index, 1)
    next.splice(index + offset, 0, key)
    setKeys(next)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid || creating) return
    // Object keys with numeric names are reordered by JS. Keep a separate
    // sequence for the BSON document and define own properties safely.
    onSubmit(Object.fromEntries(keys.map((key) => [key.field, key.direction])), {
      ...options,
      keyOrder: fields,
      name,
      expireAfterSeconds: seconds,
    })
  }

  return (
    <form
      className="structure-panel index-form"
      aria-labelledby={heading}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented && !creating) {
          event.preventDefault()
          onCancel()
        }
      }}
    >
      <header className="dialog-header">
        <span className="dialog-mark">
          <ListPlus size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="dialog-title" id={heading}>
            Create index
          </h2>
          <p className="text-xs text-text-muted truncate select-text" title={target}>
            {target}
          </p>
        </div>
        <button
          type="button"
          className="icon-btn structure-icon"
          aria-label="Close form"
          disabled={creating}
          onClick={onCancel}
        >
          <X size={16} />
        </button>
      </header>
      <div className="index-form-scroll">
        <fieldset className="index-form-fields" disabled={creating}>
          <legend className="sr-only">Index Keys</legend>
          <div className="index-key-list">
            <div className="index-key text-text-muted text-xs" aria-hidden="true">
              <span>Field</span>
              <span>Direction</span>
            </div>
            {keys.map((key, index) => (
              <div key={key.id} className="index-key">
                <input
                  className="input font-mono"
                  aria-label={`Field ${index + 1}`}
                  type="text"
                  placeholder="field.path"
                  autoFocus
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={key.field}
                  onChange={(event) => update(key.id, { field: event.target.value })}
                />
                <select
                  className="input"
                  aria-label={`Direction ${index + 1}`}
                  value={key.direction}
                  onChange={(event) =>
                    update(key.id, { direction: event.target.value === '1' ? 1 : -1 })
                  }
                >
                  <option value={1}>Ascending (1)</option>
                  <option value={-1}>Descending (-1)</option>
                </select>
                {keys.length > 1 && (
                  <div className="index-key-actions">
                    <span className="text-xs text-text-muted">Key {index + 1}</span>
                    <button
                      type="button"
                      className="icon-btn structure-icon"
                      aria-label={`Move key ${index + 1} up`}
                      title="Move key up"
                      disabled={!index}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn structure-icon"
                      aria-label={`Move key ${index + 1} down`}
                      title="Move key down"
                      disabled={index === keys.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn structure-icon danger"
                      aria-label={`Remove key ${index + 1}`}
                      title="Remove key"
                      onClick={() => setKeys(keys.filter((item) => item.id !== key.id))}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>
            ))}
            <button
              type="button"
              className="btn btn-secondary w-full"
              onClick={() => setKeys([...keys, { id: nextKey.current++, field: '', direction: 1 }])}
            >
              <Plus size={15} />
              Add key
            </button>
          </div>

          <label className="block">
            Index Name <span className="text-text-muted">(optional)</span>
            <input
              className="input font-mono mt-1"
              type="text"
              placeholder="Auto-generated if empty"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
            />
          </label>
          <div className="index-options">
            {(['unique', 'sparse', 'background'] as const).map((option) => (
              <label key={option}>
                {option[0].toUpperCase() + option.slice(1)}
                <input
                  type="checkbox"
                  checked={options[option]}
                  onChange={(event) => setOptions({ ...options, [option]: event.target.checked })}
                />
              </label>
            ))}
          </div>
          <div>
            <label className="flex gap-3 items-center justify-between">
              <span>TTL (seconds)</span>
              <input
                className="input"
                type="number"
                aria-describedby={description}
                placeholder="0 = disabled"
                min="0"
                step="1"
                max="2147483647"
                autoComplete="off"
                value={ttl}
                onChange={(event) => setTTL(event.target.value)}
              />
            </label>
            <p
              id={description}
              className={`text-xs mt-1.5 ${seconds > 0 ? 'text-warning' : 'text-text-muted'}`}
            >
              {seconds > 0
                ? 'MongoDB deletes expired documents automatically, including existing documents past the cutoff.'
                : 'MongoDB deletes documents this many seconds after the indexed date. Leave blank or enter 0 to disable expiry.'}
            </p>
          </div>
        </fieldset>
      </div>
      {(error || validation) && (
        <p role="alert" tabIndex={0} className="index-form-error select-text">
          {validation || error}
        </p>
      )}
      <footer className="dialog-footer">
        <button type="button" className="btn btn-secondary" disabled={creating} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={!valid || creating}>
          {creating ? 'Creating…' : 'Create Index'}
        </button>
      </footer>
    </form>
  )
}
