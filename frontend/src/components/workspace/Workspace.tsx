import { useId } from 'react'
import {
  Activity, ChartColumn, ChevronRight, Database, DatabaseZap, FolderTree, Keyboard, Layers,
  LoaderCircle, LockKeyhole, Plus, Search, Server, Settings2, ShieldCheck, Waypoints,
} from 'lucide-react'
import { useConnection } from '../contexts/ConnectionContext'
import { useTab } from '../contexts/TabContext'
import { useStatus } from '../contexts/StatusContext'
import { useOperation } from '../contexts/OperationContext'
import ExportManager from '../ExportManager'
import { NotificationHistoryButton } from '../NotificationContext'
import './workspace.css'

function WelcomeArtwork() {
  const id = useId()
  return (
    <svg className="welcome-art" viewBox="0 0 266 160" fill="none" aria-hidden="true">
      <defs>
        <pattern id={id} width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" r="1" fill="var(--color-text-muted)" opacity=".28" />
        </pattern>
        <linearGradient id={id + 'top'} x1="0" x2=".6" y1="0" y2="1">
          <stop stopColor="#EAFFF4"/><stop offset="1" stopColor="#9FE6C9"/>
        </linearGradient>
        <linearGradient id={id + 'edge'}>
          <stop stopColor="#83DCB8"/><stop offset=".5" stopColor="#58B99A"/>
          <stop offset=".5" stopColor="#26866F"/><stop offset="1" stopColor="#409D80"/>
        </linearGradient>
      </defs>
      <path d="M12 82 133 14l121 68-121 70z" fill={'url(#' + id + ')'} />
      <g stroke="var(--color-primary)" strokeWidth=".9" opacity=".44" strokeDasharray="3 4">
        <path d="m133 30 94 51-94 51-94-51z"/><path d="m39 93 94 52 94-52"/>
      </g>
      <g stroke="#145B4E" strokeWidth="1.1" strokeLinejoin="round">
        {[28, 14, 0].map(offset => (
          <g key={offset} transform={'translate(0 ' + offset + ')'}>
            <path d="m77 66 56 29 56-29v8l-56 30-56-30z" fill={'url(#' + id + 'edge)'} />
            <path d="m77 66 56-29 56 29-56 30z" fill={'url(#' + id + 'top)'} />
            <path d="m133 96v8" opacity=".4"/>
          </g>
        ))}
        <ellipse cx="133" cy="68" rx="27" ry="12" fill="#285E52" opacity=".12" stroke="none"/>
        <path d="M111 36v26c0 13 44 13 44 0V36" fill={'url(#' + id + 'edge)'} />
        <path d="M111 45c0 13 44 13 44 0m-44 9c0 13 44 13 44 0"/>
        <ellipse cx="133" cy="36" rx="22" ry="9.5" fill={'url(#' + id + 'top)'}/>
        <ellipse cx="133" cy="36" rx="15" ry="5.5" strokeOpacity=".25"/>
      </g>
      <g fill="var(--color-primary)">
        <circle cx="39" cy="81" r="2.4"/><circle cx="227" cy="81" r="2.4"/>
        <path d="M191 26v12m-6-6h12M70 45v8m-4-4h8" stroke="currentColor" strokeWidth="1.4"/>
      </g>
    </svg>
  )
}

interface WelcomeProps {
  onAdd: () => void
  onManage: () => void
  onSearch: () => void
}

export function Welcome({ onAdd, onManage, onSearch }: WelcomeProps) {
  const { connections, activeConnections } = useConnection()
  const first = connections.length === 0
  const connected = activeConnections.length > 0
  return (
    <section className="workbench-welcome">
      <WelcomeArtwork />
      <h1>{first ? 'Welcome to MongoPal' : connected ? 'Open a collection' : 'Choose a connection'}</h1>
      <p>{first ? 'Connect to MongoDB to explore your databases and collections.'
        : connected ? 'Double-click a collection in the explorer to start a query.'
          : 'Double-click a saved connection in the explorer to see its databases.'}</p>
      <div className="flex items-center justify-center gap-2 flex-wrap">
        <button className="btn btn-secondary" onClick={onManage}><Server size={16}/>Manage connections</button>
        {first ? (
          <button className="btn btn-primary" onClick={onAdd}><Plus size={16}/>New connection</button>
        ) : (
          <button className="btn btn-primary" onClick={onSearch}><Search size={15}/>Search explorer</button>
        )}
      </div>
    </section>
  )
}

