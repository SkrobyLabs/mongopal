import { Copy, ShieldCheck } from 'lucide-react'
import { useNotification } from '../NotificationContext'
import type { ImportResult } from '../../types/wails'
import { TransferMessage, TransferRoute } from './TransferDialog'
import { elapsedTime, getImportOutcome, importDiagnostics, type ImportReport } from './transferUtils'

function resultText({ connection, target, source, action, result, error, outcome }: ImportReport): string {
  const lines = [connection, source + ' → ' + target, action]
  if (error) lines.push(error)
  if (!result) return lines.join('\n')
  lines.push('Outcome: ' + (outcome ?? getImportOutcome(result)))
  lines.push('Inserted: ' + result.documentsInserted + ', skipped: ' + result.documentsSkipped)
  if (result.documentsFailed) lines.push('Failed: ' + result.documentsFailed)
  if (result.documentsParseError) lines.push('Parse errors: ' + result.documentsParseError)
  for (const db of result.databases ?? []) {
    lines.push(db.name)
    for (const coll of db.collections ?? []) {
      lines.push('  ' + coll.name + ': ' + coll.documentsInserted + ' inserted, ' + coll.documentsSkipped + ' skipped')
    }
  }
  return [...lines, ...importDiagnostics(result)].join('\n')
}

function ImportMetrics({ result, preview }: { result: ImportResult, preview: boolean }) {
  const metrics = [
    { label: preview ? 'Will Insert' : 'Inserted', value: result.documentsInserted },
    { label: preview ? 'Will Skip' : 'Skipped', value: result.documentsSkipped },
  ]
  if (preview && (result.documentsDropped ?? 0) > 0) {
    metrics.push({ label: 'Will Drop', value: result.documentsDropped! })
  }
  if (result.documentsParseError) metrics.push({ label: 'Parse errors', value: result.documentsParseError })
  if (result.documentsFailed) metrics.push({ label: 'Failed', value: result.documentsFailed })
  if (!result.documentsFailed && !result.documentsParseError) {
    metrics.push({ label: 'Errors', value: importDiagnostics(result).length })
  }
  return (
    <dl className="transfer-metrics">
      {metrics.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className={value > 0 && !['Will Insert', 'Inserted', 'Will Skip', 'Skipped'].includes(label) ? 'text-error' : ''}>
            {value?.toLocaleString() ?? '—'}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Breakdown({ result, preview, dropping }: { result: ImportResult, preview: boolean, dropping: boolean }) {
  if (!result.databases?.length) return null
  return (
    <div className="transfer-list transfer-breakdown">
      <table>
        <thead>
          <tr>
            <th>Collection</th>
            {dropping && <th>Will drop</th>}
            <th>{preview ? 'To insert' : 'Inserted'}</th>
            <th>{preview ? 'To skip' : 'Skipped'}</th>
          </tr>
        </thead>
        {result.databases.map((db, i) => (
          <tbody key={i}>
            <tr>
              <th scope="rowgroup" colSpan={dropping ? 4 : 3}>
                {db.name}
                {dropping && !!db.currentCount && <span className="text-error ml-2">{db.currentCount.toLocaleString()} docs will be dropped</span>}
              </th>
            </tr>
            {db.collections?.map((coll, j) => (
              <tr key={j}>
                <td>
                  {coll.name}
                  {!!coll.documentsParseError && <span className="text-error"> · {coll.documentsParseError.toLocaleString()} parse errors</span>}
                </td>
                {dropping && <td className="text-error">{coll.currentCount?.toLocaleString() ?? '—'}</td>}
                <td>{coll.documentsInserted?.toLocaleString() ?? '—'}</td>
                <td>{coll.documentsSkipped?.toLocaleString() ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}

export function ImportSummary({
  report, preview = false, warning, detail = false, showStatus = true,
}: {
  report: ImportReport
  preview?: boolean
  warning?: string
  detail?: boolean
  showStatus?: boolean
}) {
  const { notify } = useNotification()
  const { source, target, action, result, elapsed, error } = report
  const diagnostics = result ? importDiagnostics(result) : []
  const outcome = report.outcome ?? (result ? getImportOutcome(result) : 'failed')
  const title = {
    success: 'Import Complete',
    failed: 'Import Failed',
    partial: 'Import Completed with Errors',
    cancelled: 'Import Cancelled',
  }[outcome]
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      notify.success('Copied to clipboard')
    } catch {
      notify.error('Could not copy to the clipboard')
    }
  }
  return (
    <>
      <TransferRoute source={source} target={target} extra={action} />
      {error && <TransferMessage tone="danger">{error}</TransferMessage>}
      {result && (
        <>
          <ImportMetrics result={result} preview={preview} />
          {detail && <Breakdown result={result} preview={preview} dropping={preview && !!warning} />}
          {result.documentsSkipped > 0 && action === 'Keep existing' && (
            <p className="transfer-caption">
              {preview ? 'The preview estimates skips from existing ' : 'Keep Existing skips duplicate '}
              <code>_id</code> values.
            </p>
          )}
          {preview && warning && result.documentsSkipped > 0 && (
            <p className="transfer-caption">
              Estimated skips include matches in the current collection. Replacing it can change these counts.
            </p>
          )}
        </>
      )}
      {diagnostics.length > 0 && (
        <div className="transfer-list transfer-diagnostics">
          <div className="transfer-actions">
            <span>{diagnostics.length.toLocaleString()} {diagnostics.length === 1 ? 'message' : 'messages'}</span>
            <button onClick={() => copy(diagnostics.join('\n'))}>Copy All</button>
          </div>
          {diagnostics.map((message, i) => <p key={i}>{message}</p>)}
        </div>
      )}
      {preview && warning && (
        <TransferMessage tone="danger">
          {warning}
          {!!result?.documentsDropped && <> {result.documentsDropped.toLocaleString()} documents will be permanently deleted.</>}
        </TransferMessage>
      )}
      {preview ? (
        <div className="transfer-message" data-tone="success" role="status">
          <ShieldCheck size={16} />Preview only · No data changed
        </div>
      ) : showStatus && (
        <TransferMessage tone={outcome === 'success' ? 'success' : outcome === 'failed' ? 'danger' : 'warning'}>
          <span>{title}</span>
          {elapsed != null && <span> · {elapsedTime(elapsed)} elapsed</span>}
          {outcome === 'cancelled' && <p>Any changes already made remain in the database.</p>}
        </TransferMessage>
      )}
      {!preview && detail && (
        <button className="btn btn-ghost self-start" onClick={() => copy(resultText(report))} title="Copy results to clipboard">
          <Copy size={14} />Copy
        </button>
      )}
    </>
  )
}
