import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import {
  Braces, Check, ChevronRight, Contrast, Copy, Download, FileText, LockKeyhole,
  RotateCcw, Settings as SettingsIcon, ShieldCheck, SlidersHorizontal, Sparkles, Terminal,
} from 'lucide-react'
import { useDebug, DEBUG_SOURCE, type DebugLogEntry } from './contexts/DebugContext'
import PreferencesDialog from './PreferencesDialog'
import SettingsAppearance from './SettingsAppearance'
import ConfirmDialog from './ConfirmDialog'

export interface AppSettings {
  queryLimit: number
  queryTimeout: number // seconds, 0 = no timeout
  autoFormat: boolean
  confirmDelete: boolean
  wordWrap: boolean
  showLineNumbers: boolean
  freezeIdColumn: boolean
  // Large Document Handling (LDH)
  ldhWarningThresholdKB: number     // avg doc size warning threshold (KB)
  ldhFieldCountThreshold: number    // field count triggering auto-projection
  ldhMaxVisibleColumns: number      // max columns shown by default
  ldhMaxPagePayloadMB: number       // max page payload for adaptive page size (MB)
  ldhArrayDisplayLimit: number      // array elements shown before truncation
  ldhResponseSizeWarningMB: number  // response size estimate warning threshold (MB)
  // AI query assistant (F077) — the API key is NEVER stored here, only in the OS keyring
  aiEnabled: boolean
  aiModel: 'sonnet' | 'haiku'
}

const defaultSettings: AppSettings = {
  queryLimit: 50,
  queryTimeout: 30,
  autoFormat: true,
  confirmDelete: true,
  wordWrap: true,
  showLineNumbers: true,
  freezeIdColumn: false,
  // LDH defaults
  ldhWarningThresholdKB: 512,
  ldhFieldCountThreshold: 50,
  ldhMaxVisibleColumns: 30,
  ldhMaxPagePayloadMB: 10,
  ldhArrayDisplayLimit: 20,
  ldhResponseSizeWarningMB: 10,
  // AI defaults — disabled until the user opts in
  aiEnabled: false,
  aiModel: 'sonnet',
}

const STORAGE_KEY = 'mongopal-settings'

const pageSizes = [10, 25, 50, 100, 200, 500]
const timeouts = [0, 15, 30, 60, 120, 300]

const limits = [
  {
    key: 'ldhWarningThresholdKB', label: 'Average document size', unit: 'KB', min: 64, max: 16384,
    help: 'Warn when documents exceed this size on average.',
  },
  {
    key: 'ldhFieldCountThreshold', label: 'Field count threshold', unit: 'fields', min: 10, max: 500,
    help: 'Apply a projection above this many top-level fields.',
  },
  {
    key: 'ldhMaxVisibleColumns', label: 'Max visible columns', unit: 'columns', min: 5, max: 500,
    help: 'Use Columns to reveal additional fields in the table.',
  },
  {
    key: 'ldhMaxPagePayloadMB', label: 'Max page payload', unit: 'MB', min: 1, max: 100,
    help: 'Reduce page size to stay within this estimate.',
  },
  {
    key: 'ldhArrayDisplayLimit', label: 'Array display limit', unit: 'items', min: 5, max: 1000,
    help: 'Limit array previews when hovering over table cells.',
  },
  {
    key: 'ldhResponseSizeWarningMB', label: 'Response size warning', unit: 'MB', min: 1, max: 100,
    help: 'Warn before a query exceeds this estimated size.',
  },
] as const

export function loadSettings(): AppSettings {
  const settings = { ...defaultSettings }
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return settings
    const saved = JSON.parse(stored)
    if (!saved || typeof saved !== 'object') return settings
    // Keep unexpected keys (including any credentials) out of saved preferences.
    for (const key of ['autoFormat', 'confirmDelete', 'wordWrap', 'showLineNumbers', 'freezeIdColumn', 'aiEnabled'] as const) {
      if (typeof saved[key] === 'boolean') settings[key] = saved[key]
    }
    if (pageSizes.includes(saved.queryLimit)) settings.queryLimit = saved.queryLimit
    if (timeouts.includes(saved.queryTimeout)) settings.queryTimeout = saved.queryTimeout
    if (saved.aiModel === 'sonnet' || saved.aiModel === 'haiku') settings.aiModel = saved.aiModel
    for (const { key, min, max } of limits) {
      if (Number.isInteger(saved[key]) && saved[key] >= min && saved[key] <= max) settings[key] = saved[key]
    }
  } catch (err) {
    console.error('Failed to load settings:', err)
  }
  return settings
}

