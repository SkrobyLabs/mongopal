import { useMemo, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { useNotification } from '../NotificationContext'
import { CopyButton } from './Controls'

type RawSource = 'serverStatus' | 'replSetGetStatus'

interface RawProps {
  serverStatus?: string
  replSetGetStatus?: string
  source: RawSource
  setSource: (source: RawSource) => void
  search: string
  setSearch: (text: string) => void
}

interface RawNodeProps {
  name?: string
  value: unknown
  search: string
}

// Keep complete matching subtrees and only the ancestors leading to them.
// Work on entries so that filtering an array preserves its original indices.
interface Match {
  name: string
  value: unknown
  children?: Match[]
}

function matchingEntries(value: object, search: string): Match[] {
  const matches: Match[] = []
  for (const [name, child] of Object.entries(value)) {
    if (name.toLowerCase().includes(search)) {
      matches.push({ name, value: child })
    } else if (child && typeof child === 'object') {
      const children = matchingEntries(child, search)
      if (children.length) matches.push({ name, value: child, children })
    }
  }
  return matches
}

function RawNode({ name, value, search, children }: RawNodeProps & { children?: Match[] }) {
  const { notify } = useNotification()
  const [open, setOpen] = useState(name === undefined || !!children)
  const matches = search && name?.toLowerCase().includes(search)
  const key =
    name === undefined ? null : (
      <span className={matches ? 'server-match' : 'text-text-secondary'}>
        {JSON.stringify(name)}:
      </span>
    )

  if (value === null || typeof value !== 'object') {
    return (
      <div className="server-leaf">
        {key}
        <button
          className={typeof value === 'string' ? 'text-primary' : 'text-info'}
          title="Click to copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(String(value))
              notify.success('Copied to clipboard')
            } catch {
              notify.error('Failed to copy to clipboard')
            }
          }}
        >
          {JSON.stringify(value)}
        </button>
      </div>
    )
  }

  const array = Array.isArray(value)
  const entries: Match[] =
    children ?? Object.entries(value).map(([name, value]) => ({ name, value }))
  const close = array ? ']' : '}'
  return (
    <div>
      <button
        className="server-branch"
        onClick={() => setOpen(!open)}
        aria-label={name ?? 'Diagnostics'}
        aria-expanded={open}
      >
        <ChevronRight size={14} className={open ? 'rotate-90' : ''} />
        {key}
        <span className="text-text-muted">
          {array ? '[' : '{'}
          {!open && ` … ${entries.length} ${array ? 'items' : 'keys'} ${close}`}
        </span>
      </button>
      {open && (
        <>
          <div className="server-children">
            {entries.map((item) => (
              <RawNode key={item.name} search={search} {...item} />
            ))}
          </div>
          <span className="text-text-muted">{close}</span>
        </>
      )}
    </div>
  )
}

export default function ServerRaw({
  serverStatus,
  replSetGetStatus,
  source,
  setSource,
  search,
  setSearch,
}: RawProps) {
  const selected = source === 'replSetGetStatus' && replSetGetStatus ? source : 'serverStatus'
  const raw = selected === 'serverStatus' ? serverStatus : replSetGetStatus
  const result = useMemo(() => {
    if (!raw) return
    try {
      return JSON.parse(raw) as unknown
    } catch {
      return
    }
  }, [raw])
  const query = search.trim().toLowerCase()
  const matches = useMemo(
    () =>
      query && result && typeof result === 'object' ? matchingEntries(result, query) : undefined,
    [result, query]
  )

  return (
    <div className="server-raw">
      <div className="server-search">
        <select
          className="input"
          value={selected}
          aria-label="Raw data source"
          onChange={(event) => {
            setSource(event.target.value as RawSource)
            setSearch('')
          }}
        >
          <option value="serverStatus">serverStatus</option>
          {replSetGetStatus && <option value="replSetGetStatus">replSetGetStatus</option>}
        </select>
        <label className="relative min-w-0 flex-1">
          <Search size={14} className="absolute left-2.5 top-2.5 text-text-muted" />
          <input
            className="input"
            type="search"
            aria-label="Search keys"
            placeholder="Search keys..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            disabled={result === undefined}
          />
        </label>
        {raw && <CopyButton label="Copy raw data" content={() => raw} compact />}
      </div>
      {result === undefined ? (
        raw ? (
          <pre className="whitespace-pre-wrap break-all">{raw}</pre>
        ) : (
          <p className="structure-message">No data available</p>
        )
      ) : matches?.length === 0 ? (
        <p className="structure-message" role="status">
          No matching keys
        </p>
      ) : (
        <div className="server-tree" role="region" tabIndex={0} aria-label="Raw diagnostics">
          <RawNode key={selected + ':' + query} value={result} search={query} children={matches} />
        </div>
      )}
    </div>
  )
}
