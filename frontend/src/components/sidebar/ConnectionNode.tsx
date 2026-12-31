import React, { useState, useEffect, useRef, useCallback, ReactNode } from 'react'
import CSVExportDialog from '../CSVExportDialog'
import JSONExportDialog from '../JSONExportDialog'
import { TreeNode } from './TreeNode'
import { Server, Database, LockKeyhole, ChartColumn, CopyPlus, Download, Eraser, FolderTree, Info, Layers, Link2, LoaderCircle, Pencil, Plug, RefreshCw, Star, StarOff, Trash2, Unplug, Upload, Waypoints } from 'lucide-react'
import { HighlightedText } from './HighlightedText'
import { useSidebarContext } from './SidebarContext'
import type {
  ConnectionNodeProps,
  ConnectionStatus,
  ContextMenuItem,
  SidebarSelectionItem,
} from './types'
import { go as goBindings } from './types'

export function ConnectionNode({
  connection,
  isConnected,
  isConnecting,
  databases,

  // Per-connection callbacks
  onEdit,
  onDelete,
  onDuplicate,
  onCopyURI,
  onRefresh,
  onShowServerInfo,

  // Drag
  onDragStart,
  onDragEnd,
  level = 0,

  // Search match info
  connectionNameMatched = false,
  matchingDatabases = [],
  matchingCollections = {},
}: ConnectionNodeProps): React.ReactElement {
  const ctx = useSidebarContext()
  const {
    searchQuery,
    selectedItemIds,
    onSelectItem,
    getContextSelection,
    favorites,
    databaseFavorites,
    onToggleFavorite,
    onToggleDatabaseFavorite,
    dbSortMode,
    focusedNodeId,
    onNodeFocus,
    expandedConnections,
    setExpandedConnections,
    expandedDatabases,
    setExpandedDatabases,
    collectionsMap,
    onShowContextMenu,
    onConnect,
    onDisconnect,
    onDisconnectOthers,
    activeConnections,
    onConnectConnections,
    onDisconnectConnections,
    onRefreshConnections,
    onDeleteConnections,
    onSelectDatabase,
    onSelectCollection,
    onOpenCollection,
    onViewSchema,
    onShowStats,
    onManageIndexes,
    onDropDatabase,
    onDropCollection,
    onClearCollection,
    onDropDatabases,
    onDropCollections,
    onClearCollections,
    onExportDatabases,
    onImportDatabases,
    onExportCollections,
    onExportCollection,
    onImportCollections,
    onCollectionsLoaded,
    onDatabaseAccessed,
    onError,
  } = ctx

  const expanded = expandedConnections?.[connection.id] ?? false
  const setExpanded = (value: boolean | ((prev: boolean) => boolean)): void => {
    const newValue = typeof value === 'function' ? value(expanded) : value
    setExpandedConnections?.(prev => ({ ...prev, [connection.id]: newValue }))
  }

  const getDbExpanded = (dbName: string): boolean => expandedDatabases?.[`${connection.id}:${dbName}`] ?? false
  const setDbExpanded = (dbName: string, value: boolean | ((prev: boolean) => boolean)): void => {
    const key = `${connection.id}:${dbName}`
    const newValue = typeof value === 'function' ? value(getDbExpanded(dbName)) : value
    setExpandedDatabases?.(prev => ({ ...prev, [key]: newValue }))
  }

  const failedCollections = useRef(new Set<string>())
  const collectionRequests = useRef(new Set<string>())
  const [loadingCollections, setLoadingCollections] = useState<Set<string>>(new Set())

  // Collection export dialog state (for context menu "Export" submenu)
  const [collectionExport, setCollectionExport] = useState<{ db: string; coll: string; format: 'csv' | 'json' } | null>(null)

  const removeCollection = (dbName: string, collName: string): void => {
    const key = `${connection.id}:${dbName}`
    const collections = collectionsMap[key]
    if (!collections) return
    onCollectionsLoaded?.(connection.id, dbName, collections.filter(c => c.name !== collName))
  }

  const removeDatabase = (dbName: string): void => {
    setDbExpanded(dbName, false)
  }

  // Sidebar owns the database list and loads it once on connection.
  useEffect(() => {
    if (isConnected) return
    failedCollections.current.clear()
    setExpandedConnections?.(prev => prev[connection.id] ? { ...prev, [connection.id]: false } : prev)
  }, [connection.id, isConnected, setExpandedConnections])

  const loadCollections = useCallback(async (dbName: string, forceRefresh = false): Promise<void> => {
    if (!goBindings?.ListCollections) return
    if (!forceRefresh && collectionsMap[`${connection.id}:${dbName}`]) return
    if (collectionRequests.current.has(dbName)) return
    failedCollections.current.delete(dbName)
    collectionRequests.current.add(dbName)
    setLoadingCollections(new Set(collectionRequests.current))
    try {
      const collections = await goBindings.ListCollections(connection.id, dbName)
      onCollectionsLoaded?.(connection.id, dbName, collections)
    } catch (err) {
      failedCollections.current.add(dbName)
      console.error('Failed to load collections:', err)
      onError?.(`Failed to load collections: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      collectionRequests.current.delete(dbName)
      setLoadingCollections(new Set(collectionRequests.current))
    }
  }, [collectionsMap, connection.id, onCollectionsLoaded, onError])

  const toggleDatabase = (dbName: string): void => {
    const wasExpanded = getDbExpanded(dbName)
    setDbExpanded(dbName, !wasExpanded)
    if (!wasExpanded) {
      goBindings?.UpdateDatabaseAccessed?.(connection.id, dbName).catch(() => {})
      onDatabaseAccessed?.(connection.id, dbName)
    }
  }

  useEffect(() => {
    if (!isConnected || searchQuery) return
    databases.forEach(({ name }) => {
      const key = `${connection.id}:${name}`
      // Only retry a failed request on a new expansion or an explicit refresh.
      if (!expandedDatabases?.[key]) {
        failedCollections.current.delete(name)
      } else if (!collectionsMap[key] && !failedCollections.current.has(name)) {
        void loadCollections(name)
      }
    })
  }, [connection.id, expandedDatabases, isConnected, databases, collectionsMap, searchQuery, loadCollections])

  const connectionSelectionItem = (): SidebarSelectionItem => ({
    id: `conn:${connection.id}`,
    type: 'connection',
    connectionId: connection.id,
    connectionName: connection.name,
    readOnly: connection.readOnly,
  })

  const databaseSelectionItem = (dbName: string): SidebarSelectionItem => ({
    id: `db:${connection.id}:${dbName}`,
    type: 'database',
    connectionId: connection.id,
    connectionName: connection.name,
    databaseName: dbName,
    readOnly: connection.readOnly,
  })

  const collectionSelectionItem = (dbName: string, collName: string): SidebarSelectionItem => ({
    id: `coll:${connection.id}:${dbName}:${collName}`,
    type: 'collection',
    connectionId: connection.id,
    connectionName: connection.name,
    databaseName: dbName,
    collectionName: collName,
    readOnly: connection.readOnly,
  })

  const hasReadOnlySelection = (items: SidebarSelectionItem[]): boolean =>
    items.some(item => item.readOnly)

  const refreshSelectedDatabases = (items: SidebarSelectionItem[]): void => {
    items.forEach(item => {
      if (item.databaseName) {
        goBindings?.ListCollections?.(item.connectionId, item.databaseName).then(collections => {
          onCollectionsLoaded?.(item.connectionId, item.databaseName!, collections)
        }).catch(err => {
          onError?.(`Failed to load collections: ${err instanceof Error ? err.message : String(err)}`)
        })
      }
    })
  }

  const buildMultiConnectionMenu = (items: SidebarSelectionItem[]): ContextMenuItem[] => {
    const connectedItems = items.filter(item => activeConnections.includes(item.connectionId))
    const disconnectedItems = items.filter(item => !activeConnections.includes(item.connectionId))

    const menuItems: ContextMenuItem[] = [
      { icon: RefreshCw, label: 'Refresh Connections', onClick: () => onRefreshConnections(items) },
    ]

    if (disconnectedItems.length > 0) {
      menuItems.push({ icon: Plug, label: 'Connect Connections', onClick: () => onConnectConnections(disconnectedItems) })
    }
    if (connectedItems.length > 0) {
      menuItems.push({ icon: Unplug, label: 'Disconnect Connections', onClick: () => onDisconnectConnections(connectedItems) })
    }

    menuItems.push(
      { type: 'separator' },
      { icon: Trash2, label: 'Delete Connections...', onClick: () => onDeleteConnections(items), danger: true },
    )

    return menuItems
  }

  const buildMultiDatabaseMenu = (items: SidebarSelectionItem[]): ContextMenuItem[] => {
    const menuItems: ContextMenuItem[] = [
      { icon: RefreshCw, label: 'Refresh Collections', onClick: () => refreshSelectedDatabases(items) },
    ]

    if (!hasReadOnlySelection(items)) {
      menuItems.push(
        { type: 'separator' },
        { icon: Trash2, label: 'Drop Databases...', onClick: () => onDropDatabases(items), danger: true },
      )
    }

    return menuItems
  }

  const buildMultiCollectionMenu = (items: SidebarSelectionItem[]): ContextMenuItem[] => {
    const menuItems: ContextMenuItem[] = [
      { icon: Layers, label: 'Open Collections', onClick: () => {
        items.forEach(item => {
          if (item.databaseName && item.collectionName) {
            onOpenCollection(item.connectionId, item.databaseName, item.collectionName)
          }
        })
      }},
    ]

    if (!hasReadOnlySelection(items)) {
      menuItems.push(
        { type: 'separator' },
        { icon: Eraser, label: 'Clear Collections...', onClick: () => onClearCollections(items), danger: true },
        { icon: Trash2, label: 'Drop Collections...', onClick: () => onDropCollections(items), danger: true },
      )
    }

    return menuItems
  }

  const handleContextMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    const selection = getContextSelection(connectionSelectionItem())
    if (selection.length > 1) {
      onShowContextMenu(e.clientX, e.clientY, buildMultiConnectionMenu(selection))
      return
    }

    const hasOtherConnections = activeConnections.length > 1

    const items: ContextMenuItem[] = isConnected
      ? [
          { icon: RefreshCw, label: 'Refresh', onClick: onRefresh },
          { icon: Info, label: 'Server Info...', onClick: onShowServerInfo },
          { type: 'separator' },
          { icon: Download, label: 'Export Databases...', onClick: () => onExportDatabases?.(connection.id, connection.name) },
          ...(connection.readOnly ? [] : [{ icon: Upload, label: 'Import...', onClick: () => onImportDatabases?.(connection.id, connection.name) }]),
          { type: 'separator' },
          { icon: Link2, label: 'Copy Connection URI', onClick: onCopyURI },
          { icon: Pencil, label: 'Edit Connection...', onClick: onEdit },
          { icon: CopyPlus, label: 'Duplicate Connection', onClick: onDuplicate },
          { type: 'separator' },
          { icon: Unplug, label: 'Disconnect', onClick: () => onDisconnect(connection.id) },
          ...(hasOtherConnections ? [{ icon: Unplug, label: 'Disconnect Others', onClick: () => onDisconnectOthers(connection.id) }] : []),
          { type: 'separator' },
          { icon: Trash2, label: 'Delete Connection', onClick: onDelete, danger: true },
        ]
      : isConnecting
      ? [
          { icon: LoaderCircle, label: 'Connecting...', disabled: true },
          { type: 'separator' },
          { icon: Link2, label: 'Copy Connection URI', onClick: onCopyURI },
          { icon: Pencil, label: 'Edit Connection...', onClick: onEdit, disabled: true },
        ]
      : [
          { icon: Plug, label: 'Connect', onClick: () => onConnect(connection.id) },
          { type: 'separator' },
          { icon: Link2, label: 'Copy Connection URI', onClick: onCopyURI },
          { icon: Pencil, label: 'Edit Connection...', onClick: onEdit },
          { icon: CopyPlus, label: 'Duplicate Connection', onClick: onDuplicate },
          { type: 'separator' },
          { icon: Trash2, label: 'Delete Connection', onClick: onDelete, danger: true },
        ]
    onShowContextMenu(e.clientX, e.clientY, items)
  }

  const handleDatabaseContextMenu = (e: React.MouseEvent, dbName: string): void => {
    e.preventDefault()
    e.stopPropagation()
    const selection = getContextSelection(databaseSelectionItem(dbName))
    if (selection.length > 1) {
      onShowContextMenu(e.clientX, e.clientY, buildMultiDatabaseMenu(selection))
      return
    }

    const isReadOnly = connection.readOnly
    const dbFavoriteKey = `db:${connection.id}:${dbName}`
    const isDbFavorite = databaseFavorites?.includes(dbFavoriteKey)
    const items: ContextMenuItem[] = [
      { icon: RefreshCw, label: 'Refresh Collections', onClick: () => {
        loadCollections(dbName, true)
      }},
      { type: 'separator' },
      isDbFavorite
        ? { icon: StarOff, label: 'Remove from Favorites', onClick: () => onToggleDatabaseFavorite?.(connection.id, dbName) }
        : { icon: Star, label: 'Add to Favorites', onClick: () => onToggleDatabaseFavorite?.(connection.id, dbName) },
      { type: 'separator' },
      { icon: Download, label: 'Export Collections...', onClick: () => onExportCollections?.(connection.id, connection.name, dbName) },
    ]
    if (!isReadOnly) {
      items.push(
        { icon: Upload, label: 'Import...', onClick: () => onImportCollections?.(connection.id, connection.name, dbName) },
        { type: 'separator' },
        { icon: Trash2, label: 'Drop Database...', onClick: () => onDropDatabase(connection.id, dbName, removeDatabase), danger: true },
      )
    }
    onShowContextMenu(e.clientX, e.clientY, items)
  }

  const handleCollectionContextMenu = (e: React.MouseEvent, dbName: string, collName: string): void => {
    e.preventDefault()
    e.stopPropagation()
    const selection = getContextSelection(collectionSelectionItem(dbName, collName))
    if (selection.length > 1) {
      onShowContextMenu(e.clientX, e.clientY, buildMultiCollectionMenu(selection))
      return
    }

    const isReadOnly = connection.readOnly
    const favoriteKey = `${connection.id}:${dbName}:${collName}`
    const isFavorite = favorites?.has(favoriteKey)
    const items: ContextMenuItem[] = [
      { icon: Layers, label: 'Open Collection', onClick: () => onOpenCollection(connection.id, dbName, collName) },
      { icon: Waypoints, label: 'View Schema...', onClick: () => onViewSchema(connection.id, dbName, collName) },
      { type: 'separator' },
      { icon: Download, label: 'Export', children: [
        { icon: Download, label: 'Export as CSV...', onClick: () => setCollectionExport({ db: dbName, coll: collName, format: 'csv' }) },
        { icon: Download, label: 'Export as JSON...', onClick: () => setCollectionExport({ db: dbName, coll: collName, format: 'json' }) },
        { type: 'separator' },
        { icon: Download, label: 'Export as ZIP...', onClick: () => onExportCollection?.(connection.id, connection.name, dbName, collName) },
      ]},
      { type: 'separator' },
      isFavorite
        ? { icon: StarOff, label: 'Remove from Favorites', onClick: () => onToggleFavorite?.(connection.id, dbName, collName) }
        : { icon: Star, label: 'Add to Favorites', onClick: () => onToggleFavorite?.(connection.id, dbName, collName) },
      { type: 'separator' },
      { icon: ChartColumn, label: 'Show Stats...', onClick: () => onShowStats?.(connection.id, dbName, collName) },
      { icon: FolderTree, label: 'Manage Indexes...', onClick: () => onManageIndexes?.(connection.id, dbName, collName) },
    ]
    if (!isReadOnly) {
      items.push(
        { type: 'separator' },
        { icon: Eraser, label: 'Clear Collection...', onClick: () => onClearCollection(connection.id, dbName, collName), danger: true },
        { icon: Trash2, label: 'Drop Collection...', onClick: () => onDropCollection(connection.id, dbName, collName, removeCollection), danger: true },
      )
    }
    onShowContextMenu(e.clientX, e.clientY, items)
  }

  const getLabel = (): ReactNode => {
    const ReadOnlyBadge = connection.readOnly ? (
      <span className="tree-lock" title="Read-only connection - write operations disabled">
        <LockKeyhole size={10}/>
        <span>Read-Only</span>
      </span>
    ) : null
    const nameWithHighlight = searchQuery ? (
      <HighlightedText text={connection.name} searchQuery={searchQuery} />
    ) : connection.name
    return <>
      <span className="truncate" title={connection.name}>{nameWithHighlight}</span>
      {ReadOnlyBadge}
      {isConnecting && <span className="sr-only">Connecting…</span>}
    </>
  }

  const connectionStatus: ConnectionStatus = isConnecting ? 'connecting' : isConnected ? 'connected' : 'disconnected'

  const getStatusTooltip = (): string => {
    if (isConnecting) {
      return `Connecting to ${connection.name}... Please wait`
    }
    if (isConnected) {
      const dbCount = databases.length
      if (dbCount > 0) {
        return `Connected to ${connection.name} (${dbCount} database${dbCount !== 1 ? 's' : ''}) - Right-click for options`
      }
      return `Connected to ${connection.name} - Right-click for options`
    }
    return `Disconnected - Double-click to connect to ${connection.name}`
  }

  const connectionNodeId = `conn:${connection.id}`

  const handleRowDragStart = (e: React.DragEvent): void => {
    e.dataTransfer.setData('application/x-mongopal-connection', connection.id)
    e.dataTransfer.effectAllowed = 'move'
    onDragStart?.(connection.id)
  }

  const handleRowDragEnd = (): void => {
    onDragEnd?.()
  }

  return (
    <>
    <TreeNode
      label={getLabel()}
      icon={<Server size={15}/>}
      color={connection.color}
      connectionStatus={connectionStatus}
      statusTooltip={getStatusTooltip()}
      level={level}
      expanded={expanded}
      onToggle={() => {
        if (!expanded && !isConnected && !isConnecting) {
          onConnect(connection.id)
        }
        setExpanded(!expanded)
      }}
      onDoubleClick={() => {
        if (!isConnected && !isConnecting) {
          onConnect(connection.id)
        }
        setExpanded(!expanded)
      }}
      selected={selectedItemIds.has(connectionNodeId)}
      onClick={(e) => onSelectItem(connectionSelectionItem(), e)}
      onContextMenu={handleContextMenu}
      nodeId={connectionNodeId}
      isFocused={focusedNodeId === connectionNodeId}
      onFocus={() => onNodeFocus?.(connectionNodeId)}
      draggable={true}
      onDragStart={handleRowDragStart}
      onDragEnd={handleRowDragEnd}
    >
      {isConnected ? (
        databases
          .filter(db => {
            if (!searchQuery) return true
            if (connectionNameMatched) return true
            const dbMatchesSearch = matchingDatabases.includes(db.name)
            const hasMatchingCollections = (matchingCollections[db.name] || []).length > 0
            return dbMatchesSearch || hasMatchingCollections
          })
          .sort((a, b) => {
            const aKey = `db:${connection.id}:${a.name}`
            const bKey = `db:${connection.id}:${b.name}`
            const aIsFav = databaseFavorites?.includes(aKey)
            const bIsFav = databaseFavorites?.includes(bKey)

            if (aIsFav !== bIsFav) return aIsFav ? -1 : 1

            if (dbSortMode === 'lastAccessed') {
              const aAccessed = a.lastAccessedAt ? new Date(a.lastAccessedAt).getTime() : 0
              const bAccessed = b.lastAccessedAt ? new Date(b.lastAccessedAt).getTime() : 0
              if (aAccessed !== bAccessed) return bAccessed - aAccessed
            }
            return a.name.localeCompare(b.name)
          })
          .map((db, _dbIndex, _filteredDbs) => {
          const dbNodeId = `db:${connection.id}:${db.name}`
          const collections = collectionsMap[`${connection.id}:${db.name}`] || []
          const dbMatchesSearch = matchingDatabases.includes(db.name)
          const collectionsMatchingInDb = matchingCollections[db.name] || []

          const dbLabel = searchQuery ? (
            <HighlightedText text={db.name} searchQuery={searchQuery} />
          ) : db.name

          const filteredCollections = searchQuery && !connectionNameMatched && !dbMatchesSearch && collectionsMatchingInDb.length > 0
            ? collections.filter(c => collectionsMatchingInDb.includes(c.name))
            : collections

          const dbFavKey = `db:${connection.id}:${db.name}`
          const isDbFavorite = databaseFavorites?.includes(dbFavKey)

          return (
            <TreeNode
              key={db.name}
              label={dbLabel}
              icon={<Database size={15}/>}
              color={connection.color}
              level={level + 1}
              expanded={getDbExpanded(db.name)}
              onToggle={() => toggleDatabase(db.name)}
              onDoubleClick={() => {
                onSelectDatabase(db.name)
                toggleDatabase(db.name)
              }}
              selected={selectedItemIds.has(dbNodeId)}
              onClick={(e) => onSelectItem(databaseSelectionItem(db.name), e)}
              onContextMenu={(e) => handleDatabaseContextMenu(e, db.name)}
              nodeId={dbNodeId}
              isFocused={focusedNodeId === dbNodeId}
              onFocus={() => onNodeFocus?.(dbNodeId)}
              isFavorite={isDbFavorite}
              onToggleFavorite={() => onToggleDatabaseFavorite?.(connection.id, db.name)}
            >
              {loadingCollections.has(db.name) && (
                <div
                  role="status"
                  aria-label={`Loading collections for ${db.name}`}
                  className="flex items-center gap-2 py-1.5 text-xs text-text-muted"
                  style={{ paddingLeft: `${(level + 2) * 12 + 28}px` }}
                >
                  <span aria-hidden="true" className="h-3 w-3 rounded-full border-2 border-text-muted border-t-transparent animate-spin" />
                  Loading collections…
                </div>
              )}
              {[...filteredCollections].sort((a, b) => {
                const aKey = `${connection.id}:${db.name}:${a.name}`
                const bKey = `${connection.id}:${db.name}:${b.name}`
                const aFav = favorites?.has(aKey) ? 1 : 0
                const bFav = favorites?.has(bKey) ? 1 : 0
                if (aFav !== bFav) return bFav - aFav
                return a.name.localeCompare(b.name)
              }).map((coll, _collIndex) => {
                const itemKey = `${connection.id}:${db.name}:${coll.name}`
                const collNodeId = `coll:${connection.id}:${db.name}:${coll.name}`
                const isFavorite = favorites?.has(itemKey)

                const collLabel = searchQuery ? (
                  <HighlightedText text={coll.name} searchQuery={searchQuery} />
                ) : coll.name

                return (
                  <TreeNode
                    key={coll.name}
                    label={collLabel}
                    icon={<Layers size={15}/>}
                    color={connection.color}
                    count={coll.count}
                    level={level + 2}
                    selected={selectedItemIds.has(collNodeId)}
                    onClick={(e) => {
                      onSelectItem(collectionSelectionItem(db.name, coll.name), e)
                      if (!e.altKey && !e.metaKey && !e.shiftKey) {
                        onSelectCollection(connection.id, db.name, coll.name)
                      }
                    }}
                    onDoubleClick={() => onOpenCollection(connection.id, db.name, coll.name)}
                    onContextMenu={(e) => handleCollectionContextMenu(e, db.name, coll.name)}
                    nodeId={collNodeId}
                    isFocused={focusedNodeId === collNodeId}
                    onFocus={() => onNodeFocus?.(collNodeId)}
                    isFavorite={isFavorite}
                    onToggleFavorite={() => onToggleFavorite?.(connection.id, db.name, coll.name)}
                  />
                )
              })}
            </TreeNode>
          )
        })
      ) : null}
    </TreeNode>

    {/* Collection export dialogs triggered by context menu */}
    {collectionExport?.format === 'csv' && (
      <CSVExportDialog
        open
        connectionId={connection.id}
        database={collectionExport.db}
        collection={collectionExport.coll}
        onClose={() => setCollectionExport(null)}
      />
    )}
    {collectionExport?.format === 'json' && (
      <JSONExportDialog
        open
        connectionId={connection.id}
        database={collectionExport.db}
        collection={collectionExport.coll}
        onClose={() => setCollectionExport(null)}
      />
    )}
    </>
  )
}
