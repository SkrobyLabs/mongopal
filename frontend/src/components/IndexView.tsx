import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronRight,
  Clock,
  KeyRound,
  List,
  LockKeyhole,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import type { WailsAppBindings } from '../types/wails'
import { useNotification } from './NotificationContext'
import { useConnection } from './contexts/ConnectionContext'
import ConfirmDialog from './ConfirmDialog'
import { CopyButton, Disconnected, LoadError, Loading } from './structure/Controls'
import CreateIndexForm from './structure/CreateIndexForm'
import { Bytes, Metric, MetricGroup } from './structure/MetricsDialog'
import { formatBytes, useInspection } from './structure/useInspection'
import './structure/indexes.css'

export interface IndexViewProps {
  connectionId: string
  database: string
  collection: string
}

export type MongoIndex = NonNullable<Awaited<ReturnType<WailsAppBindings['ListIndexes']>>>[number]
export type CreateIndexOptions = Parameters<WailsAppBindings['CreateIndex']>[4]

function orderedKeys(index: MongoIndex) {
  const keys = new Map(Object.entries(index.keys ?? {}))
  const types = new Map(Object.entries(index.keyTypes ?? {}))
  const order = index.keyOrder?.length ? index.keyOrder : [...keys.keys()]
  return order.map((field) => {
    const direction = keys.get(field)
    const kind = types.get(field) ?? (direction === 0 ? 'text' : undefined)
    const label = kind || (direction === 1 ? 'ASC (1)' : direction === -1 ? 'DESC (-1)' : '—')
    const value = kind ?? direction ?? '—'
    return {
      field,
      value,
      label,
      description: kind || (direction === 1 ? '1 (ASC)' : direction === -1 ? '-1 (DESC)' : '—'),
    }
  })
}