export function saveSettings(settings: AppSettings): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    window.dispatchEvent(new Event('mongopal-settings-changed'))
    return true
  } catch (err) {
    console.error('Failed to save settings:', err)
    return false
  }
}

interface TabContentProps {
  settings: AppSettings
  onChange: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void
}

interface ToggleSettingProps {
  checked: boolean
  onChange: (event: ChangeEvent<HTMLInputElement>) => void
  label: string
  description: string
}

function ToggleSetting({ checked, onChange, label, description }: ToggleSettingProps) {
  const id = useId()
  return (
    <label className="settings-row cursor-pointer">
      <span>
        <strong id={id}>{label}</strong>
        <span id={id + '-help'} className="settings-help">{description}</span>
      </span>
      <input type="checkbox" className="settings-switch" checked={checked} onChange={onChange}
        aria-labelledby={id} aria-describedby={id + '-help'} />
    </label>
  )
}

function GeneralTab({ settings, onChange }: TabContentProps) {
  const limit = useId()
  const timeout = useId()
  return (
    <div className="space-y-5">
      <div className="settings-field">
        <label htmlFor={limit}>Default query limit</label>
        <select id={limit} className="input" value={settings.queryLimit} aria-describedby={limit + '-help'}
          onChange={event => onChange('queryLimit', Number(event.target.value))}>
          {pageSizes.map(size => <option key={size} value={size}>{size} documents</option>)}
        </select>
        <p id={limit + '-help'} className="settings-help">Documents per page in new collection tabs.</p>
      </div>
      <div className="settings-field">
        <label htmlFor={timeout}>Query timeout</label>
        <select id={timeout} className="input" value={settings.queryTimeout} aria-describedby={timeout + '-help'}
          onChange={event => onChange('queryTimeout', Number(event.target.value))}>
          {timeouts.map(seconds => (
            <option key={seconds} value={seconds}>
              {seconds === 0 ? 'No timeout' : seconds < 60 ? seconds + ' seconds' : seconds === 60 ? '1 minute' : seconds / 60 + ' minutes'}
            </option>
          ))}
        </select>
        <p id={timeout + '-help'} className="settings-help">Cancel queries that run longer than this.</p>
      </div>
    </div>
  )
}

function EditorTab({ settings, onChange }: TabContentProps) {
  const sample = JSON.stringify({ ref: 'NS-1048', total: 124.5 }, null, settings.autoFormat ? 2 : 0)
  return (
    <div className="space-y-4">
      <div className="settings-group">
        <ToggleSetting checked={settings.freezeIdColumn} onChange={event => onChange('freezeIdColumn', event.target.checked)}
          label="Freeze _id column" description="Keep _id in view when scrolling across results." />
        <ToggleSetting checked={settings.autoFormat} onChange={event => onChange('autoFormat', event.target.checked)}
          label="Auto-format JSON" description="Indent JSON when opening a document." />
        <ToggleSetting checked={settings.wordWrap} onChange={event => onChange('wordWrap', event.target.checked)}
          label="Word wrap in editor" description="Wrap long lines to fit the editor." />
        <ToggleSetting checked={settings.showLineNumbers} onChange={event => onChange('showLineNumbers', event.target.checked)}
          label="Show line numbers" description="Number lines in the query and document editors." />
      </div>
      <div className="settings-sample" role="figure" aria-label="Document preview">
        <code style={{ whiteSpace: settings.wordWrap ? 'pre-wrap' : 'pre' }}>
          {sample.split('\n').map((line, index) => (
            <span key={index} className="block">
              {settings.showLineNumbers && <i aria-hidden="true">{index + 1}</i>}
              {line}
            </span>
          ))}
        </code>
      </div>
    </div>
  )
}

function SafetyTab({ settings, onChange }: TabContentProps) {
  return (
    <div className="space-y-4">
      <div className="settings-group">
        <ToggleSetting checked={settings.confirmDelete} onChange={event => onChange('confirmDelete', event.target.checked)}
          label="Confirm before delete"
          description="Show the document and delete statement for review. A final confirmation is always required." />
      </div>
      <div className="settings-note">
        <ShieldCheck size={16} />
        <p>Connection safety rules still apply. Edit a connection to change read-only access, the deletion delay or the requirement to type <code>DELETE</code>.</p>
      </div>
    </div>
  )
}

