import { cloneElement, type ReactElement } from 'react'
import { CircleAlert } from 'lucide-react'
import type { ValidationError } from '../ConnectionFormTypes'

interface FieldWithErrorProps {
  field: string
  label: string
  errors?: ValidationError[]
  required?: boolean
  helpText?: string
  children: ReactElement<{
    id?: string
    'aria-invalid'?: boolean
    'aria-required'?: boolean
    'aria-describedby'?: string
  }>
}

export function FieldWithError({ field, label, errors, required, children, helpText }: FieldWithErrorProps) {
  const issue = errors?.find(error => error.field === field)
  const id = `field-${field}`
  const description = issue?.message || helpText
  return (
    <div className="connection-field">
      <label htmlFor={id}>{label}{required && <span aria-hidden="true" className="text-error ml-1">*</span>}</label>
      {cloneElement(children, {
        id,
        'aria-required': required,
        'aria-invalid': issue?.severity === 'error' || undefined,
        'aria-describedby': description ? `${id}-note` : undefined,
      })}
      {description && (
        <p id={`${id}-note`} className={!issue ? 'text-text-muted' : issue.severity === 'error' ? 'text-error' : 'text-warning'}>
          {issue && <CircleAlert size={13} />} {description}
        </p>
      )}
    </div>
  )
}