function IndexRow({
  index,
  target,
  onDrop,
}: {
  index: MongoIndex
  target: string
  onDrop?: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const keys = orderedKeys(index)
  const isDefault = index.name === '_id_'
  const hasTTL = index.hasTTL || !!index.ttl
  const ttl = hasTTL ? `${index.ttl ?? 0} seconds` : 'None'
  const usage =
    index.usageAvailable || index.usageCount
      ? `${(index.usageCount ?? 0).toLocaleString()} ops`
      : 'No usage data'
  const partial = index.partialFilterExpression

  function copyDetails(): string {
    return `Index: ${index.name}
Collection: ${target}

Keys:
${keys.map((key) => `  ${key.field}: ${key.description}`).join('\n')}

Options:
  Unique: ${index.unique ? 'Yes' : 'No'}
  Sparse: ${index.sparse ? 'Yes' : 'No'}
  TTL: ${ttl}${partial ? `\n  Partial Filter: ${JSON.stringify(partial)}` : ''}

Statistics:
  Size: ${index.sizeUnavailable ? 'Unavailable' : formatBytes(index.size)}
  Usage: ${usage}${index.version ? `\n  Version: ${index.version}` : ''}`
  }

  return (
    <>
      <tr
        className="cursor-pointer"
        onClick={() => {
          if (window.getSelection()?.isCollapsed !== false) setExpanded(!expanded)
        }}
      >
        <td>
          <button
            className="structure-toggle font-mono"
            aria-expanded={expanded}
            onClick={(event) => {
              event.stopPropagation()
              setExpanded(!expanded)
            }}
          >
            <ChevronRight size={15} className={expanded ? 'rotate-90' : ''} />
            <span className="whitespace-pre-wrap">{index.name}</span>
          </button>
        </td>
        <td className="font-mono">
          <div className="index-keys">
            {keys.map((key) => (
              <span key={key.field}>
                <span className="whitespace-pre-wrap">{key.field}</span> <b>{key.value}</b>
              </span>
            ))}
            {!keys.length && '—'}
          </div>
        </td>
        <td>
          <div className="index-properties">
            {isDefault && <span>default</span>}
            {index.unique && (
              <span>
                <KeyRound size={13} />
                unique
              </span>
            )}
            {index.sparse && <span>sparse</span>}
            {partial && <span>partial</span>}
            {hasTTL && (
              <span>
                <Clock size={13} />
                TTL: {index.ttl ?? 0}s
              </span>
            )}
            {!isDefault && !index.unique && !index.sparse && !partial && !hasTTL && 'Standard'}
          </div>
        </td>
        <td>{index.sizeUnavailable ? '—' : <Bytes value={index.size} />}</td>
        <td className="cursor-default" onClick={(event) => event.stopPropagation()}>
          <div className="flex justify-end items-center gap-1">
            <CopyButton compact label="Copy index details" content={copyDetails} />
            {isDefault ? (
              <span className="index-lock" title="Default index">
                <LockKeyhole size={14} />
              </span>
            ) : (
              onDrop && (
                <button
                  className="icon-btn structure-icon danger"
                  title="Drop index"
                  aria-label={`Drop index ${index.name}`}
                  onClick={(event) => {
                    // WebKit otherwise focuses the surrounding scroll region.
                    event.currentTarget.focus({ preventScroll: true })
                    onDrop()
                  }}
                >
                  <Trash2 size={15} />
                </button>
              )
            )}
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="index-expanded">
          <td colSpan={5}>
            <div className="index-details">
              <MetricGroup title="Index Keys">
                {keys.map((key) => (
                  <Metric key={key.field} label={key.field}>
                    {key.label}
                  </Metric>
                ))}
              </MetricGroup>
              <MetricGroup title="Configuration">
                <Metric label="Unique">{index.unique ? 'Yes' : 'No'}</Metric>
                <Metric label="Sparse">{index.sparse ? 'Yes' : 'No'}</Metric>
                <Metric label="TTL">{ttl}</Metric>
              </MetricGroup>
              <MetricGroup title="Statistics">
                <Metric label="Size">
                  {index.sizeUnavailable ? 'Unavailable' : <Bytes value={index.size} />}
                </Metric>
                <Metric label="Usage">{usage}</Metric>
                {index.version !== undefined && <Metric label="Version">{index.version}</Metric>}
              </MetricGroup>
            </div>
            {partial && (
              <>
                <h4 className="eyebrow mt-3 mb-1">Partial Filter Expression</h4>
                <pre className="whitespace-pre-wrap font-mono">
                  {JSON.stringify(partial, null, 2)}
                </pre>
              </>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

export default function IndexView({ connectionId, database, collection }: IndexViewProps) {
  const { activeConnections, connectingIds, connect, getConnectionById } = useConnection()
  const { notify } = useNotification()
  const target = `${database}.${collection}`
  const connection = getConnectionById(connectionId)
  const writable = !connection?.readOnly
  const connected = activeConnections.includes(connectionId)
  const connecting = connectingIds.has(connectionId)
  const [showForm, setShowForm] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string>()
  const [dropping, setDropping] = useState(false)
  const [pendingDrop, setPendingDrop] = useState<string>()
  const toggle = useRef<HTMLButtonElement>(null)
  const load = useCallback(async () => {
    const app = window.go?.main?.App
    if (!app?.ListIndexes) throw new Error('Index list unavailable')
    return (await app.ListIndexes(connectionId, database, collection)) ?? []
  }, [connectionId, database, collection])
  const {
    result: indexes,
    loading,
    error,
    refresh,
  } = useInspection(load, 'Failed to load indexes', connected && !connecting)
  const open = writable && showForm

  // The opener is disabled while a write is pending. Restore focus only
  // after React has committed the enabled button.
  const previousOpen = useRef(false)
  useLayoutEffect(() => {
    if (previousOpen.current && !open) toggle.current?.focus()
    previousOpen.current = open
  }, [open])

  function closeForm() {
    setShowForm(false)
    setCreateError(undefined)
  }

  async function createIndex(keys: Record<string, number>, options: CreateIndexOptions) {
    if (!writable || creating) return
    setCreating(true)
    setCreateError(undefined)
    try {
      const app = window.go?.main?.App
      if (!app?.CreateIndex) throw new Error('Index creation unavailable')
      await app.CreateIndex(connectionId, database, collection, keys, options)
      notify.success('Index created successfully')
      closeForm()
      refresh()
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason)
      setCreateError(message)
      notify.error(`Failed to create index: ${message}`)
    } finally {
      setCreating(false)
    }
  }

  async function dropIndex(name: string) {
    if (!writable || name === '_id_' || dropping) return
    setDropping(true)
    try {
      const app = window.go?.main?.App
      if (!app?.DropIndex) throw new Error('Dropping indexes unavailable')
      await app.DropIndex(connectionId, database, collection, name)
      notify.success(`Index "${name}" dropped`)
      setPendingDrop(undefined)
      refresh()
    } catch (reason) {
      notify.error(
        `Failed to drop index: ${reason instanceof Error ? reason.message : String(reason)}`
      )
    } finally {
      setDropping(false)
    }
  }

  if (connecting) return <Loading>Connecting to database...</Loading>
  if (!connected) return <Disconnected connect={() => connect(connectionId)} />

  return (
    <section className="structure-pane" aria-label="Index Manager">
      <div className="structure-toolbar">
        <h2 className="sr-only">Index Manager</h2>
        <div className="structure-summary index-summary">
          <List size={16} />
          {indexes && (
            <strong>
              {indexes.length} {indexes.length === 1 ? 'index' : 'indexes'}
            </strong>
          )}
          <span title={target} className="truncate select-text">
            {target}
          </span>
        </div>
        <div className="structure-actions index-actions">
          <button
            className="btn btn-secondary"
            title="Refresh indexes"
            aria-label="Refresh indexes"
            onClick={refresh}
            disabled={loading || creating || dropping}
          >
            <RefreshCw size={15} />
            <span>Refresh</span>
          </button>
          {writable && (
            <button
              ref={toggle}
              className={open ? 'btn btn-secondary' : 'btn btn-primary'}
              aria-expanded={open}
              onClick={open ? closeForm : () => setShowForm(true)}
              disabled={creating}
            >
              {open ? (
                <>
                  <X size={15} />
                  Hide Form
                </>
              ) : (
                <>
                  <Plus size={15} />
                  Create Index
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <div className="index-work">
        {open && (
          <CreateIndexForm
            target={target}
            creating={creating}
            error={createError}
            onSubmit={createIndex}
            onCancel={closeForm}
          />
        )}
        <div className="index-list" aria-busy={loading}>
          {loading ? (
            <Loading>Loading indexes…</Loading>
          ) : error ? (
            <LoadError error={error} retry={refresh} />
          ) : indexes?.length ? (
            <>
              <div className="structure-panel" role="region" aria-label="Index list" tabIndex={0}>
                <table className="structure-grid index-table" aria-label="Indexes">
                  <colgroup>
                    <col />
                    <col />
                    <col />
                    <col />
                    <col />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">Index</th>
                      <th scope="col">Keys</th>
                      <th scope="col">Properties</th>
                      <th scope="col">Size</th>
                      <th scope="col" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {indexes.map((index) => (
                      <IndexRow
                        key={index.name}
                        index={index}
                        target={target}
                        onDrop={
                          writable && index.name !== '_id_' && !creating
                            ? () => setPendingDrop(index.name)
                            : undefined
                        }
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              {indexes.some((index) => index.name === '_id_') && (
                <p className="structure-note">
                  <LockKeyhole size={14} />
                  MongoDB requires the default _id index.
                </p>
              )}
            </>
          ) : (
            <p className="structure-message">No indexes found</p>
          )}
        </div>
      </div>
      {writable && pendingDrop && (
        <ConfirmDialog
          open
          title="Drop Index?"
          danger
          protection={connection}
          confirmLabel={dropping ? 'Dropping…' : 'Drop Index'}
          message={
            <div className="space-y-2">
              <p>Are you sure you want to drop the index "{pendingDrop}"?</p>
              <p className="font-mono break-all">
                {connection?.name ?? connectionId} · {target}
              </p>
              <p>This removes the index permanently. The documents stay in the collection.</p>
            </div>
          }
          onConfirm={() => dropIndex(pendingDrop)}
          onCancel={() => {
            if (!dropping) setPendingDrop(undefined)
          }}
        />
      )}
    </section>
  )
}