function LimitSetting({ limit, value, onChange }: {
  limit: typeof limits[number]
  value: number
  onChange: (value: number) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const { min, max, label, unit, help } = limit
  const invalid = draft !== null && (!Number.isInteger(Number(draft)) || Number(draft) < min || Number(draft) > max)

  return (
    <div className="settings-row">
      <div>
        <label htmlFor={id}><strong>{label}</strong></label>
        <span className="settings-help" id={id + '-help'}>
          {invalid ? <span role="alert" className="text-error">Enter a whole number from {min} to {max}.</span> : help}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <input id={id} type="number" className="input" min={min} max={max} step={1}
          value={draft ?? value} aria-invalid={invalid} aria-describedby={id + '-help ' + id + '-unit'}
          onChange={event => {
            // Allow an empty or partial value (e.g. 6 on the way to 64) without publishing it.
            const next = event.target.valueAsNumber
            setDraft(event.target.value)
            if (Number.isInteger(next) && next >= min && next <= max) onChange(next)
          }}
          onBlur={() => setDraft(null)}
        />
        <span id={id + '-unit'} className="settings-unit">{unit}</span>
      </div>
    </div>
  )
}

function LargeDocumentTab({ settings, onChange }: TabContentProps) {
  return (
    <div className="settings-group settings-limits">
      {limits.map(limit => (
        <LimitSetting key={limit.key} limit={limit} value={settings[limit.key]}
          onChange={value => onChange(limit.key, value)} />
      ))}
    </div>
  )
}

const keyStatuses = {
  env: 'Set from environment variable',
  configured: 'Configured (stored in OS keyring)',
  not_set: 'Not set',
  error: 'Keyring error — could not read stored key',
  unknown: 'Checking…',
}

type AIKeyStatus = keyof typeof keyStatuses

async function readKeyStatus(): Promise<AIKeyStatus> {
  try {
    const status = await window.go?.main?.App?.GetAIAPIKeyStatus?.()
    if (status === 'env' || status === 'configured' || status === 'not_set') return status
  } catch {
    // A read failure must never be reported as an empty keyring.
  }
  return 'error'
}

function AITab({ settings, onChange }: TabContentProps) {
  const [keyStatus, setKeyStatus] = useState<AIKeyStatus>('unknown')
  const [keyInput, setKeyInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const modelId = useId()
  const keyId = useId()
  const keyRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    void readKeyStatus().then(status => { if (active) setKeyStatus(status) })
    return () => { active = false }
  }, [])

  async function updateKey(clear: boolean) {
    setConfirmClear(false)
    if (busy || keyStatus === 'env' || keyStatus === 'unknown' || (!clear && !keyInput.trim())) return
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const app = window.go?.main?.App
      if (clear) {
        if (!app?.ClearAIAPIKey) throw new Error()
        await app.ClearAIAPIKey()
      } else {
        if (!app?.SetAIAPIKey) throw new Error()
        await app.SetAIAPIKey(keyInput.trim())
      }
      setKeyInput('')
      setMessage(clear ? 'API key cleared' : 'API key saved')
      setKeyStatus(await readKeyStatus())
    } catch {
      // Do not echo native error strings that may contain key material.
      setError(clear ? 'Could not clear the key from the OS keyring.' : 'Could not save the key to the OS keyring.')
    } finally {
      setBusy(false)
      if (clear) requestAnimationFrame(() => keyRef.current?.focus())
    }
  }

  return (
    <div className="space-y-4">
      <div className="settings-group">
        <ToggleSetting checked={settings.aiEnabled} onChange={event => onChange('aiEnabled', event.target.checked)}
          label="Enable AI query assistant" description="Show Ask AI in the query editor." />
      </div>
      <div className="settings-field">
        <label htmlFor={modelId}>Model</label>
        <select id={modelId} className="input" value={settings.aiModel}
          onChange={event => onChange('aiModel', event.target.value === 'haiku' ? 'haiku' : 'sonnet')}>
          <option value="sonnet">Sonnet (higher quality)</option>
          <option value="haiku">Haiku (faster, cheaper)</option>
        </select>
      </div>
      <div className="settings-field">
        <label htmlFor={keyId}>Anthropic API key</label>
        {keyStatus === 'env' ? (
          <p className="settings-help">The key comes from <code>ANTHROPIC_API_KEY</code> and cannot be changed here.</p>
        ) : (
          <div className="flex items-center gap-2">
            <input
              ref={keyRef} id={keyId} type="password" className="input flex-1 min-w-0" placeholder="sk-ant-..."
              value={keyInput} aria-describedby={keyId + '-status'} disabled={busy || keyStatus === 'unknown'}
              onChange={event => {
                setKeyInput(event.target.value)
                setMessage('')
                setError('')
              }}
              autoComplete="off" spellCheck={false} autoCapitalize="none"
            />
            <button className="btn btn-primary" onClick={() => updateKey(false)}
              disabled={busy || keyStatus === 'unknown' || !keyInput.trim()}>Set</button>
            {keyStatus === 'configured' && (
              <button className="btn btn-ghost" onClick={() => setConfirmClear(true)} disabled={busy}>Clear</button>
            )}
          </div>
        )}
        <div id={keyId + '-status'} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" role="status">
          <LockKeyhole size={13} className="text-text-muted" />
          <span className={keyStatus === 'error' ? 'text-error' : 'text-text-muted'}>{keyStatuses[keyStatus]}</span>
          {message && <span className="text-primary">{message}</span>}
        </div>
        {error && <p role="alert" className="text-error">{error}</p>}
      </div>
      <div className="settings-note">
        <ShieldCheck size={16} />
        <p>When you generate a query, Anthropic receives your prompt, the collection name and the inferred schema (field names, types and frequency). MongoPal does not add document values, connection URIs or database credentials.</p>
      </div>
      <ConfirmDialog open={confirmClear} danger title="Clear Anthropic API key?"
        message="This removes the saved key from the OS keyring. You’ll need to set a key again to generate queries."
        confirmLabel="Clear key" onCancel={() => setConfirmClear(false)} onConfirm={() => updateKey(true)} />
    </div>
  )
}

