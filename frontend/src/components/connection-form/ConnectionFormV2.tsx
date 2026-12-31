import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Check, CircleAlert, CircleCheck, LoaderCircle, Server, X } from 'lucide-react'
import type { Folder, SavedConnection } from '../contexts/ConnectionContext'
import { DEFAULT_FORM_DATA, type ConnectionFormData, type TabId, type FormMode, type TestConnectionResult } from './ConnectionFormTypes'
import { generateURIFromForm, parseURIIntoForm } from './ConnectionFormURIUtils'
import { validateForm, countErrorsPerTab } from './ConnectionFormValidation'
import { buildExtendedConnection, displayError, restoreConnection, type ExtendedConnection } from './connectionData'
import { TabNavigation } from './components/TabNavigation'
import { ModeToggle } from './components/ModeToggle'
import { ValidationSummary } from './components/ValidationSummary'
import { Notice, Toggle } from './components/ConnectionControls'
import { ConnectionURI, ParseURI } from './components/ConnectionURI'
import { ConnectionTab } from './tabs/ConnectionTab'
import { AuthenticationTab } from './tabs/AuthenticationTab'
import { NetworkTab } from './tabs/NetworkTab'
import { OptionsTab } from './tabs/OptionsTab'
import { SafetyTab } from './tabs/SafetyTab'
import { AppearanceTab } from './tabs/AppearanceTab'
import ConnectionShareOverlay from './components/ConnectionShareOverlay'
import './connections.css'

interface ConnectionFormV2Props {
  connection?: (SavedConnection & { lastAccessedAt?: string | Date }) | ExtendedConnection
  folders: Folder[]
  onSave: (connection: ExtendedConnection) => Promise<void>
  onCancel: () => void
  onImported?: () => void
  openUriImport?: boolean
  saveAndConnect?: boolean
}

const sections = [
  ['connection', 'Connection'], ['authentication', 'Authentication'], ['network', 'Network'],
  ['options', 'Options'], ['safety', 'Safety'], ['appearance', 'Appearance'],
] as const

type Secret = 'password' | 'sshPassword' | 'sshPassphrase' | 'socks5Password' | 'tlsKeyPassword'

