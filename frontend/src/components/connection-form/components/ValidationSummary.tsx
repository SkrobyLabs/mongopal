import type { ValidationError, TabId } from '../ConnectionFormTypes'
import { StickyErrorBanner } from './StickyErrorBanner'

interface ValidationSummaryProps {
  errors: ValidationError[]
  onJumpToError: (tabId: TabId, field: string) => void
}

export function ValidationSummary({ errors, onJumpToError }: ValidationSummaryProps) {
  if (!errors.length) return null
  return (
    <section className="connection-validation" aria-label="Validation">
      <StickyErrorBanner errors={errors} onJumpToError={onJumpToError} />
      {errors.length > 1 && (
        <div className="connection-error-list">
          {errors.map(issue => (
            <button key={issue.field} onClick={() => onJumpToError(issue.tab, issue.field)}>
              <span className={issue.severity === 'error' ? 'text-error' : 'text-warning'}>{issue.tab}</span>
              {issue.message}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
