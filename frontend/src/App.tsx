import { useState, useRef, useEffect, CSSProperties } from 'react'
import { EventsOn } from './events'
import Sidebar from './components/sidebar'
import TabBar from './components/TabBar'
import CollectionView from './components/CollectionView'
import DocumentEditView from './components/DocumentEditView'
import SchemaView from './components/SchemaView'
import IndexView from './components/IndexView'
import { ConnectionFormV2 } from './components/connection-form/ConnectionFormV2'
import type { ExtendedConnection } from './components/connection-form/connectionData'
import Settings from './components/Settings'
import KeyboardShortcuts from './components/KeyboardShortcuts'
import PerformancePanel from './components/PerformancePanel'
import ConnectionManager from './components/ConnectionManager'
import UnifiedExportModal from './components/UnifiedExportModal'
import UnifiedImportModal from './components/UnifiedImportModal'
import ImportDialog from './components/ImportDialog'
import CollectionStatsModal from './components/CollectionStatsModal'
import ServerInfoModal from './components/ServerInfoModal'
import ConfirmDialog from './components/ConfirmDialog'
import { useNotification, NotificationHistoryDrawer } from './components/NotificationContext'
import { useConnection, SavedConnection } from './components/contexts/ConnectionContext'
import { useTab } from './components/contexts/TabContext'
import { useExportQueue } from './components/contexts/ExportQueueContext'
import { AlertTriangle, PanelLeftOpen } from 'lucide-react'
import { CollectionNavigation, StatusBar, Welcome } from './components/workspace/Workspace'
import { useDialogFocus, hasModal } from './hooks/useDialogFocus'
import type { WailsAppBindings } from './types/wails.d'

// Constants
const DEFAULT_SIDEBAR_WIDTH = 240
const MIN_SIDEBAR_WIDTH = 200
const MAX_SIDEBAR_WIDTH = 500

// The desktop entry point installs the generated service before React loads.
const go: WailsAppBindings | undefined = window.go?.main?.App

// Detect platform for OS-specific UI adjustments
const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0

// Modal state types
interface TransferTarget {
  connectionId: string
  connectionName: string
  databaseName?: string
  collectionName?: string
}

interface TransferSession extends TransferTarget {
  id: number
  visible: boolean
  filePath?: string
}

interface StatsModalState {
  connectionId: string
  database: string
  collection: string
}

interface ServerInfoModalState {
  connectionId: string
  connectionName: string
}

interface ConfirmDialogState {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
  onConfirm: () => void
}

interface AppWarningEvent {
  message?: string
}