function LogEntry({ log }: { log: DebugLogEntry }) {
  const [expanded, setExpanded] = useState(false)
  const hasDetails = log.details != null
  const source = log.source === DEBUG_SOURCE.BACKEND ? 'BE' : 'FE'
  const line = (
    <>
      {hasDetails ? <ChevronRight size={14} className={expanded ? 'rotate-90' : ''} /> : <span className="w-3.5 shrink-0" />}
      <span className="text-text-muted">{source}</span>
      <time className="text-text-muted" dateTime={log.timestamp}>
        {new Date(log.timestamp).toLocaleTimeString(undefined, { hour12: false })}
      </time>
      <span className="text-primary">[{log.category}]</span>
      <span className="min-w-0 text-text">{log.message}</span>
    </>
  )
  const classes = 'flex w-full items-start gap-2 px-2 py-1.5 text-left'
  return (
    <li className="settings-log">
      {hasDetails ? (
        <button className={classes + ' hover:bg-surface-hover'} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {line}
        </button>
      ) : <div className={classes}>{line}</div>}
      {expanded && <pre className="whitespace-pre-wrap px-7 pb-2">{JSON.stringify(log.details, null, 2)}</pre>}
    </li>
  )
}

function DeveloperTab() {
  const { isDebugEnabled, toggleDebug, logs, clearLogs } = useDebug()
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  async function exportLogs(copy: boolean) {
    setError('')
    try {
      const text = JSON.stringify(logs.map(({ timestamp, source, category, message, details }) => ({
        timestamp, source: source || DEBUG_SOURCE.FRONTEND, category, message, details: details ?? undefined,
      })), null, 2)
      if (copy) {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        return
      }
      const filename = 'mongopal-debug-logs-' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '.json'
      const app = window.go?.main?.App
      if (app?.SaveDebugLogs) {
        await app.SaveDebugLogs(text, filename)
      } else {
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        link.click()
        URL.revokeObjectURL(url)
      }
    } catch {
      setError(copy ? 'Could not copy logs to the clipboard.' : 'Could not save the log file.')
    }
  }

  return (
    <div className="space-y-4">
      <div className="settings-group">
        <ToggleSetting checked={isDebugEnabled} onChange={toggleDebug}
          label="Debug logging" description="Capture detailed logs here and in the browser console." />
      </div>
      <div>
        <div className="flex items-center flex-wrap gap-2 mb-2 min-h-[30px]">
          <h4 className="font-semibold">Debug Logs</h4>
          <span className="settings-help mr-auto">{logs.length} {logs.length === 1 ? 'entry' : 'entries'}</span>
          {logs.length > 0 && (
            <>
              <button className="btn btn-ghost" title="Copy all logs to clipboard" onClick={() => exportLogs(true)}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
              </button>
              <button className="btn btn-ghost" title="Save logs to file" onClick={() => exportLogs(false)}>
                <Download size={14} /> Save
              </button>
              <button className="btn btn-ghost" onClick={() => {
                setError('')
                clearLogs()
              }}>Clear</button>
            </>
          )}
        </div>
        {error && <p className="text-error mb-2" role="alert">{error}</p>}
        <div className="bg-background rounded-lg border border-border h-56 overflow-y-auto select-text"
          role="region" aria-label="Debug log entries" tabIndex={logs.length ? 0 : undefined}>
          {logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 h-full text-text-muted">
              <Terminal size={20} />
              <p>{isDebugEnabled ? 'No logs yet. Interact with the app to generate logs.' : 'Enable debug logging to see logs here.'}</p>
            </div>
          ) : (
            <ul className="divide-y divide-border-light text-xs font-mono">
              {logs.map(log => <LogEntry log={log} key={log.id} />)}
            </ul>
          )}
        </div>
        {(isDebugEnabled || logs.length > 0) && (
          <p className="settings-help mt-2">Expand entries for details. Review logs for sensitive information before sharing.</p>
        )}
      </div>
    </div>
  )
}

