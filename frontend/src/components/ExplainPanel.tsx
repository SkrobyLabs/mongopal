import { useState, type FC } from 'react'
import { Braces, Check, CircleCheck, Copy, ListTree, TriangleAlert } from 'lucide-react'

export interface QueryPlanner {
  namespace: string
  indexFilterSet: boolean
  parsedQuery: string
  rejectedPlans: number
  winningPlanStage: string
}

export interface ExecutionStats {
  executionSuccess: boolean
  nReturned: number
  executionTimeMs: number
  totalKeysExamined: number
  totalDocsExamined: number
}

export interface ExplainResult {
  queryPlanner: QueryPlanner
  executionStats: ExecutionStats
  winningPlan: string
  indexUsed: string
  isCollectionScan: boolean
  rawExplain: string
}

export interface ExplainPanelProps {
  result: ExplainResult | null
  explaining?: boolean
}

const ExplainPanel: FC<ExplainPanelProps> = ({ result, explaining }) => {
  const [showRaw, setShowRaw] = useState<boolean>(false)
  const [copied, setCopied] = useState<boolean>(false)

  const handleCopyRaw = async (): Promise<void> => {
    if (!result?.rawExplain) return
    try {
      await navigator.clipboard.writeText(result.rawExplain)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (err) {
      console.error('Failed to copy:', err)
    }
  }

  if (explaining) {
    return (
      <div className="query-empty" role="status">
        <div className="spinner" />
        <span>Analyzing query plan...</span>
      </div>
    )
  }

  if (!result) {
    return (
      <div className="query-empty">
        <span>Click the Explain tab to analyze the current query</span>
      </div>
    )
  }

  const { queryPlanner, executionStats, winningPlan, indexUsed, isCollectionScan, rawExplain } = result

  const docsExamined = executionStats.totalDocsExamined
  const docsReturned = executionStats.nReturned
  const efficiency = docsExamined ? docsReturned / docsExamined : null
  const isEfficient = executionStats.executionSuccess && !isCollectionScan && efficiency !== null && efficiency >= 0.5
  const hasWarning = isCollectionScan && docsExamined > 1000
  const stats = [
    ['Documents returned', docsReturned],
    ['Documents examined', docsExamined],
    ['Keys Examined', executionStats.totalKeysExamined],
    ['Execution Time', `${executionStats.executionTimeMs}ms`],
  ]
  const details = [
    ['Stage', queryPlanner.winningPlanStage || '—'],
    ['Index Used', indexUsed || 'None'],
    ['Rejected Plans', queryPlanner.rejectedPlans],
    ['Namespace', queryPlanner.namespace || '—'],
    ['Docs Returned / Examined', `${docsReturned} / ${docsExamined}${efficiency === null ? '' : ` (${(efficiency * 100).toFixed(1)}%)`}`],
    ['Plan Summary', winningPlan || '—'],
  ]

  return (
    <div className="query-explain">
      <dl className="query-plan-stats">
        {stats.map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section className="query-plan-details">
        <header className="flex items-center flex-wrap gap-3 border-b border-border py-2 px-4">
          <ListTree size={16} className="text-primary" />
          <h3 className="text-sm font-semibold">Winning plan</h3>
          {isEfficient ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-primary">
              <CircleCheck size={14} /> Efficient Query
            </span>
          ) : hasWarning ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-warning">
              <TriangleAlert size={14} /> Collection Scan
            </span>
          ) : null}
          {rawExplain && (
            <button className="btn btn-ghost ml-auto" onClick={() => setShowRaw(!showRaw)} aria-expanded={showRaw}>
              <Braces size={15} />
              {showRaw ? 'Hide Raw Output' : 'Show Raw Output'}
            </button>
          )}
        </header>
        {hasWarning && (
          <div className="flex items-start gap-3 px-4 py-3 text-warning" role="status">
            <TriangleAlert size={16} className="shrink-0" />
            <div>
              <h4 className="font-semibold">Collection Scan Detected</h4>
              <p className="mt-1 text-xs">
                This query examined {docsExamined} documents without using an index. Consider adding an index to improve performance.
              </p>
            </div>
          </div>
        )}
        {showRaw && rawExplain && (
          <div className="border-b border-border p-4">
            <div className="flex items-center justify-between mb-2">
              <h4 className="font-medium">Raw output</h4>
              <button className="btn btn-secondary" onClick={handleCopyRaw} title={copied ? 'Copied!' : 'Copy raw output'}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
            <pre className="query-code max-h-80">{rawExplain}</pre>
          </div>
        )}
        <dl className="query-plan-properties">
          {details.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {queryPlanner.parsedQuery && (
          <div className="px-4 pb-4">
            <h4 className="mb-2 font-medium">Parsed query</h4>
            <pre className="query-code">{queryPlanner.parsedQuery}</pre>
          </div>
        )}
      </section>
    </div>
  )
}

export default ExplainPanel
