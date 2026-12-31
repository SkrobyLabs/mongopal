import type { ChangeEvent, ReactNode } from 'react'
import { ChevronRight, Database, Layers, type LucideIcon } from 'lucide-react'

export function SelectActions({
  count, selectAll, deselectAll,
}: { count: ReactNode, selectAll: () => void, deselectAll: () => void }) {
  return (
    <div className="transfer-actions">
      <span className="transfer-caption mr-auto">{count}</span>
      <button onClick={selectAll}>Select All</button>
      <button onClick={deselectAll}>Deselect All</button>
    </div>
  )
}

interface DatabaseRowProps {
  name: string
  status: 'checked' | 'unchecked' | 'indeterminate'
  expanded: boolean
  onToggle: () => void
  onExpand: () => void
  metadata: ReactNode
  children: ReactNode
  disabled?: boolean
}

export function DatabaseRow({ name, status, expanded, onToggle, onExpand, metadata, children, disabled }: DatabaseRowProps) {
  return (
    <div>
      <div className="transfer-choice flex items-center">
        <button
          className="icon-btn"
          onClick={onExpand}
          aria-expanded={expanded}
          aria-label={(expanded ? 'Collapse ' : 'Expand ') + name}
        >
          <ChevronRight size={14} className={expanded ? 'transition-transform rotate-90' : 'transition-transform'} />
        </button>
        <input
          type="checkbox"
          aria-label={name}
          disabled={disabled}
          checked={status === 'checked'}
          ref={node => { if (node) node.indeterminate = status === 'indeterminate' }}
          onChange={onToggle}
        />
        <button className="transfer-row-name" onClick={onExpand} title={name} aria-expanded={expanded}>
          <Database size={15} />
          <span className="truncate">{name}</span>
        </button>
        <div className="transfer-caption">{metadata}</div>
      </div>
      {expanded && <div className="transfer-nested">{children}</div>}
    </div>
  )
}

export function CollectionRow({
  name, checked, onChange, metadata, icon: Icon = Layers,
}: {
  name: string
  checked: boolean
  onChange: (event: ChangeEvent<HTMLInputElement>) => void
  metadata?: ReactNode
  icon?: LucideIcon
}) {
  return (
    <label className="transfer-choice flex items-center">
      <input type="checkbox" aria-label={name} checked={checked} onChange={onChange} />
      <Icon size={15} />
      <span className="transfer-name flex-1" title={name}>{name}</span>
      {metadata && <span className="transfer-caption">{metadata}</span>}
    </label>
  )
}

export function ImportModeOptions({
  value, onChange, warning,
}: {
  value: 'skip' | 'override'
  onChange: (mode: 'skip' | 'override') => void
  warning: ReactNode
}) {
  return (
    <fieldset className="transfer-mode">
      <legend>Import Mode</legend>
      <div className="transfer-pair">
        <label>
          <input type="radio" name="importMode" value="skip" checked={value === 'skip'} onChange={() => onChange('skip')} />
          Keep Existing (Skip)
        </label>
        <label>
          <input type="radio" name="importMode" value="override" checked={value === 'override'} onChange={() => onChange('override')} />
          Override (Drop &amp; Replace)
        </label>
      </div>
      {value === 'skip' ? (
        <p className="transfer-caption">Skip documents with duplicate <code>_id</code> values.</p>
      ) : (
        <p className="transfer-caption text-error" role="alert">{warning}</p>
      )}
    </fieldset>
  )
}
