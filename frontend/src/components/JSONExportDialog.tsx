import { FileExportDialog, type FileExportProps } from './transfers/CollectionExport'

export type JSONExportDialogProps = FileExportProps

export default function JSONExportDialog(props: JSONExportDialogProps): React.JSX.Element | null {
  if (!props.open) return null
  const key = JSON.stringify([props.connectionId, props.database, props.collection])
  return <FileExportDialog key={key} format="json" {...props} />
}
