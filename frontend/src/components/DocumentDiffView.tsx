import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRightLeft, Columns2, FileDiff, Minus, Plus, Rows2, X } from 'lucide-react'
import MonacoDiffEditor from './MonacoDiffEditor'
import { formatDocId, sortObjectKeys } from './documentPresentation'
import './Documents.css'

export interface MongoDocument {
  _id?: unknown
  [key: string]: unknown
}

export interface DocumentDiffViewProps {
  sourceDocument: MongoDocument
  targetDocument: MongoDocument
  onClose?: () => void
  onSwap?: () => void
}

interface ComparisonProps {
  title: string
  context?: string
  original: string
  modified: string
  originalLabel: string
  modifiedLabel: string
  originalDetail?: string
  modifiedDetail?: string
  language: string
  action?: ReactNode
  onClose?: () => void
  preview?: boolean
}

function wideEnoughForColumns() {
  return window.innerWidth >= 900
}

/** One set of source labels and controls for comparisons, history and unsaved edits. */
export function DocumentComparison({
  title, context, original, modified, originalLabel, modifiedLabel, originalDetail, modifiedDetail,
  language, action, onClose, preview = false,
}: ComparisonProps) {
  const headingId = useId()
  const [wide, setWide] = useState(wideEnoughForColumns)
  const [columns, setColumns] = useState<boolean>()
  const sideBySide = columns ?? wide
  const labels = useMemo(() => ({
    originalAriaLabel: [originalLabel, originalDetail].filter(Boolean).join(' '),
    modifiedAriaLabel: [modifiedLabel, modifiedDetail].filter(Boolean).join(' '),
  }), [originalLabel, originalDetail, modifiedLabel, modifiedDetail])

  useEffect(() => {
    const handleResize = () => setWide(wideEnoughForColumns())
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleResize)
    }
  }, [onClose])

  return createPortal(
    <div className="dialog-backdrop document-diff-backdrop" onClick={event => {
      if (preview && event.target === event.currentTarget) onClose?.()
    }}>
      <section className="dialog-panel document-diff" role="dialog" aria-modal="true" aria-labelledby={headingId}>
        <header className="dialog-header">
          <span className="dialog-mark"><FileDiff size={17} /></span>
          <h2 id={headingId} className="dialog-title">{title}</h2>
          {context && <span className="document-diff-context truncate" title={context}>{context}</span>}
          <div className="segmented ml-auto" role="group" aria-label="Comparison layout">
            <button aria-pressed={sideBySide} title="Side by side view" onClick={() => setColumns(true)}>
              <Columns2 size={15} /> Side by side
            </button>
            <button aria-pressed={!sideBySide} title="Stacked view" onClick={() => setColumns(false)}>
              <Rows2 size={15} /> Stacked
            </button>
          </div>
          {action}
          <button
            className={preview ? 'icon-btn' : 'btn btn-secondary'}
            data-dialog-initial
            onClick={onClose}
            aria-label={preview ? 'Close preview' : 'Close'}
            title={preview ? 'Close preview (Escape)' : 'Close (Escape)'}
          >
            {preview ? <X size={17} /> : 'Close'}
          </button>
        </header>
        <div className="document-comparison" data-stacked={!sideBySide}>
          <div className="document-diff-label">
            <Minus size={16} />
            <strong>{originalLabel}</strong>
            {originalDetail && <span title={originalDetail}>{originalDetail}</span>}
          </div>
          <div className="document-diff-label">
            <Plus size={16} />
            <strong>{modifiedLabel}</strong>
            {modifiedDetail && <span title={modifiedDetail}>{modifiedDetail}</span>}
          </div>
          <div className="document-diff-editor">
            <MonacoDiffEditor
              original={original}
              modified={modified}
              language={language}
              renderSideBySide={sideBySide}
              options={labels}
            />
          </div>
        </div>
      </section>
    </div>,
    window.document.body
  )
}

export default function DocumentDiffView({ sourceDocument, targetDocument, onClose, onSwap }: DocumentDiffViewProps) {
  const original = useMemo(() => JSON.stringify(sortObjectKeys(sourceDocument), null, 2), [sourceDocument])
  const modified = useMemo(() => JSON.stringify(sortObjectKeys(targetDocument), null, 2), [targetDocument])

  return (
    <DocumentComparison
      title="Document Comparison"
      original={original}
      modified={modified}
      originalLabel="Original"
      modifiedLabel="Modified"
      originalDetail={formatDocId(sourceDocument._id)}
      modifiedDetail={formatDocId(targetDocument._id)}
      language="json"
      onClose={onClose}
      action={onSwap && (
        <button className="btn btn-secondary" onClick={onSwap} title="Swap left and right">
          <ArrowRightLeft size={15} /> Swap
        </button>
      )}
    />
  )
}