function App(): JSX.Element {
  const { notify } = useNotification()

  const {
    connections,
    folders,
    activeConnections,
    connect,
    deleteConnection,
    moveConnectionToFolder,
    getConnectionById,
    loadConnections,
  } = useConnection()

  const { exports, imports } = useExportQueue()
  useDialogFocus()

  const {
    tabs,
    activeTab,
    currentTab,
    closeAllTabs,
    convertInsertToDocumentTab,
    openIndexTab,
    nextTab,
    previousTab,
    goToTab,
    closeActiveTab,
  } = useTab()

  // UI state
  const [showConnectionManager, setShowConnectionManager] = useState<boolean>(false)
  const [showConnectionForm, setShowConnectionForm] = useState<boolean>(false)
  const [editingConnection, setEditingConnection] = useState<SavedConnection | null>(null)
  const [openUriImport, setOpenUriImport] = useState<boolean>(false)
  const [saveAndConnect, setSaveAndConnect] = useState<boolean>(false)
  const [connectionToConnect, setConnectionToConnect] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState<boolean>(false)
  const [showKeyboardShortcuts, setShowKeyboardShortcuts] = useState<boolean>(false)
  const [showPerformance, setShowPerformance] = useState<boolean>(false)
  const [sidebarWidth, setSidebarWidth] = useState<number>(DEFAULT_SIDEBAR_WIDTH)
  const [exportModal, setExportModal] = useState<TransferSession | null>(null)
  const [zipImportModal, setZipImportModal] = useState<TransferSession | null>(null)
  const [unifiedImportModal, setUnifiedImportModal] = useState<TransferSession | null>(null)
  const [statsModal, setStatsModal] = useState<StatsModalState | null>(null)
  const [serverInfoModal, setServerInfoModal] = useState<ServerInfoModalState | null>(null)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)

  const [explorerHidden, setExplorerHidden] = useState(false)
  const [transfersOpen, setTransfersOpen] = useState(false)
  const transferId = useRef(0)

  // Reopen active operations with their original target and progress. Starting
  // a fresh transfer always gets a new form, even on the same collection.
  function showExport(target: TransferTarget) {
    const live = exports.find(entry => entry.modalOpener)
    if (live?.modalOpener) return live.modalOpener()
    setExportModal({ ...target, id: ++transferId.current, visible: true })
  }

  function showImport(target: TransferTarget) {
    if (imports.length) {
      if (imports[0].modalOpener) imports[0].modalOpener()
      else setTransfersOpen(true)
      return
    }
    setZipImportModal(null)
    setUnifiedImportModal({ ...target, id: ++transferId.current, visible: true })
  }

  function searchExplorer() {
    setExplorerHidden(false)
    requestAnimationFrame(() => document.getElementById('explorer-search')?.focus())
  }

  // Listen for app warnings (e.g., keyring errors)
  useEffect(() => {
    return EventsOn('app:warning', (data: AppWarningEvent) => {
      if (data?.message) {
        notify.warning(data.message)
      }
    })
  }, [notify])

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || hasModal()) return
      const modKey = isMac ? e.metaKey : e.ctrlKey

      if (e.key === 'k' && modKey && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        searchExplorer()
        return
      }

      // Cmd+Shift+W: Close all tabs
      if (e.key.toLowerCase() === 'w' && modKey && e.shiftKey) {
        e.preventDefault()
        closeAllTabs()
        return
      }

      // Cmd+W: Close current tab
      if (e.key === 'w' && modKey) {
        e.preventDefault()
        closeActiveTab()
        return
      }

      // Cmd+1 through Cmd+9: Jump to tab by number
      if (modKey && e.key >= '1' && e.key <= '9') {
        e.preventDefault()
        goToTab(parseInt(e.key, 10))
        return
      }

      // Cmd+Shift+]: Next tab
      if ((e.key === ']' || e.key === '}') && modKey && e.shiftKey) {
        e.preventDefault()
        nextTab()
        return
      }

      // Cmd+Shift+[: Previous tab
      if ((e.key === '[' || e.key === '{') && modKey && e.shiftKey) {
        e.preventDefault()
        previousTab()
        return
      }

      // Cmd+Option+Left: Previous tab (alternative binding)
      if (e.key === 'ArrowLeft' && modKey && e.altKey) {
        e.preventDefault()
        previousTab()
        return
      }

      // Cmd+Option+Right: Next tab (alternative binding)
      if (e.key === 'ArrowRight' && modKey && e.altKey) {
        e.preventDefault()
        nextTab()
        return
      }

      // Cmd+? or Cmd+/: Show keyboard shortcuts
      if ((e.key === '?' || e.key === '/') && modKey) {
        e.preventDefault()
        setShowKeyboardShortcuts(true)
        return
      }

      // Cmd+,: Open settings
      if (e.key === ',' && modKey) {
        e.preventDefault()
        setShowSettings(true)
        return
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [closeActiveTab, closeAllTabs, goToTab, nextTab, previousTab])

  // Connection form actions
  const handleAddConnection = (connectAfterSave = false): void => {
    setEditingConnection(null)
    setOpenUriImport(false)
    setSaveAndConnect(connectAfterSave)
    setShowConnectionForm(true)
  }

  const handlePasteUri = (): void => {
    setEditingConnection(null)
    setOpenUriImport(true)
    setSaveAndConnect(true)
    setShowConnectionForm(true)
  }

  const handleEditConnection = (conn: SavedConnection): void => {
    setEditingConnection(conn)
    setOpenUriImport(false)
    setSaveAndConnect(false)
    setShowConnectionForm(true)
  }

  const handleSaveConnection = async (extendedConn: ExtendedConnection): Promise<void> => {
    try {
      if (!go?.SaveExtendedConnection) throw new Error('Connection service unavailable')
      await go.SaveExtendedConnection(extendedConn)

      // Saving an empty folder ID preserves an existing assignment. An
      // explicit move is needed when the user chooses No folder.
      if (editingConnection?.folderId && !extendedConn.folderId) {
        await moveConnectionToFolder(extendedConn.id, null)
      } else {
        await loadConnections()
      }
      setShowConnectionForm(false)
      setEditingConnection(null)
      if (saveAndConnect) {
        setConnectionToConnect(extendedConn.id)
      } else {
        notify.success('Connection saved successfully')
      }
    } catch (error) {
      console.error('Failed to save connection')
      throw error
    }
  }

  useEffect(() => {
    if (!connectionToConnect || !connections.some(connection => connection.id === connectionToConnect)) return
    const connectionId = connectionToConnect
    setConnectionToConnect(null)
    void connect(connectionId)
  }, [connectionToConnect, connections, connect])

  const handleDeleteConnection = (connId: string): void => {
    const conn = connections.find(c => c.id === connId)
    const connName = conn?.name || 'this connection'

    setConfirmDialog({
      title: 'Delete Connection',
      message: `Delete "${connName}"?\n\nThis action cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        setConfirmDialog(null)
        await deleteConnection(connId)
      },
    })
  }

  // Show error if Wails bindings failed to load
  if (!go) {
    return (
      <div className="h-screen flex flex-col bg-surface">
        {isMac && <div className="h-7 bg-surface-secondary titlebar-drag flex-shrink-0" />}
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center p-8 max-w-md">
            <AlertTriangle className="mx-auto text-error mb-4" size={32}/>
            <h1 className="text-xl font-semibold text-primary mb-2">
              Failed to Initialize
            </h1>
            <p className="text-text-secondary mb-4">
              The application backend failed to load. This usually means the Wails runtime
              didn't initialize properly.
            </p>
            <p className="text-text-muted text-sm">
              Try restarting the application. If the problem persists, check the console for errors.
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="workbench" data-collapsed={explorerHidden}
      style={{ '--preferred-width': sidebarWidth + 'px' } as CSSProperties}>
      {isMac && <div className="mac-bar titlebar-drag" aria-hidden="true" />}
      <div className="flex-1 flex overflow-hidden">
        <div id="explorer" className="explorer-pane" style={{ display: explorerHidden ? 'none' : undefined }}>
          <Sidebar
            onCollapse={() => setExplorerHidden(true)}
            onNewConnection={() => handleAddConnection()}
            onSettings={() => setShowSettings(true)}
            transfersOpen={transfersOpen}
            onTransfers={() => setTransfersOpen(open => !open)}
            onManageConnections={() => setShowConnectionManager(true)}
            onEditConnection={handleEditConnection}
            onDeleteConnection={handleDeleteConnection}
            onExportDatabases={(connectionId, connectionName) => showExport({ connectionId, connectionName })}
            onImportDatabases={(connectionId, connectionName) => showImport({ connectionId, connectionName })}
            onExportCollections={(connectionId, connectionName, databaseName) => showExport({ connectionId, connectionName, databaseName })}
            onExportCollection={(connectionId, connectionName, databaseName, collectionName) => showExport({ connectionId, connectionName, databaseName, collectionName })}
            onImportCollections={(connectionId, connectionName, databaseName) => showImport({ connectionId, connectionName, databaseName })}
            onShowStats={(connId: string, dbName: string, collName: string) => setStatsModal({ connectionId: connId, database: dbName, collection: collName })}
            onShowServerInfo={(connId: string, connName: string) => setServerInfoModal({ connectionId: connId, connectionName: connName })}
            onManageIndexes={(connId: string, dbName: string, collName: string) => openIndexTab(connId, dbName, collName)}
          />
          <div
            className="resizer resizer-horizontal"
            role="separator"
            aria-label="Explorer width"
            aria-orientation="vertical"
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            aria-valuenow={sidebarWidth}
            tabIndex={0}
            onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              const step = event.key === 'ArrowRight' ? 12 : -12
              setSidebarWidth(width => Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, width + step)))
            }}
            onPointerDown={e => {
              if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              setSidebarWidth(Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, e.clientX)))
            }}
          />
        </div>

        <main className="workbench-main">
          <div className="workspace-tabs">
            {explorerHidden && (
              <button className="icon-btn mx-2" onClick={() => setExplorerHidden(false)}
                title="Show explorer" aria-label="Show explorer" aria-controls="explorer">
                <PanelLeftOpen size={16}/>
              </button>
            )}
            <TabBar />
          </div>
          <CollectionNavigation onStats={() => {
            if (currentTab) setStatsModal({ connectionId: currentTab.connectionId, database: currentTab.database, collection: currentTab.collection })
          }}/>
          {/* Content area - render all tabs, hide inactive ones to preserve state */}
          <div className="flex-1 overflow-hidden relative">
            {tabs.map(tab => {
              const isActive = tab.id === activeTab
              const tabStyle: CSSProperties = isActive
                ? { display: 'flex', flexDirection: 'column', height: '100%' }
                : { display: 'none' }

              if (tab.type === 'document') {
                return (
                  <div key={tab.id} style={tabStyle}>
                    <DocumentEditView
                      tabId={tab.id}
                      connectionId={tab.connectionId}
                      database={tab.database}
                      collection={tab.collection}
                      document={tab.document as Record<string, unknown> | null | undefined}
                      documentId={tab.documentId}
                      mode={tab.viewOnly ? 'view' : 'edit'}
                      onSave={() => {
                        // Could refresh the collection tab if open
                      }}
                    />
                  </div>
                )
              } else if (tab.type === 'insert') {
                return (
                  <div key={tab.id} style={tabStyle}>
                    <DocumentEditView
                      tabId={tab.id}
                      connectionId={tab.connectionId}
                      database={tab.database}
                      collection={tab.collection}
                      mode="insert"
                      onInsertComplete={(document: Record<string, unknown>, documentId: string) => {
                        convertInsertToDocumentTab(tab.id, document, documentId)
                      }}
                    />
                  </div>
                )
              } else if (tab.type === 'schema') {
                return (
                  <div key={tab.id} style={tabStyle}>
                    <SchemaView
                      connectionId={tab.connectionId}
                      database={tab.database}
                      collection={tab.collection}
                    />
                  </div>
                )
              } else if (tab.type === 'indexes') {
                return (
                  <div key={tab.id} style={tabStyle}>
                    <IndexView
                      connectionId={tab.connectionId}
                      database={tab.database}
                      collection={tab.collection}
                    />
                  </div>
                )
              } else {
                // collection tab
                return (
                  <div key={tab.id} style={tabStyle}>
                    <CollectionView
                      connectionId={tab.connectionId}
                      database={tab.database}
                      collection={tab.collection}
                      tabId={tab.id}
                      restored={tab.restored}
                      onImport={() => showImport({
                        connectionId: tab.connectionId,
                        connectionName: getConnectionById(tab.connectionId)?.name || 'Connection',
                        databaseName: tab.database,
                      })}
                    />
                  </div>
                )
              }
            })}
            {tabs.length === 0 && (
              <Welcome onAdd={() => handleAddConnection()} onManage={() => setShowConnectionManager(true)} onSearch={searchExplorer}/>
            )}
          </div>
        </main>
      </div>

      <StatusBar
        explorerHidden={explorerHidden}
        onSettings={() => setShowSettings(true)}
        onPerformance={() => setShowPerformance(true)}
        onShortcuts={() => setShowKeyboardShortcuts(true)}
        transfersOpen={transfersOpen}
        onTransfersOpenChange={setTransfersOpen}
      />

      {/* Connection manager modal - kept mounted to preserve state */}
      {showConnectionManager && (
        <div hidden={showConnectionForm}>
          <ConnectionManager
            onAddConnection={handleAddConnection}
            onPasteUri={handlePasteUri}
            onEditConnection={(conn) => { handleEditConnection(conn) }}
            onClose={() => setShowConnectionManager(false)}
          />
        </div>
      )}

      {/* Connection form modal */}
      {showConnectionForm && (
        <ConnectionFormV2
          connection={editingConnection ?? undefined}
          folders={folders}
          onSave={handleSaveConnection}
          onImported={loadConnections}
          openUriImport={openUriImport}
          saveAndConnect={saveAndConnect}
          onCancel={() => {
            setShowConnectionForm(false)
            setOpenUriImport(false)
            setSaveAndConnect(false)
          }}
        />
      )}

      {/* Settings modal */}
      {showSettings && (
        <Settings onClose={() => setShowSettings(false)} />
      )}

      {/* Keyboard shortcuts modal */}
      {showKeyboardShortcuts && (
        <KeyboardShortcuts onClose={() => setShowKeyboardShortcuts(false)} />
      )}

      {/* Performance panel modal */}
      {showPerformance && (
        <PerformancePanel onClose={() => setShowPerformance(false)} />
      )}

      {/* Export modal (databases, collections, or single collection) */}
      {exportModal && (
        <div hidden={!exportModal.visible}>
          <UnifiedExportModal
            key={exportModal.id}
            open={exportModal.visible}
            connectionId={exportModal.connectionId}
            connectionName={exportModal.connectionName}
            databaseName={exportModal.databaseName}
            collectionName={exportModal.collectionName}
            onClose={() => setExportModal(null)}
            onHide={() => setExportModal(prev => prev ? { ...prev, visible: false } : null)}
            onShow={() => setExportModal(prev => prev ? { ...prev, visible: true } : null)}
          />
        </div>
      )}

      {/* ZIP import modal (unified for both connection and database scope) */}
      {zipImportModal && (
        <div hidden={!zipImportModal.visible}>
          <UnifiedImportModal
            key={zipImportModal.id}
            protection={getConnectionById(zipImportModal.connectionId)}
            connected={activeConnections.includes(zipImportModal.connectionId)}
            readOnly={getConnectionById(zipImportModal.connectionId)?.readOnly}
            connectionId={zipImportModal.connectionId}
            connectionName={zipImportModal.connectionName}
            databaseName={zipImportModal.databaseName}
            initialFilePath={zipImportModal.filePath}
            open={zipImportModal.visible}
            onClose={() => setZipImportModal(null)}
            onHide={() => setZipImportModal(prev => prev ? { ...prev, visible: false } : null)}
            onShow={() => setZipImportModal(prev => prev ? { ...prev, visible: true } : null)}
            onComplete={() => {
              if (go?.ListDatabases) {
                go.ListDatabases(zipImportModal.connectionId).catch(console.error)
              }
            }}
          />
        </div>
      )}

      {/* Unified import dialog (JSON, CSV, with ZIP delegation) */}
      {unifiedImportModal && (
        <ImportDialog
          key={unifiedImportModal.id}
          protection={getConnectionById(unifiedImportModal.connectionId)}
          connected={activeConnections.includes(unifiedImportModal.connectionId)}
          readOnly={getConnectionById(unifiedImportModal.connectionId)?.readOnly}
          open={unifiedImportModal.visible}
          connectionId={unifiedImportModal.connectionId}
          connectionName={unifiedImportModal.connectionName}
          databaseName={unifiedImportModal.databaseName}
          onClose={() => setUnifiedImportModal(null)}
          onHide={() => setUnifiedImportModal(prev => prev ? { ...prev, visible: false } : null)}
          onShow={() => setUnifiedImportModal(prev => prev ? { ...prev, visible: true } : null)}
          onComplete={() => {
            if (go?.ListDatabases) {
              go.ListDatabases(unifiedImportModal.connectionId).catch(console.error)
            }
          }}
          onZipDetected={(filePath: string) => {
            const { connectionId, connectionName, databaseName } = unifiedImportModal
            setUnifiedImportModal(null)
            setZipImportModal({ id: unifiedImportModal.id, connectionId, connectionName, databaseName, visible: true, filePath })
          }}
        />
      )}

      {/* Collection stats modal */}
      {statsModal && (
        <CollectionStatsModal
          connectionId={statsModal.connectionId}
          database={statsModal.database}
          collection={statsModal.collection}
          onClose={() => setStatsModal(null)}
        />
      )}

      {/* Server info modal */}
      {serverInfoModal && (
        <ServerInfoModal
          connectionId={serverInfoModal.connectionId}
          connectionName={serverInfoModal.connectionName}
          onClose={() => setServerInfoModal(null)}
        />
      )}

      {/* Confirm dialog */}
      <ConfirmDialog
        open={!!confirmDialog}
        title={confirmDialog?.title ?? ''}
        message={confirmDialog?.message ?? ''}
        confirmLabel={confirmDialog?.confirmLabel}
        danger={confirmDialog?.danger}
        onConfirm={confirmDialog?.onConfirm ?? (() => {})}
        onCancel={() => setConfirmDialog(null)}
      />

      {/* Notification history drawer */}
      <NotificationHistoryDrawer />
    </div>
  )
}

export default App
