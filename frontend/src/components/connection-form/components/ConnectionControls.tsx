import type { ReactNode } from 'react'
import { CircleAlert, Info, LockKeyhole, TriangleAlert } from 'lucide-react'

interface ToggleProps {
  field: string
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  testId?: string
}

export function Toggle({ field, checked, onChange, label, testId }: ToggleProps) {
  return (
    <input type="checkbox" id={`field-${field}`} className="connection-switch" checked={checked}
      aria-label={label} onChange={event => onChange(event.target.checked)} data-testid={testId} />
  )
}

type Tone = 'info' | 'private' | 'warning' | 'error'

export function Notice({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  const Icon = { info: Info, private: LockKeyhole, warning: TriangleAlert, error: CircleAlert }[tone]
  return (
    <div className={`connection-notice ${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      <Icon size={15} />
      <div>{children}</div>
    </div>
  )
}
