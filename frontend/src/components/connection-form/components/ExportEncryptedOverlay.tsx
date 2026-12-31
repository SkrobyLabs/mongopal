import type { ReactNode } from 'react'
import { KeyRound, Server } from 'lucide-react'
import { CopyButton } from './CopyButton'
import { Notice } from './ConnectionControls'
import { ShareSheet } from './ShareSheet'

export function BundleResult({ bundle, secret }: { bundle: string; secret: string }) {
  return (
    <>
      <div className="connection-field">
        <strong>Encrypted Bundle</strong>
        <div className="connection-code" tabIndex={0} role="textbox" aria-label="Encrypted Bundle" aria-readonly="true">{bundle}</div>
      </div>
      <div className="connection-field">
        <strong>Decryption Key</strong>
        <div className="connection-secret">
          <KeyRound size={14} />
          <span aria-label="Key hidden">••••••••••••</span>
          <CopyButton label="Copy Key" value={secret} />
        </div>
      </div>
      <Notice tone="warning">Anyone with both the bundle and key can use the included credentials. Send them through separate channels.</Notice>
    </>
  )
}

export function ReadOnlyWarning() {
  return <Notice tone="warning">Read-only applies in this app. The exported connection does not carry that restriction.</Notice>
}

export function ExportSource({ connectionName, folder }: { connectionName: string; folder?: string }) {
  return (
    <div className="connection-source">
      <Server size={15} />
      <strong className="truncate" title={connectionName}>{connectionName}</strong>
      {folder && <span className="ml-auto truncate text-xs text-text-muted" title={folder}>{folder}</span>}
    </div>
  )
}

interface ExportEncryptedOverlayProps {
  bundle: string
  decryptionKey: string
  connectionName: string
  folder?: string
  readOnly?: boolean
  formatPicker?: ReactNode
  onClose: () => void
}

export default function ExportEncryptedOverlay({
  bundle, decryptionKey, connectionName, folder, readOnly, formatPicker, onClose,
}: ExportEncryptedOverlayProps) {
  return (
    <ShareSheet title="Export Connection" onClose={onClose} footer={
      <>
        <button className="btn btn-secondary" onClick={onClose}>Done</button>
        <CopyButton primary label="Copy Bundle" value={bundle} />
      </>
    }>
      <ExportSource connectionName={connectionName} folder={folder} />
      {formatPicker}
      <BundleResult bundle={bundle} secret={decryptionKey} />
      {readOnly && <ReadOnlyWarning />}
    </ShareSheet>
  )
}
