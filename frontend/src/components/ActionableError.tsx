import { useState, type ReactNode } from 'react'
import { parseError, type ParsedError } from '../utils/errorParser'
import { useNotification } from './NotificationContext'

import { ChevronRight, Copy, ExternalLink, Pencil, Settings, TriangleAlert, X } from 'lucide-react'

/**
 * Props for the ActionableError component
 */
export interface ActionableErrorProps {
  /** The error message to parse and display */
  error: string | null | undefined
  /** Callback when "Edit Connection" is clicked */
  onEditConnection?: () => void
  /** Callback when "Open Settings" is clicked */
  onOpenSettings?: () => void
  /** Optional callback to dismiss/close the error */
  onDismiss?: () => void
  /** Additional CSS classes */
  className?: string
  /** Use compact layout (default: false) */
  compact?: boolean
  /** Present a query failure in place of the result set. */
  queryResult?: boolean
}

/**
 * ActionableError component - displays errors with friendly messages, hints, and action buttons.
 */
export default function ActionableError({
  error,
  onEditConnection,
  onOpenSettings,
  onDismiss,
  className = '',
  compact = false,
  queryResult = false,
}: ActionableErrorProps): ReactNode {
  const { notify } = useNotification()
  const [showDetails, setShowDetails] = useState<boolean>(false)

  if (!error) return null

  const parsed: ParsedError = parseError(error)

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(parsed.raw)
      notify.success('Error copied to clipboard')
    } catch {
      notify.error('Failed to copy error')
    }
  }

  const handleAction = (): void => {
    if (parsed.action === 'editConnection' && onEditConnection) {
      onEditConnection()
    } else if (parsed.action === 'openSettings' && onOpenSettings) {
      onOpenSettings()
    } else if (parsed.action === 'openLink' && parsed.actionData) {
      window.open(parsed.actionData, '_blank', 'noopener,noreferrer')
    }
  }

  const getActionIcon = (): ReactNode => {
    switch (parsed.action) {
      case 'editConnection':
        return <Pencil size={15} />
      case 'openSettings':
        return <Settings size={15} />
      case 'openLink':
        return <ExternalLink size={15} />
      default:
        return null
    }
  }

  const canShowAction: boolean = Boolean(parsed.action) && (
    (parsed.action === 'editConnection' && Boolean(onEditConnection)) ||
    (parsed.action === 'openSettings' && Boolean(onOpenSettings)) ||
    (parsed.action === 'openLink' && Boolean(parsed.actionData))
  )

  const message = queryResult && !parsed.isKnown ? parsed.raw : parsed.friendlyMessage
  const hint = parsed.isKnown ? parsed.hint : /time limit|maxTimeMS/i.test(parsed.raw)
    ? 'Narrow the filter and run the query again.'
    : 'Review the query and run it again.'
  const details = parsed.raw !== message
  const actions = (
    <>
      {canShowAction && (
        <button className="btn btn-secondary" onClick={handleAction} title={parsed.actionLabel ?? undefined}>
          {getActionIcon()} {!compact && parsed.actionLabel}
        </button>
      )}
      {details && (
        <button
          className={compact ? 'icon-btn' : 'btn btn-ghost'}
          onClick={() => setShowDetails(!showDetails)}
          title={showDetails ? 'Hide details' : 'Show details'}
          aria-expanded={showDetails}
        >
          <ChevronRight size={15} className={showDetails ? 'rotate-90' : ''} />
          {!compact && (showDetails ? 'Hide details' : 'Show details')}
        </button>
      )}
      <button className={queryResult ? 'btn btn-secondary' : 'icon-btn'} onClick={handleCopy} title="Copy error">
        <Copy size={15} /> {queryResult && 'Copy error'}
      </button>
      {onDismiss && (
        <button className={queryResult ? 'btn btn-secondary' : 'icon-btn'} onClick={onDismiss} title="Dismiss">
          {queryResult ? 'Dismiss' : <X size={15} />}
        </button>
      )}
    </>
  )

  return (
    <div className={`select-text max-w-full ${queryResult ? 'query-failure' : 'bg-surface text-text rounded-lg border border-error'} ${compact ? 'px-3 py-2' : 'p-4'} ${className}`}>
      <div className={`flex gap-3 ${queryResult ? 'flex-col items-center' : 'items-start'}`}>
        <TriangleAlert size={queryResult ? 27 : 16} className="text-error shrink-0" />
        <div className="min-w-0 flex-1 max-w-full break-words" role="alert">
          <h3 className="font-semibold text-text">{message}</h3>
          {(parsed.isKnown || queryResult) && <p className="mt-1 text-text-muted">{hint}</p>}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">{actions}</div>
      </div>
      {details && showDetails && (
        <pre className="mt-3 text-left max-h-40 overflow-auto p-3 text-xs text-text-secondary whitespace-pre-wrap break-words rounded bg-background">
          {parsed.raw}
        </pre>
      )}
    </div>
  )
}
