import { FileExportDialog, type FileExportProps } from './transfers/CollectionExport'

export type CSVExportDialogProps = FileExportProps

export default function CSVExportDialog(props: CSVExportDialogProps): React.JSX.Element | null {
  if (!props.open) return null
  const key = JSON.stringify([props.connectionId, props.database, props.collection])
  return <FileExportDialog key={key} format="csv" {...props} />
}
