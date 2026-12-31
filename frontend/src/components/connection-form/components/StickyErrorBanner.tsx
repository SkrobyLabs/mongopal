import { CircleAlert, TriangleAlert } from 'lucide-react'
import type { ValidationError, TabId } from '../ConnectionFormTypes'

interface StickyErrorBannerProps {
  errors: ValidationError[]
  onJumpToError: (tabId: TabId, field: string) => void
}

export function StickyErrorBanner({ errors, onJumpToError }: StickyErrorBannerProps) {
  const critical = errors.filter(issue => issue.severity === 'error')
  const first = critical[0] || errors[0]
  const warnings = errors.length - critical.length
  const Icon = critical.length ? CircleAlert : TriangleAlert
  return (
    <div className="connection-issues">
      <Icon size={15} className={critical.length ? 'text-error' : 'text-warning'} />
      <strong aria-live="polite">
        {!!critical.length && `${critical.length} error${critical.length === 1 ? '' : 's'} preventing save`}
        {!!critical.length && !!warnings && ' · '}
        {!!warnings && `${warnings} warning${warnings === 1 ? '' : 's'}`}
      </strong>
      <button className="underline ml-auto" onClick={() => onJumpToError(first.tab, first.field)}>
        {critical.length ? 'Jump to first error' : 'Review warning'}
      </button>
    </div>
  )
}
