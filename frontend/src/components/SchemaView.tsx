import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Braces, Download, FileJson, FolderTree, RefreshCw } from 'lucide-react'
import { EventsOn } from '../events'
import { toJsonSchema } from '../utils/schemaUtils'
import { useNotification } from './NotificationContext'
import { useConnection } from './contexts/ConnectionContext'
import { useTab } from './contexts/TabContext'
import type { SchemaResult } from './contexts/SchemaContext'
import { CopyButton, Disconnected, LoadError, Loading } from './structure/Controls'
import { useInspection } from './structure/useInspection'
import SchemaFields from './structure/SchemaFields'
import SchemaCode from './structure/SchemaCode'
import './structure/schema.css'

export interface SchemaViewProps {
  connectionId: string
  database: string
  collection: string
}

const modes = [
  { name: 'Tree', icon: FolderTree },
  { name: 'JSON', icon: Braces },
  { name: 'JSON Schema', icon: FileJson },
] as const

type Mode = (typeof modes)[number]['name']
interface SchemaProgress extends Partial<SchemaViewProps> {
  current: number
  total: number
}

function Sampling({ connectionId, database, collection }: SchemaViewProps) {
  const [progress, setProgress] = useState<SchemaProgress>()
  useEffect(
    () =>
      EventsOn<SchemaProgress>('schema:progress', (event) => {
        if (event.connectionId !== undefined && event.connectionId !== connectionId) return
        if (event.database !== undefined && event.database !== database) return
        if (event.collection !== undefined && event.collection !== collection) return
        setProgress(event)
      }),
    [connectionId, database, collection]
  )
  return (
    <Loading>
      Analyzing schema...
      {progress && progress.total > 0 && (
        <label className="flex flex-col gap-1">
          Sampling documents · {progress.current} / {progress.total}
          <progress className="w-full" value={progress.current} max={progress.total} />
        </label>
      )}
    </Loading>
  )
}

async function exportSchema(collection: string, json: string) {
  const name = collection.replace(/[\\/]/g, '_') + '-schema.json'
  const app = window.go?.main?.App
  if (app?.ExportSchemaAsJSON) return app.ExportSchemaAsJSON(json, name)
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
  } finally {
    URL.revokeObjectURL(url)
  }
}