export function ConnectionFormV2({
  connection, folders, onSave, onCancel, onImported, openUriImport = false, saveAndConnect = false,
}: ConnectionFormV2Props) {
  const [data, setData] = useState<ConnectionFormData>(() => ({
    ...DEFAULT_FORM_DATA,
    id: connection?.id ?? crypto.randomUUID(),
    name: connection?.name || '',
    folderId: connection?.folderId || '',
    color: connection?.color || DEFAULT_FORM_DATA.color,
    readOnly: !!connection?.readOnly,
  }))
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>(connection ? 'loading' : 'ready')
  const [stored, setStored] = useState<Partial<Record<Secret, boolean>>>({})
  const [mode, setMode] = useState<FormMode>(openUriImport ? 'uri' : 'form')
  const [activeTab, setActiveTab] = useState<TabId>('connection')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [overlay, setOverlay] = useState<'parse' | 'import' | 'export' | null>(openUriImport ? 'parse' : null)
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null)
  const [isTesting, setIsTesting] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const revision = useRef(0)
  const connectionId = connection?.id

  useEffect(() => {
    if (!connectionId) return
    let cancelled = false
    async function load(id: string) {
      setLoadState('loading')
      try {
        const saved = await window.go?.main?.App?.GetExtendedConnection?.(id)
        if (cancelled) return
        if (!saved) throw new Error('Connection unavailable')
        const restored = restoreConnection(saved)
        setData(restored)
        setStored({
          password: /^mongodb(?:\+srv)?:\/\/[^/@]*:[^/@]+@/.test(saved.mongoUri),
          sshPassword: !!saved.sshPassword,
          sshPassphrase: !!saved.sshPassphrase,
          socks5Password: !!saved.socks5Password,
          tlsKeyPassword: !!saved.tlsKeyPassword,
        })
        setShowAdvanced(restored.sshEnabled || restored.socks5Enabled || restored.tlsEnabled ||
          restored.compressors.length > 0 || restored.hosts.length > 1)
        setLoadState('ready')
      } catch {
        if (!cancelled) setLoadState('error')
      }
    }
    void load(connectionId)
    return () => { cancelled = true }
  }, [connectionId])

  async function loadSecret(field: Secret): Promise<string> {
    if (!connectionId) return ''
    const saved = await window.go?.main?.App?.GetExtendedConnection(connectionId)
    if (!saved) throw new Error('Connection unavailable')
    return (field === 'password' ? parseURIIntoForm(saved.mongoUri).password : saved[field]) || ''
  }

  function onChange(updates: Partial<ConnectionFormData>) {
    revision.current++
    setTestResult(null)
    setSaveError(false)
    setData(previous => ({ ...previous, ...updates }))
  }

  const errors = useMemo(() => validateForm(data, stored), [data, stored])
  const counts = countErrorsPerTab(errors)
  const tabs = sections.map(([id, label]) => ({
    id, label, errorCount: counts[id].errors, warningCount: counts[id].warnings,
  }))
  const ready = loadState === 'ready'
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    // Editing loads asynchronously. Move from the loading heading into the
    // form only if the user hasn't already moved to another control.
    if (ready && document.activeElement === title.current) {
      document.getElementById('field-name')?.focus()
    }
  }, [ready])
  const tabProps = { data, errors: errors.filter(issue => issue.tab === activeTab), onChange }
  const jumpToError = useCallback((tab: TabId, field: string) => {
    setMode('form')
    if (['network', 'options', 'authentication'].includes(tab)) setShowAdvanced(true)
    setActiveTab(tab)
    requestAnimationFrame(() => {
      const input = document.getElementById(`field-${field}`)
      input?.focus()
      input?.scrollIntoView?.({ block: 'nearest' })
    })
  }, [])

  const save = useCallback(async () => {
    if (isSaving || !ready) return
    const issue = errors.find(error => error.severity === 'error')
    if (issue) return jumpToError(issue.tab, issue.field)
    setSaveError(false)
    setIsSaving(true)
    try {
      await onSave(buildExtendedConnection(data, generateURIFromForm(data), connection?.createdAt, connection?.lastAccessedAt))
    } catch {
      setSaveError(true)
    } finally {
      setIsSaving(false)
    }
  }, [isSaving, ready, errors, jumpToError, data, onSave, connection])

  const test = useCallback(async () => {
    if (isTesting || isSaving || !ready) return
    const version = revision.current
    setIsTesting(true)
    setTestResult(null)
    try {
      const result = await window.go?.main?.App?.TestConnection(generateURIFromForm(data), connectionId || '')
      if (revision.current === version) setTestResult(result || { success: false, error: 'No response from server' })
    } catch (error) {
      if (revision.current === version) setTestResult({ success: false, error: displayError(error, 'Check the connection settings and try again.') })
    } finally {
      setIsTesting(false)
    }
  }, [data, connectionId, isSaving, isTesting, ready])

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return
      if (overlay && overlay !== 'parse') return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (overlay) setOverlay(null)
        else if (!isSaving) onCancel()
        return
      }
      if (overlay || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
      if (event.key === 's') {
        event.preventDefault()
        void save()
      } else if (event.key === 't') {
        event.preventDefault()
        void test()
      } else if (mode === 'form' && (event.key === '[' || event.key === ']')) {
        event.preventDefault()
        const index = sections.findIndex(([id]) => id === activeTab)
        const next = sections[index + (event.key === '[' ? -1 : 1)]
        if (next) {
          setActiveTab(next[0])
          document.getElementById(`connection-tab-${next[0]}`)?.focus()
        }
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [overlay, activeTab, mode, save, test, isSaving, onCancel])

  return (
    <div className="dialog-backdrop connection-backdrop fixed inset-0 z-50 flex items-center justify-center">
      <div className="dialog-panel connection-panel connection-form" role="dialog" aria-modal="true"
        aria-labelledby="connection-title" style={{ display: overlay ? 'none' : undefined }}>
        <header className="dialog-header">
          <span className="dialog-mark"><Server size={16} /></span>
          <h2 className="dialog-title flex-1 flex items-center min-w-0 gap-2" id="connection-title"
            ref={title} tabIndex={-1} data-dialog-initial={!ready || undefined}>
            <span className="shrink-0">{connection ? 'Edit Connection' : 'New Connection'}</span>
            {connection && <span className="truncate" title={connection.name}>· {connection.name}</span>}
          </h2>
          {mode === 'form' && <label className="connection-advanced">
            <Toggle field="advanced" testId="advanced-toggle" label="Advanced" checked={showAdvanced} onChange={setShowAdvanced} />
            <span>Advanced</span>
          </label>}
          <ModeToggle mode={mode} onModeChange={setMode} />
          <button onClick={onCancel} className="icon-btn" disabled={isSaving} title="Close" aria-label="Close connection form"><X size={17} /></button>
        </header>
        {mode === 'form' && <TabNavigation tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab} />}
        <div className="connection-form-body" key={mode === 'form' ? activeTab : mode}
          id="connection-settings" role={mode === 'form' ? 'tabpanel' : undefined}
          aria-labelledby={mode === 'form' ? `connection-tab-${activeTab}` : undefined}>
          {loadState === 'loading' && <p role="status">Loading connection settings…</p>}
          {loadState === 'error' && <Notice tone="error">Unable to load this connection. Reopen it to try again.</Notice>}
          {ready && mode === 'uri' && (
            <ConnectionURI data={data} saved={!!connection} passwordExists={!!stored.password} loadPassword={() => loadSecret('password')}
              onParse={() => setOverlay('parse')} onShare={setOverlay} />
          )}
          {ready && mode === 'form' && (
            <fieldset disabled={isSaving}>
              {activeTab === 'connection' && <ConnectionTab {...tabProps} folders={folders} />}
              {activeTab === 'authentication' && (
                <AuthenticationTab {...tabProps} passwordExists={stored.password} showAdvanced={showAdvanced}
                  onLoadPassword={() => loadSecret('password')} />
              )}
              {activeTab === 'network' && (
                <NetworkTab {...tabProps} showAdvanced={showAdvanced} onEnableAdvanced={() => setShowAdvanced(true)}
                  sshPasswordExists={stored.sshPassword} onLoadSSHPassword={() => loadSecret('sshPassword')}
                  sshPassphraseExists={stored.sshPassphrase} onLoadSSHPassphrase={() => loadSecret('sshPassphrase')}
                  socks5PasswordExists={stored.socks5Password} onLoadSOCKS5Password={() => loadSecret('socks5Password')}
                  tlsKeyPasswordExists={stored.tlsKeyPassword} onLoadTLSKeyPassword={() => loadSecret('tlsKeyPassword')} />
              )}
              {activeTab === 'options' && <OptionsTab {...tabProps} showAdvanced={showAdvanced} />}
              {activeTab === 'safety' && <SafetyTab {...tabProps} />}
              {activeTab === 'appearance' && <AppearanceTab {...tabProps} folders={folders} initialColor={connection?.color} errors={errors} />}
            </fieldset>
          )}
        </div>

        {ready && <ValidationSummary errors={errors} onJumpToError={jumpToError} />}
        {saveError && <div className="connection-feedback"><Notice tone="error">Unable to save this connection. Check the connection details and try again.</Notice></div>}
        {testResult && <TestResult result={testResult} onDismiss={() => setTestResult(null)} />}
        <footer className="dialog-footer">
          <button className="btn btn-secondary mr-auto" disabled={!ready || isTesting || isSaving}
            title="Test Connection (Cmd/Ctrl+T)" onClick={test}>
            {isTesting ? <LoaderCircle size={15} className="animate-spin" /> : <Activity size={16} />}
            {isTesting ? 'Testing...' : 'Test Connection'}
          </button>
          <button className="btn btn-secondary" title="Cancel (Esc)" onClick={onCancel} disabled={isSaving}>Cancel</button>
          <button className="btn btn-primary" disabled={!ready || errors.some(issue => issue.severity === 'error') || isSaving}
            title={`${saveAndConnect ? 'Save and connect' : 'Save Connection'} (Cmd/Ctrl+S)`} onClick={save}>
            <Check size={15} />
            {isSaving ? 'Saving...' : saveAndConnect ? 'Save & Connect' : 'Save Connection'}
          </button>
        </footer>
      </div>
      {overlay === 'parse' && (
        <ParseURI onCancel={() => setOverlay(null)} onParse={settings => {
          onChange(settings)
          if (settings.sshEnabled || settings.socks5Enabled || settings.tlsEnabled || settings.compressors?.length) setShowAdvanced(true)
          setOverlay(null)
          setActiveTab('connection')
          setMode('form')
        }} />
      )}
      {overlay === 'export' && connection && (
        <ConnectionShareOverlay mode="export" initialFormat="encrypted" connectionId={connection.id}
          connectionName={connection.name} readOnly={connection.readOnly} onClose={() => setOverlay(null)} />
      )}
      {overlay === 'import' && (
        <ConnectionShareOverlay mode="import" initialFormat="encrypted" onClose={() => setOverlay(null)}
          onImported={multiple => {
            onImported?.()
            if (!multiple) {
              setOverlay(null)
              setMode('form')
            }
          }} />
      )}
    </div>
  )
}

function TestResult({ result, onDismiss }: { result: TestConnectionResult; onDismiss: () => void }) {
  const Icon = result.success ? CircleCheck : CircleAlert
  return (
    <section className="connection-result" aria-label="Test result" role="status">
      <Icon size={16} className={result.success ? 'text-primary' : 'text-error'} />
      <div className="flex-1 min-w-0 select-text">
        <strong>{result.success ? 'Connection successful' : 'Connection failed'}</strong>
        <div className="text-xs text-text-secondary flex flex-wrap gap-x-3 gap-y-1">
          {result.success ? <>
            {result.serverVersion && <span>MongoDB {result.serverVersion}</span>}
            {result.topology && <span className="capitalize">{result.topology}</span>}
            {result.replicaSet && <span>Replica set {result.replicaSet}</span>}
            {result.tlsEnabled && <span>TLS</span>}
          </> : <>
            <span>{displayError(result.error, 'Check the connection settings and try again.')}</span>
            {result.hint && <span>{displayError(result.hint, '')}</span>}
          </>}
          {result.latency !== undefined && <span>{result.latency} ms</span>}
        </div>
      </div>
      <button className="icon-btn" title="Dismiss test result" onClick={onDismiss}><X size={15} /></button>
    </section>
  )
}
