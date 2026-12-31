import { loadSettings } from './Settings'
import { useConnection } from './contexts/ConnectionContext'
import { DeleteConfirmation, useDeleteConfirmation } from './DeleteConfirmation'
import { Trash2, TriangleAlert } from 'lucide-react'
import type { UseBulkActionsReturn } from '../hooks/useBulkActions'
import type { MongoDocument } from '../utils/tableViewUtils'

interface DeleteDialogProps {
  connectionId: string
  connection: string
  database: string
  collection: string
  actions: UseBulkActionsReturn
  selected: MongoDocument[]
}

export default function QueryDeleteDialog({ connectionId, connection, database, collection, actions, selected }: DeleteDialogProps) {
  const { deleteDoc, showBulkDeleteModal, bulkDeleteProgress } = actions
  const { getConnectionById } = useConnection()
  const policy = getConnectionById(connectionId)
  const confirmation = useDeleteConfirmation(!!deleteDoc || showBulkDeleteModal, policy)
  if (!deleteDoc && !showBulkDeleteModal) return null
  // Review can start collapsed. The final action, connection-specific
  // delay and typed confirmation remain mandatory for destructive writes.
  const review = loadSettings().confirmDelete !== false
  const busy = deleteDoc ? actions.deleting : actions.bulkDeleting
  const count = deleteDoc ? 1 : actions.selectedIds.size
  const label = deleteDoc ? 'Delete document' : `Delete ${count} document${count === 1 ? '' : 's'}`
  const cancel = () => {
    if (busy) return
    if (deleteDoc) actions.setDeleteDoc(null)
    else actions.setShowBulkDeleteModal(false)
  }
  const docs = deleteDoc ? [deleteDoc] : selected
  const valid = count > 0 && docs.length === count && docs.every(doc => actions.getDocIdForApi(doc))
  return (
    <div className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center p-5">
      <section className="dialog-panel flex flex-col max-h-full w-full max-w-2xl" role="alertdialog"
        aria-label={label} aria-modal="true" onKeyDown={event => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            cancel()
          }
        }}>
        <header className="dialog-header">
          <Trash2 className="text-error" size={18} />
          <h3 className="dialog-title">{label}?</h3>
        </header>
        <div className="overflow-auto space-y-4 p-5 select-text">
          <div className="query-delete-warning flex gap-3 p-3 rounded-lg">
            <TriangleAlert size={16} className="text-error shrink-0" />
            <div className="min-w-0 break-words">
              <p className="font-semibold">{connection} / {database} / {collection}</p>
              <p className="mt-1 text-text-secondary">
                {count === 1 ? 'The document will be permanently deleted.' : 'All selected documents will be permanently deleted.'} This action cannot be undone.
              </p>
            </div>
          </div>
          {valid ? (
            <details open={review} className="space-y-3">
              <summary className="font-medium cursor-pointer">Delete operation{count === 1 ? '' : 's'}</summary>
              <div>
                <pre className="query-code">{docs.map(doc =>
                  `db.getCollection(${JSON.stringify(collection)}).deleteOne(${JSON.stringify({ _id: doc._id })})`
                ).join('\n')}</pre>
              </div>
              {deleteDoc && (
                <div>
                  <h4 className="font-medium mb-2">Document to delete</h4>
                  <pre className="query-code max-h-[34vh]">{JSON.stringify(deleteDoc, null, 2)}</pre>
                </div>
              )}
            </details>
          ) : <p className="text-error" role="alert">The selection has changed. Close this dialog and check the selected documents.</p>}
          {!busy && <DeleteConfirmation state={confirmation}/>}
        </div>
        <footer className="dialog-footer">
          {actions.bulkDeleting && (
            <div className="flex-1 flex gap-2 items-center">
              <progress value={bulkDeleteProgress.done} max={bulkDeleteProgress.total || count} />
              <span>{bulkDeleteProgress.done} / {bulkDeleteProgress.total}</span>
            </div>
          )}
          <button className="btn btn-secondary" data-dialog-initial onClick={cancel} disabled={busy}>Cancel</button>
          <button className="btn btn-danger" disabled={busy || !valid || !confirmation.allowed || policy?.readOnly}
            onClick={deleteDoc ? actions.handleConfirmDelete : actions.handleBulkDelete}>
            {busy ? 'Deleting...' : label}
          </button>
        </footer>
      </section>
    </div>
  )
}
