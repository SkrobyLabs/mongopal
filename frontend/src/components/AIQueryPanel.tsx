import { useState, useRef, useEffect, useCallback, KeyboardEvent, JSX } from 'react'
import { useNotification } from './NotificationContext'
import { ArrowRight, Copy, Layers, ShieldCheck, Sparkles, X } from 'lucide-react'
import { AIQueryResult } from '../types/wails'

export interface AIQueryPanelProps {
  connectionId: string
  database: string
  collection: string
  /** Active query language mode: 'mongo' or 'sql'. */
  queryMode: string
  /** Model alias to use ('sonnet' | 'haiku'). */
  model: string
  /** Called with the generated query when the user clicks "Update query". */
  onUseQuery: (query: string) => void
  /** Close the assistant. */
  onClose: () => void
}

/**
 * One-shot AI query assistant (F077). The user describes a query in plain words
 * and receives a generated query in the active language mode. No history is
 * kept — closing discards all state.
 */
export default function AIQueryPanel({
  connectionId,
  database,
  collection,
  queryMode,
  model,
  onUseQuery,
  onClose,
}: AIQueryPanelProps): JSX.Element {
  const { notify } = useNotification()
  const [prompt, setPrompt] = useState<string>('')
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<AIQueryResult | null>(null)
  // Monotonic request id: responses from stale requests are ignored.
  const requestIdRef = useRef<number>(0)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    const requestState = requestIdRef
    const previousFocus = document.activeElement as HTMLElement | null
    textareaRef.current?.focus()
    return () => {
      ++requestState.current
      previousFocus?.focus()
    }
  }, [])

  // Prevent assistant shortcuts from triggering editor actions; Tab remains unrestricted.
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>): void => {
      e.stopPropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    },
    [onClose]
  )

  const modeLabel = queryMode === 'sql' ? 'SQL' : 'MongoDB'

  const handleGenerate = useCallback(async (): Promise<void> => {
    const trimmed = prompt.trim()
    if (!trimmed) return

    // Bump the request id so any in-flight (or later-resolving) request becomes
    // stale and its result is discarded.
    const reqId = ++requestIdRef.current
    setLoading(true)
    setError(null)
    setResult(null)

    try {
      const res = await window.go?.main?.App?.GenerateAIQuery?.(
        connectionId,
        database,
        collection,
        queryMode,
        trimmed,
        model
      )
      if (reqId !== requestIdRef.current) return // stale response
      if (!res) {
        setError('AI query generation is unavailable.')
        return
      }
      setResult(res)
    } catch (err) {
      if (reqId !== requestIdRef.current) return // stale response
      const msg = err instanceof Error ? err.message : String(err)
      if (/api key|401|unauthor/i.test(msg)) {
        setError('No valid API key. Set your Anthropic API key in Settings → AI.')
      } else if (/deadline|timeout|timed out|context canceled/i.test(msg)) {
        setError('Query generation timed out (60s). Try a simpler prompt.')
      } else {
        setError(msg)
      }
    } finally {
      if (reqId === requestIdRef.current) setLoading(false)
    }
  }, [prompt, connectionId, database, collection, queryMode, model])

  const handlePromptKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>): void => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        void handleGenerate()
      }
    },
    [handleGenerate]
  )

  const handleCopy = useCallback(async (): Promise<void> => {
    if (!result?.query) return
    try {
      await navigator.clipboard.writeText(result.query)
      notify.success('Query copied to clipboard')
    } catch {
      notify.error('Failed to copy query')
    }
  }, [result, notify])

  const handleUse = useCallback((): void => {
    if (!result?.query) return
    onUseQuery(result.query)
    notify.success('Query updated — press Run to execute')
    onClose()
  }, [result, onUseQuery, onClose, notify])

  return (
    <div role="region" aria-label="AI query assistant" className="query-ai-panel" onKeyDown={handleKeyDown}>
      <header className="dialog-header">
        <span className="dialog-mark"><Sparkles size={16} /></span>
        <h3 className="dialog-title">AI query assistant</h3>
        <button className="ml-auto icon-btn" onClick={onClose} title="Close AI assistant" aria-label="Close AI assistant">
          <X size={16} />
        </button>
      </header>
      <div className="query-ai-content">
        <div className="flex items-center gap-2">
          <Layers size={15} className="text-text-muted shrink-0" />
          <span className="flex-1 truncate" title={`${database}.${collection}`}>{database}.{collection}</span>
          <span className="rounded bg-surface-hover px-2 py-1 text-xs">{modeLabel}</span>
        </div>
        <p className="query-ai-context">
          <ShieldCheck size={16} className="shrink-0" />
          Anthropic receives your prompt, the collection name and the inferred schema.
        </p>
        <label className="block mb-2 font-medium" htmlFor="ai-query-prompt">
          What would you like to query?
        </label>
        <textarea
          id="ai-query-prompt"
          ref={textareaRef}
          className="input block w-full resize-y"
          rows={3}
          placeholder={`Describe the query you want (${modeLabel})…`}
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
          onKeyDown={handlePromptKeyDown}
        />
        <div className="flex items-center justify-between gap-2 mt-3">
          <kbd className="text-xs font-sans text-text-muted">{navigator.platform.toUpperCase().includes('MAC') ? '⌘ Enter' : 'Ctrl + Enter'}</kbd>
          <button
            className="btn btn-secondary"
            onClick={() => void handleGenerate()}
            disabled={!prompt.trim()}
            aria-label="Generate query"
          >
            <Sparkles size={15} />
            <span>{loading ? 'Generating…' : 'Generate'}</span>
          </button>
        </div>
        {loading && (
          <div role="status" className="flex items-center gap-2 text-text-muted mt-5">
            <div className="spinner" />
            <span>Generating query…</span>
          </div>
        )}
        {error && !loading && <p className="mt-4 text-error break-words" role="alert">{error}</p>}
        {result && !loading && (
          <section className="mt-5 pt-4 border-t border-border space-y-3" aria-live="polite">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-semibold">Suggested query</h4>
              <button className="btn btn-ghost" onClick={() => void handleCopy()}>
                <Copy size={14} /> Copy
              </button>
            </div>
            <pre className="query-code">{result.query}</pre>
            {result.explanation && <p className="text-text-secondary break-words select-text">{result.explanation}</p>}
          </section>
        )}
      </div>
      <div className="border-t border-border p-4">
        <p className="mb-3 text-xs text-text-muted">Updates the active editor. Run the query when you’re ready.</p>
        <div className="flex items-center justify-end gap-2">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={loading || !result?.query?.trim()} onClick={handleUse}>
            <ArrowRight size={15} /> Update query
          </button>
        </div>
      </div>
    </div>
  )
}
