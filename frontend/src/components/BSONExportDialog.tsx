import { useEffect, useState } from 'react'
import { Upload } from 'lucide-react'
import type { ToolAvailability, MongodumpOptions } from '../types/wails'
import { CollectionSource, type FormatOptions } from './transfers/CollectionExport'
import { DestinationPicker, TransferDialog, TransferLoading, TransferMessage } from './transfers/TransferDialog'
import { ProgressActions, TransferProgress } from './transfers/TransferProgress'
import { CancelExportDialog } from './transfers/CancelExportDialog'
import { useArchiveExport } from './transfers/useArchiveExport'
import { dumpDestination, transferError } from './transfers/transferUtils'

interface GoApp {
  CheckToolAvailability?: () => Promise<ToolAvailability>
  ExportWithMongodump?: (connectionId: string, options: MongodumpOptions) => Promise<void>
  GetBSONSavePath?: (defaultFilename: string) => Promise<string | null>
}

const getGo = (): GoApp | undefined => (window as { go?: { main?: { App?: GoApp } } }).go?.main?.App

export interface BSONExportDialogProps extends FormatOptions {
  open: boolean
  connectionId: string
  connectionName: string
  database?: string
  collection?: string
  onClose: () => void
}

export default function BSONExportDialog(props: BSONExportDialogProps): React.JSX.Element | null {
  if (!props.open) return null
  const key = JSON.stringify([props.connectionId, props.database, props.collection])
  return <BsonDialog key={key} {...props} />
}

function BsonDialog({ connectionId, connectionName, database, collection, onClose, ...formats }: BSONExportDialogProps) {
  const [tool, setTool] = useState<ToolAvailability | false>()
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const job = useArchiveExport(true, onClose)
  const { entry } = job
  const target = collection ? database + '.' + collection : database || connectionName
  const destination = dumpDestination(path)

  useEffect(() => {
    const check = async () => {
      try {
        const result = await getGo()?.CheckToolAvailability?.()
        setTool(result?.mongodump ? result : false)
      } catch {
        setTool(false)
      }
    }
    void check()
  }, [])

  const browse = async () => {
    setBusy(true)
    job.setError('')
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      const name = [database || connectionName, collection, timestamp].filter(Boolean).join('_') + '.archive'
      const getPath = getGo()?.GetBSONSavePath
      if (!getPath) throw new Error('Save dialog unavailable')
      const selected = await getPath(name)
      if (selected) setPath(selected)
    } catch (err) {
      job.setError(transferError(err))
    } finally {
      setBusy(false)
    }
  }

  const start = () => {
    if (!path || !tool || busy) return
    void job.start({
      connectionId, database: database || connectionName, items: collection ? [collection] : null,
      format: 'bson', label: target + ' (mongodump)', path: destination,
      run: async () => {
        const dump = getGo()?.ExportWithMongodump
        if (!dump) throw new Error('mongodump is unavailable')
        const options: MongodumpOptions = { outputPath: path }
        if (database) options.database = database
        if (collection) options.collections = [collection]
        await dump(connectionId, options)
      },
    })
  }

  return (
    <>
      <TransferDialog
        title={entry ? 'Export progress' : 'Export BSON'}
        step={entry?.id}
        icon={Upload}
        onClose={entry ? undefined : onClose}
        footer={entry ? (
          <ProgressActions direction="export" paused={false} onCancel={() => job.setConfirming(true)} />
        ) : (
          <>
            <button className="btn btn-secondary" onClick={onClose}>{tool === false ? 'Close' : 'Cancel'}</button>
            {tool && (
              <button className="btn btn-primary" onClick={start} disabled={!path || busy}>
                <Upload size={15} />Export
              </button>
            )}
          </>
        )}
      >
        {entry ? (
          <TransferProgress
            direction="export"
            source={target}
            target={destination}
            data={entry.detail}
            startedAt={entry.startedAt}
            paused={false}
            status="Exporting with mongodump..."
            multi
          />
        ) : (
          <>
            {collection ? <CollectionSource target={target} format="bson" {...formats} /> : <strong>{target}</strong>}
            {tool === undefined ? (
              <TransferLoading>Checking mongodump availability...</TransferLoading>
            ) : !tool ? (
              <TransferMessage tone="warning">
                <strong>mongodump not found</strong>
                <p>Install MongoDB Database Tools to use BSON export.</p>
                <a href="https://www.mongodb.com/try/download/database-tools" target="_blank" rel="noopener noreferrer" className="underline">
                  Download MongoDB Database Tools
                </a>
              </TransferMessage>
            ) : (
              <>
                <dl className="transfer-details">
                  <div><dt>Tool</dt><dd>mongodump {tool.mongodumpVersion}</dd></div>
                  <div><dt>Format</dt><dd>BSON archive</dd></div>
                </dl>
                <DestinationPicker path={destination} onBrowse={browse} busy={busy} />
                {path !== destination && (
                  <TransferMessage tone="warning">The .archive extension will be added. A file at this destination will be replaced.</TransferMessage>
                )}
              </>
            )}
            {job.error && <TransferMessage tone="danger">{job.error}</TransferMessage>}
          </>
        )}
      </TransferDialog>
      <CancelExportDialog
        open={job.confirming}
        destination={destination}
        count={job.runningCount}
        onConfirm={job.cancel}
        onCancel={() => job.setConfirming(false)}
      />
    </>
  )
}
