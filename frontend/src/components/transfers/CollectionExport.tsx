import { useEffect, useRef, useState } from 'react'
import { Layers, ListPlus, Upload } from 'lucide-react'
import { useExportQueue } from '../contexts/ExportQueueContext'
import { CsvDelimiter, DestinationPicker, TransferDialog, TransferMessage } from './TransferDialog'
import { transferError } from './transferUtils'

type Format = 'csv' | 'json' | 'bson'

export interface FormatOptions {
  onFormatChange?: (format: Format) => void
  bsonAvailable?: boolean
}

export interface FileExportProps extends FormatOptions {
  open: boolean
  connectionId: string
  database: string
  collection: string
  currentFilter?: string
  onClose: () => void
}

export function CollectionSource({
  target, format, filtered, onFormatChange, bsonAvailable,
}: FormatOptions & { target: string, format: Format, filtered?: boolean }) {
  const formats: Format[] = bsonAvailable ? ['json', 'csv', 'bson'] : ['json', 'csv']
  return (
    <>
      <div className="transfer-file">
        <Layers size={15} />
        <strong title={target} className="transfer-name">{target}</strong>
        <span className="transfer-caption ml-auto shrink-0">{filtered ? 'Filtered documents' : 'Entire collection'}</span>
      </div>
      {onFormatChange && (
        <div className="segmented" role="group" aria-label="File type">
          {formats.map(option => (
            <button
              key={option}
              aria-pressed={format === option}
              onClick={() => { if (format !== option) onFormatChange(option) }}
            >
              {option.toUpperCase()}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

interface FileDialogs {
  GetCSVSavePath?: (name: string) => Promise<string | null>
  GetJSONSavePath?: (name: string) => Promise<string | null>
}

export function FileExportDialog({
  format, connectionId, database, collection, currentFilter, onClose, ...formats
}: FileExportProps & { format: 'json' | 'csv' }) {
  const { queueCSVExport, queueJSONExport } = useExportQueue()
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [array, setArray] = useState(false)
  const [pretty, setPretty] = useState(false)
  const [delimiter, setDelimiter] = useState(',')
  const [includeHeaders, setIncludeHeaders] = useState(true)
  const [flattenArrays, setFlattenArrays] = useState(true)
  const [applyFilter, setApplyFilter] = useState(false)
  const confirm = useRef<HTMLButtonElement>(null)
  const hasFilter = !!currentFilter && currentFilter.trim() !== '{}'
  const filter = hasFilter && applyFilter ? currentFilter : ''

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [busy, onClose])

  useEffect(() => {
    if (path) confirm.current?.focus()
  }, [path])

  const browse = async () => {
    const go = (window as { go?: { main?: { App?: FileDialogs } } }).go?.main?.App
    setBusy(true)
    setError('')
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const name = collection + '-' + timestamp + '.' + format
      const select = format === 'csv' ? go?.GetCSVSavePath : go?.GetJSONSavePath
      if (!select) throw new Error('Save dialog unavailable')
      const selected = await select(name)
      if (selected) setPath(selected)
    } catch (err) {
      setError(transferError(err))
    } finally {
      setBusy(false)
    }
  }

  const submit = () => {
    if (!path || busy) return
    try {
      if (format === 'csv') {
        queueCSVExport(connectionId, database, collection, {
          delimiter, includeHeaders, flattenArrays, filter, filePath: path,
        })
      } else {
        queueJSONExport(connectionId, database, collection, { pretty, array, filter, filePath: path })
      }
    } catch (err) {
      setError(transferError(err))
      return
    }
    onClose()
  }

  return (
    <TransferDialog
      title={'Export as ' + format.toUpperCase()}
      icon={Upload}
      onClose={onClose}
      footer={<>
        <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button ref={confirm} className="btn btn-primary" onClick={submit} disabled={!path || busy}>
          <ListPlus size={16} />Add to Queue
        </button>
      </>}
    >
      <CollectionSource target={database + '.' + collection} format={format} filtered={!!filter} {...formats} />
      {format === 'json' ? (
        <>
          <label className="transfer-field">
            <span>Format</span>
            <select
              className="input w-full"
              value={array ? 'array' : 'ndjson'}
              onChange={event => {
                setArray(event.target.value === 'array')
                if (event.target.value !== 'array') setPretty(false)
              }}
            >
              <option value="ndjson">NDJSON (one document per line)</option>
              <option value="array">JSON Array</option>
            </select>
          </label>
          {array && (
            <label className="transfer-checkbox">
              <input type="checkbox" checked={pretty} onChange={event => setPretty(event.target.checked)} />
              Pretty-print
            </label>
          )}
        </>
      ) : (
        <>
          <CsvDelimiter value={delimiter} onChange={setDelimiter} />
          <div className="transfer-pair">
            <label className="transfer-checkbox">
              <input type="checkbox" checked={includeHeaders} onChange={event => setIncludeHeaders(event.target.checked)} />
              Include headers
            </label>
            <label className="transfer-checkbox">
              <input type="checkbox" checked={flattenArrays} onChange={event => setFlattenArrays(event.target.checked)} />
              Flatten arrays
            </label>
          </div>
        </>
      )}
      {hasFilter && (
        <label className="transfer-checkbox">
          <input type="checkbox" checked={applyFilter} onChange={event => setApplyFilter(event.target.checked)} />
          Apply current filter
        </label>
      )}
      <DestinationPicker path={path} onBrowse={browse} busy={busy} />
      {error && <TransferMessage tone="danger">{error}</TransferMessage>}
    </TransferDialog>
  )
}
