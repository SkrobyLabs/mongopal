/** Receives the masked preview only. Sensitive clipboard contents stay outside the DOM. */
export function URIDisplay({ preview, label = 'Connection URI' }: { preview: string; label?: string }) {
  return (
    <div className="connection-code" tabIndex={0} role="textbox" aria-label={label} aria-readonly="true">
      {preview}
    </div>
  )
}