const sections = [
  { id: 'general', label: 'General', icon: SlidersHorizontal, content: GeneralTab },
  { id: 'appearance', label: 'Appearance', icon: Contrast, content: ({ settings }: TabContentProps) => <SettingsAppearance lineNumbers={settings.showLineNumbers} /> },
  { id: 'editor', label: 'Editor', icon: Terminal, content: EditorTab },
  { id: 'safety', label: 'Safety', icon: ShieldCheck, content: SafetyTab },
  { id: 'largedoc', label: 'Large documents', icon: FileText, content: LargeDocumentTab },
  { id: 'ai', label: 'AI assistant', icon: Sparkles, content: AITab },
  { id: 'developer', label: 'Developer', icon: Braces, content: DeveloperTab },
]

export interface SettingsProps {
  onClose: () => void
}

export default function Settings({ onClose }: SettingsProps) {
  const [section, setSection] = useState(sections[1])
  const [settings, setSettings] = useState(loadSettings)
  const [feedback, setFeedback] = useState<'saved' | 'error' | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const contentId = useId()
  const Content = section.content

  useEffect(() => () => clearTimeout(timer.current), [])

  function update(next: AppSettings) {
    clearTimeout(timer.current)
    if (!saveSettings(next)) {
      setFeedback('error')
      return
    }
    setSettings(next)
    setFeedback('saved')
    timer.current = setTimeout(() => setFeedback(null), 1500)
  }

  function navigate(event: KeyboardEvent<HTMLElement>) {
    const index = sections.indexOf(section)
    const count = sections.length
    const positions: Record<string, number> = {
      Home: 0, End: count - 1,
      ArrowDown: (index + 1) % count, ArrowRight: (index + 1) % count,
      ArrowUp: (index + count - 1) % count, ArrowLeft: (index + count - 1) % count,
    }
    const next = positions[event.key]
    if (next == null) return
    event.preventDefault()
    setSection(sections[next])
    event.currentTarget.querySelectorAll('button')[next]?.focus()
  }

  return (
    <PreferencesDialog title="Settings" icon={SettingsIcon} className="settings-dialog" onClose={onClose}
      status={feedback === 'error' ? (
        <p role="alert" className="text-error">Could not save settings.</p>
      ) : (
        <span className={`inline-flex items-center gap-1 text-xs text-primary ${feedback === 'saved' ? 'opacity-100' : 'opacity-0'}`}
          role="status" aria-hidden={feedback !== 'saved'}>
          <Check size={14} /><span>Saved</span>
        </span>
      )}
      footer={(
        <>
          <button className="btn btn-ghost mr-auto" onClick={() => update(defaultSettings)}
            title="Reset query, editor, safety, large document and AI preferences. Theme, fonts, debug logging and the API key stay unchanged.">
            <RotateCcw size={15} /> Reset to defaults
          </button>
          <button className="btn btn-primary" onClick={onClose}>Done</button>
        </>
      )}>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections" onKeyDown={navigate}>
          {sections.map(item => (
            <button key={item.id} onClick={() => setSection(item)}
              aria-current={item === section ? 'page' : undefined} aria-controls={contentId}
              data-dialog-initial={item === section || undefined} tabIndex={item === section ? 0 : -1}>
              <item.icon size={16} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <section key={section.id} id={contentId} aria-labelledby={contentId + '-title'} className="settings-content">
          <h3 id={contentId + '-title'}>{section.label}</h3>
          <Content settings={settings} onChange={(key, value) => update({ ...settings, [key]: value })} />
        </section>
      </div>
    </PreferencesDialog>
  )
}
