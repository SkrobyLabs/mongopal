import { TransferConfirm } from './TransferDialog'

export function CancelExportDialog({ open, count, onConfirm, onCancel, destination }: {
  open: boolean
  count: number
  onConfirm: () => void
  onCancel: () => void
  destination?: string
}) {
  const multiple = count > 1
  return (
    <TransferConfirm
      open={open}
      title={multiple ? 'Cancel all running exports?' : 'Cancel Export?'}
      message={
        <div className="space-y-2 [overflow-wrap:anywhere]">
          {multiple ? (
            <p>Cancelling stops all {count} running exports. Queued jobs stay in the queue.</p>
          ) : destination && <p className="font-medium">{destination}</p>}
          <p>Progress will be lost. You’ll need to start the export{multiple && 's'} again.</p>
        </div>
      }
      confirmLabel={multiple ? 'Cancel all running exports' : 'Yes, Cancel Export'}
      cancelLabel={multiple ? 'Continue exports' : 'Continue Export'}
      danger
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}