export function CollectionNavigation({ onStats }: { onStats: () => void }) {
  const { currentTab: tab, openTab, openIndexTab, openSchemaTab } = useTab()
  const { getConnectionById, activeConnections } = useConnection()
  if (!tab || tab.type === 'document' || tab.type === 'insert') return null
  const { connectionId, database, collection, type } = tab
  const connection = getConnectionById(connectionId)
  const connected = activeConnections.includes(connectionId)
  const name = connection?.name || connectionId
  const fullName = [name, database, collection].join(' / ')
  const views = [
    { id: 'collection', label: 'Documents', icon: Layers, open: openTab },
    { id: 'schema', label: 'Schema', icon: Waypoints, open: openSchemaTab },
    { id: 'indexes', label: 'Indexes', icon: FolderTree, open: openIndexTab },
  ]
  return (
    <div className="collection-navigation">
      <div className="namespace" title={fullName} aria-label={fullName}>
        <Server size={14} />
        <span>{name}</span><ChevronRight size={12}/><span>{database}</span><ChevronRight size={12}/><strong>{collection}</strong>
      </div>
      {connection?.readOnly && <span className="access-warning"><LockKeyhole size={12}/>Read-only</span>}
      <nav aria-label="Collection views">
        {views.map(view => (
          <button key={view.id}
            aria-current={type === view.id ? 'page' : undefined}
            title={view.label}
            aria-label={view.label}
            disabled={!connected && view.id !== 'collection' && type !== view.id}
            onClick={() => { if (view.id !== type) view.open(connectionId, database, collection) }}>
            <view.icon size={15}/><span>{view.label}</span>
          </button>
        ))}
        <button onClick={onStats} disabled={!connected} aria-label="Statistics" title="Statistics">
          <ChartColumn size={15}/><span>Statistics</span>
        </button>
      </nav>
    </div>
  )
}

interface StatusBarProps {
  explorerHidden: boolean
  onShortcuts: () => void
  onSettings: () => void
  onPerformance: () => void
  transfersOpen: boolean
  onTransfersOpenChange: (value: boolean) => void
}

export function StatusBar({ explorerHidden, onShortcuts, onSettings, onPerformance, transfersOpen, onTransfersOpenChange }: StatusBarProps) {
  const { activeOperations } = useOperation()
  const { currentTab: tab } = useTab()
  const { documentCount, queryTime } = useStatus()
  const { activeConnections, getConnectionById } = useConnection()
  const connection = tab && getConnectionById(tab.connectionId)
  const active = tab ? activeConnections.includes(tab.connectionId) : activeConnections.length > 0
  const deletes = activeOperations.filter(op => op.type === 'bulk-delete')
  const first = deletes[0]
  return (
    <footer className="status-bar">
      <div className="status-context">
        <span className="status-dot" data-connected={active} />
        {tab ? <>
          <strong title="Active connection">{connection?.name || tab.connectionId}</strong>
          <span className="status-namespace" title="Database and collection"><Database size={12}/>{tab.database}.{tab.collection}</span>
          {tab.type === 'collection' && documentCount !== null && <span className="status-metric" title="Documents in result">{documentCount.toLocaleString()} docs</span>}
          {tab.type === 'collection' && queryTime !== null && <span className="status-metric" title="Query execution time">{queryTime} ms</span>}
        </> : <span>{active ? 'Connected' : 'Offline'}</span>}
      </div>
      {first && (
        <button onClick={() => first.modalOpener?.()} title={deletes.map(op => op.label).join(', ')}>
          <LoaderCircle className="animate-spin" size={12}/>
          <span className="truncate max-w-[130px]">{first.label}</span>
          {first.progress !== null && <span>{first.progress}%</span>}
          {deletes.length > 1 && <span>+{deletes.length - 1}</span>}
        </button>
      )}
      <ExportManager open={transfersOpen} onOpenChange={onTransfersOpenChange}/>
      {tab && (!active ? <span className="access-warning"><DatabaseZap size={13}/>Disconnected</span>
        : connection?.readOnly ? <span className="access-warning"><LockKeyhole size={12}/>Read-only</span>
          : <span className="access-state"><ShieldCheck size={13}/>Read &amp; write</span>)}
      <span title="Number of active connections">{activeConnections.length} connection{activeConnections.length !== 1 ? 's' : ''}</span>
      <NotificationHistoryButton />
      <button className="status-control" onClick={onPerformance} title="Performance" aria-label="Performance">
        <Activity size={14}/><span>Performance</span>
      </button>
      <button className="status-control" onClick={onShortcuts} title="Keyboard Shortcuts" aria-label="Keyboard Shortcuts">
        <Keyboard size={15}/></button>
      {explorerHidden && <button className="status-control" onClick={onSettings} title="Settings" aria-label="Settings">
        <Settings2 size={15}/></button>}
    </footer>
  )
}