export default function SchemaView({ connectionId, database, collection }: SchemaViewProps) {
  const { notify } = useNotification()
  const { activeConnections, connect, connectingIds } = useConnection()
  const { tabs, markTabActivated } = useTab()
  // Hidden tabs stay mounted. Only the restored flag for this target matters.
  const tab = tabs.find(
    (t) =>
      t.type === 'schema' &&
      t.connectionId === connectionId &&
      t.database === database &&
      t.collection === collection
  )
  const [mode, setMode] = useState<Mode>('Tree')
  const [sampleSize, setSampleSize] = useState(10)
  const [nextSize, setNextSize] = useState(sampleSize)
  const [exporting, setExporting] = useState(false)
  const id = useId()
  const connected = activeConnections.includes(connectionId)
  const connecting = connectingIds.has(connectionId)
  const load = useCallback(async () => {
    const data = await window.go?.main?.App?.InferCollectionSchema(
      connectionId,
      database,
      collection,
      sampleSize
    )
    if (!data) throw new Error('Schema analysis unavailable')
    return { ...data, fields: data.fields ?? {} } as SchemaResult
  }, [connectionId, database, collection, sampleSize])
  const {
    result: schema,
    loading,
    error,
    refresh,
  } = useInspection(load, 'Failed to infer schema', connected && !connecting && !tab?.restored)
  const content = useMemo(() => {
    if (!schema || mode === 'Tree') return ''
    return JSON.stringify(mode === 'JSON' ? schema : toJsonSchema(schema), null, 2)
  }, [schema, mode])
  const fieldCount = schema ? Object.keys(schema.fields).length : 0
  const selectedTab = modes.findIndex((item) => item.name === mode)

  function refreshSample() {
    setSampleSize(nextSize)
    refresh()
  }

  async function handleExport() {
    if (!schema || exporting) return
    setExporting(true)
    try {
      await exportSchema(
        collection,
        mode === 'JSON Schema' ? content : JSON.stringify(toJsonSchema(schema), null, 2)
      )
      notify.success('Schema exported')
    } catch (reason) {
      notify.error(`Export failed: ${reason instanceof Error ? reason.message : String(reason)}`)
    } finally {
      setExporting(false)
    }
  }

  if (connecting) return <Loading>Connecting to database...</Loading>
  if (!connected) return <Disconnected connect={() => connect(connectionId)} />
  if (tab?.restored) {
    return (
      <div className="structure-message">
        <FolderTree size={22} />
        <p>Session restored</p>
        <button className="btn btn-primary" onClick={() => markTabActivated(tab.id)}>
          Analyze Schema
        </button>
      </div>
    )
  }

  return (
    <div className="structure-pane">
      <div className="structure-toolbar">
        <div className="segmented schema-modes" role="tablist" aria-label="Schema view mode">
          {modes.map(({ name, icon: Icon }, index) => (
            <button
              key={name}
              id={id + index}
              role="tab"
              aria-selected={name === mode}
              aria-controls={id}
              tabIndex={name === mode ? 0 : -1}
              onClick={() => setMode(name)}
              onKeyDown={(event) => {
                let next: number
                switch (event.key) {
                  case 'Home':
                    next = 0
                    break
                  case 'End':
                    next = modes.length - 1
                    break
                  case 'ArrowLeft':
                    next = (index + modes.length - 1) % modes.length
                    break
                  case 'ArrowRight':
                    next = (index + 1) % modes.length
                    break
                  default:
                    return
                }
                event.preventDefault()
                setMode(modes[next].name)
                document.getElementById(id + next)?.focus()
              }}
            >
              <Icon size={14} />
              {name}
            </button>
          ))}
        </div>
        {schema && (
          <div className="structure-summary schema-summary">
            <span>
              {fieldCount.toLocaleString()} {fieldCount === 1 ? 'field' : 'fields'}
            </span>
            <span>
              Sampled {schema.sampleSize.toLocaleString()} of {schema.totalDocs.toLocaleString()}{' '}
              documents
            </span>
          </div>
        )}
        <div className="structure-actions schema-actions">
          <select
            className="input"
            aria-label="Sample size"
            title="Sample size for refresh"
            value={nextSize}
            onChange={(event) => setNextSize(Number(event.target.value))}
            disabled={loading}
          >
            {[5, 10, 25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n} samples
              </option>
            ))}
          </select>
          <button
            className="btn btn-secondary"
            disabled={loading}
            onClick={refreshSample}
            title="Refresh"
            aria-label="Refresh"
          >
            <RefreshCw size={15} />
            <span>Refresh</span>
          </button>
          {content && <CopyButton key={mode} label="Copy" content={() => content} />}
          <button
            className="btn btn-secondary"
            title="Export JSON Schema"
            aria-label="Export JSON Schema"
            onClick={handleExport}
            disabled={!fieldCount || exporting}
          >
            <Download size={15} />
            <span>Export</span>
          </button>
        </div>
      </div>
      <div
        key={mode}
        className={fieldCount ? 'structure-panel' : 'schema-content'}
        id={id}
        role="tabpanel"
        aria-labelledby={id + selectedTab}
        aria-busy={loading}
        tabIndex={0}
      >
        {loading ? (
          <Sampling connectionId={connectionId} database={database} collection={collection} />
        ) : error ? (
          <LoadError error={error} retry={refreshSample} />
        ) : schema && fieldCount ? (
          mode === 'Tree' ? (
            <SchemaFields fields={schema.fields} />
          ) : (
            <SchemaCode content={content} />
          )
        ) : (
          <div className="structure-message">
            <FolderTree size={24} />
            <p>No schema found (collection may be empty)</p>
          </div>
        )}
      </div>
    </div>
  )
}
