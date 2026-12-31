import { useState, useRef, useEffect } from 'react'
import CSVExportDialog from './CSVExportDialog'
import JSONExportDialog from './JSONExportDialog'
import BSONExportDialog from './BSONExportDialog'
import type { ToolAvailability } from '../types/wails.d'

import { Archive, ChevronDown, FileJson, Table2, Upload } from 'lucide-react'
import { QueryPopover } from './QueryPopover'

interface GoApp {
  CheckToolAvailability?: () => Promise<ToolAvailability>
}

const getGo = (): GoApp | undefined => (window as { go?: { main?: { App?: GoApp } } }).go?.main?.App

export interface CollectionExportButtonProps {
  connectionId: string
  connectionName?: string
  database: string
  collection: string
  currentFilter?: string
  disabled?: boolean
}

export default function CollectionExportButton({
  connectionId,
  connectionName,
  database,
  collection,
  currentFilter,
  disabled = false
}: CollectionExportButtonProps): React.JSX.Element {
  const [showDropdown, setShowDropdown] = useState(false)
  const [format, setFormat] = useState<'json' | 'csv' | 'bson' | null>(null)
  const [bsonAvailable, setBsonAvailable] = useState<boolean | null>(null)
  const anchor = useRef<HTMLButtonElement>(null)

  // Check BSON tool availability when dropdown opens
  useEffect(() => {
    if (!showDropdown || bsonAvailable !== null) return
    const check = async (): Promise<void> => {
      try {
        const result = await getGo()?.CheckToolAvailability?.()
        setBsonAvailable(result?.mongodump ?? false)
      } catch {
        setBsonAvailable(false)
      }
    }
    check()
  }, [showDropdown, bsonAvailable])

  const handleClick = (): void => {
    if (!disabled) {
      setShowDropdown(!showDropdown)
    }
  }

  return (
    <>
      <button
        ref={anchor}
        className="btn btn-ghost query-toolbar-btn"
        onClick={handleClick}
        disabled={disabled}
        aria-label="Export collection"
        aria-expanded={showDropdown}
        title={disabled ? 'Connect to database first' : 'Export collection'}
      >
        <Upload size={15} />
        <span className="query-transfer-label">Export</span>
        <ChevronDown className="query-transfer-label" size={13} />
      </button>
      {showDropdown && (
        <QueryPopover anchor={anchor} onClose={() => setShowDropdown(false)} align="right" width={238} label="Export collection">
          <div className="query-export-options">
            <button onClick={() => { setShowDropdown(false); setFormat('json') }}>
              <FileJson size={15} /> Export as JSON
            </button>
            <button onClick={() => { setShowDropdown(false); setFormat('csv') }}>
              <Table2 size={15} /> Export as CSV
            </button>
            {bsonAvailable && (
              <button onClick={() => { setShowDropdown(false); setFormat('bson') }}>
                <Archive size={15} /> Export with mongodump
              </button>
            )}
          </div>
        </QueryPopover>
      )}

      <CSVExportDialog
        open={format === 'csv'}
        onFormatChange={setFormat}
        bsonAvailable={bsonAvailable ?? false}
        connectionId={connectionId}
        database={database}
        collection={collection}
        currentFilter={currentFilter}
        onClose={() => setFormat(null)}
      />

      <JSONExportDialog
        open={format === 'json'}
        onFormatChange={setFormat}
        bsonAvailable={bsonAvailable ?? false}
        connectionId={connectionId}
        database={database}
        collection={collection}
        currentFilter={currentFilter}
        onClose={() => setFormat(null)}
      />

      <BSONExportDialog
        open={format === 'bson'}
        onFormatChange={setFormat}
        bsonAvailable={bsonAvailable ?? false}
        connectionId={connectionId}
        connectionName={connectionName || connectionId}
        database={database}
        collection={collection}
        onClose={() => setFormat(null)}
      />
    </>
  )
}
