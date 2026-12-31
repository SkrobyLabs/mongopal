import { useState } from 'react'
import {
  Binary,
  Braces,
  Brackets,
  CalendarDays,
  ChevronRight,
  CircleSlash,
  Hash,
  KeyRound,
  Shapes,
  ToggleLeft,
  Type,
} from 'lucide-react'
import type { SchemaField } from '../../utils/schemaUtils'

function fieldIcon(type: string) {
  if (type.includes(' | ')) return Shapes
  if (type.startsWith('Array')) return Brackets
  switch (type) {
    case 'ObjectId':
      return KeyRound
    case 'String':
      return Type
    case 'Int32':
    case 'Int64':
    case 'Decimal128':
    case 'Double':
      return Hash
    case 'Boolean':
      return ToggleLeft
    case 'Date':
    case 'Timestamp':
      return CalendarDays
    case 'Object':
      return Braces
    case 'Binary':
      return Binary
    case 'Null':
      return CircleSlash
    default:
      return Shapes
  }
}

function Presence({ percent }: { percent?: number }) {
  if (percent === undefined || !Number.isFinite(percent)) {
    return (
      <span className="text-text-muted" aria-label="Presence unavailable">
        —
      </span>
    )
  }
  return (
    <div className="schema-presence">
      <div aria-hidden="true">
        <span style={{ width: Math.min(100, Math.max(0, percent)) + '%' }} />
      </div>
      <span>{percent}%</span>
    </div>
  )
}

interface FieldProps {
  name: string
  field: SchemaField
  parent?: string
  depth?: number
}

function Field({ name, field, parent = '', depth = 0 }: FieldProps) {
  const [expanded, setExpanded] = useState(depth < 2)
  const nested = Object.entries(field.fields ?? {})
  const items = Object.entries(field.arrayType?.fields ?? {})
  const branch = !!(nested.length || items.length)
  // A quoted segment distinguishes a literal dot or brackets from a path.
  const quote = !name || /[.[\]"\\\s]/.test(name)
  const prefix = parent && !quote ? parent + '.' : parent
  const segment = quote ? '[' + JSON.stringify(name) + ']' : name
  const path = prefix + segment
  const Icon = branch ? ChevronRight : fieldIcon(field.type)
  const label = (
    <>
      <Icon size={15} className={branch && expanded ? 'rotate-90' : ''} />
      <span>
        <span className="text-text-muted">{prefix}</span>
        {segment}
      </span>
    </>
  )

  return (
    <>
      <tr
        className={branch ? 'cursor-pointer' : ''}
        onClick={
          branch
            ? () => {
                if (window.getSelection()?.isCollapsed !== false) setExpanded(!expanded)
              }
            : undefined
        }
      >
        <td>
          <div style={{ paddingLeft: Math.min(depth, 5) * 12 }}>
            {branch ? (
              <button
                className="structure-toggle font-mono"
                aria-expanded={expanded}
                aria-label={path}
                onClick={(event) => {
                  event.stopPropagation()
                  setExpanded(!expanded)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                    event.preventDefault()
                    setExpanded(event.key === 'ArrowRight')
                  }
                }}
              >
                {label}
              </button>
            ) : (
              <span className="structure-toggle font-mono">{label}</span>
            )}
          </div>
        </td>
        <td>{field.type}</td>
        <td>
          <Presence percent={field.occurrence} />
        </td>
      </tr>
      {expanded &&
        nested.map(([childName, child]) => (
          <Field key={childName} name={childName} field={child} parent={path} depth={depth + 1} />
        ))}
      {expanded &&
        items.map(([childName, child]) => (
          <Field
            key={childName}
            name={childName}
            field={child}
            parent={path + '[]'}
            depth={depth + 1}
          />
        ))}
    </>
  )
}

export default function SchemaFields({ fields }: { fields: Record<string, SchemaField> }) {
  const entries = Object.entries(fields)
  const nested = entries.some(([, field]) => field.fields || field.arrayType?.fields)
  return (
    <>
      <table className="structure-grid schema-fields" aria-label="Inferred collection fields">
        <colgroup>
          <col />
          <col />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Field path</th>
            <th scope="col">BSON type</th>
            <th scope="col">Presence</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([name, field]) => (
            <Field key={name} name={name} field={field} />
          ))}
        </tbody>
      </table>
      {nested && (
        <p className="schema-caption">
          Nested percentages use the sampled parent objects. For arrays, only the first element is
          sampled.
        </p>
      )}
    </>
  )
}
