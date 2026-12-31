import React, { useState, useEffect, useRef, useCallback, useMemo, RefObject, ReactNode } from 'react'
import { useNotification } from '../NotificationContext'
import { useConnection, SavedConnection, Folder } from '../contexts/ConnectionContext'
import { useTab } from '../contexts/TabContext'
import ConfirmDialog from '../ConfirmDialog'
import { deletionPolicy } from '../DeleteConfirmation'
import { getErrorSummary } from '../../utils/errorParser'

import type {
  SidebarProps,
  DatabaseInfoWithAccess,
  CollectionInfo,
  ContextMenuItem,
  ContextMenuState,
  ConfirmDialogState,
  SearchResults,
  ConnectionMatchInfo,
  ExtendedSavedConnection,
  FolderHelpers,
  VisibleNode,
  NodeAction,
  DbSortMode,
  SidebarContextValue,
  SidebarSelectionItem,
} from './types'
import { go } from './types'
import { SidebarProvider } from './SidebarContext'
import { ContextMenu } from './ContextMenu'
import { ConnectionNode } from './ConnectionNode'
import { FolderNode } from './FolderNode'
import { findTreeItem, useTreeKeyboardNavigation } from './useTreeKeyboardNavigation'
import {
  ArrowDownAZ, ArrowDownUp, Clock, Folder as FolderIcon, FolderPlus,
  FolderUp, Pencil, Trash2, PanelLeftClose, Plus as PlusIcon, Search, Server, Settings, Unplug, X,
} from 'lucide-react'
import { Mark } from '../workspace/Mark'
import './explorer.css'

const modifier = navigator.platform.toUpperCase().includes('MAC') ? '⌘' : 'Ctrl+'

export default function Sidebar({
  onCollapse,
  onNewConnection,
  onSettings,
  transfersOpen,
  onTransfers,
  onManageConnections,
  onEditConnection,
  onDeleteConnection,
  onExportDatabases,
  onImportDatabases,
  onExportCollections,
  onExportCollection,
  onImportCollections,
  onShowStats,
  onManageIndexes,
  onShowServerInfo,
}: SidebarProps): React.ReactElement {
  const { notify } = useNotification()
  const {
    connections,
    folders,
    activeConnections,
    isConnecting,
    connect,
    disconnect,
    disconnectAll,
    disconnectOthers,
    deleteConnection,
    setSelectedConnection,
    setSelectedDatabase,
    setSelectedCollection,
    duplicateConnection,
    refreshConnection,
    dropDatabase,
    dropCollection,
    clearCollection,
    createFolder,
    deleteFolder,
    moveConnectionToFolder,
    moveFolderToFolder,
    loadConnections,
  } = useConnection()

  const {
    currentTab,
    openTab,
    openSchemaTab,
    closeTabsForConnection,
    closeTabsForDatabase,
    closeTabsForCollection,
    closeAllTabs,
    keepOnlyConnectionTabs,
  } = useTab()

  const [searchQuery, setSearchQuery] = useState('')
  const [databases, setDatabases] = useState<Record<string, DatabaseInfoWithAccess[]>>({})
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({})
  const [showNewFolderInput, setShowNewFolderInput] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null)
  const [renameFolderValue, setRenameFolderValue] = useState('')
  const [selectedItems, setSelectedItems] = useState<SidebarSelectionItem[]>([])
  const [lastSelectedItemId, setLastSelectedItemId] = useState<string | null>(null)
  const [isDisconnectingAll, setIsDisconnectingAll] = useState(false)
  const [draggingConnectionId, setDraggingConnectionId] = useState<string | null>(null)
  const [draggingFolderId, setDraggingFolderId] = useState<string | null>(null)
  const draggingFolderIdRef = useRef<string | null>(null)
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null)
  const [newSubfolderParentId, setNewSubfolderParentId] = useState<string | null>(null)
  const [favorites, setFavorites] = useState<Set<string>>(new Set())
  const [databaseFavorites, setDatabaseFavorites] = useState<string[]>([])
  const [dbSortMode, setDbSortMode] = useState<DbSortMode>(() => {
    try {
      return (localStorage.getItem('mongopal-db-sort-mode') as DbSortMode) || 'alpha'
    } catch {
      return 'alpha'
    }
  })

  const [expandedConnections, setExpandedConnections] = useState<Record<string, boolean>>({})
  const [expandedDatabases, setExpandedDatabases] = useState<Record<string, boolean>>({})
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null)
  const treeRef = useRef<HTMLDivElement>(null)
  const lastAccessedDbNodeRef = useRef<string | null>(null)

  const [collectionsMap, setCollectionsMap] = useState<Record<string, CollectionInfo[]>>({})
  const [searchMetadataLoading, setSearchMetadataLoading] = useState(0)
  const [searchMetadataErrors, setSearchMetadataErrors] = useState<string[]>([])
  const selectedItemIds = useMemo(() => new Set(selectedItems.map(item => item.id)), [selectedItems])
  const metadataCacheRef = useRef({ databases, collectionsMap })
  const metadataRequestsRef = useRef(new Set<string>())
  const metadataRequestGenerationsRef = useRef(new Map<string, number>())
  const activeConnectionIdsRef = useRef(new Set(activeConnections))
  const searchGenerationRef = useRef(0)
  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    metadataCacheRef.current = { databases, collectionsMap }
  }, [databases, collectionsMap])

  useEffect(() => {
    activeConnectionIdsRef.current = new Set(activeConnections)
  }, [activeConnections])

  const folderHelpers = useMemo((): FolderHelpers => {
    const sortFolders = (folderList: Folder[]): Folder[] =>
      [...folderList].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

    const rootFolders = sortFolders(folders.filter(f => !f.parentId))

    const getChildFolders = (parentId: string): Folder[] => sortFolders(folders.filter(f => f.parentId === parentId))

    const getDescendantIds = (folderId: string, visited = new Set<string>()): string[] => {
      if (visited.has(folderId)) return []
      visited.add(folderId)
      const children = getChildFolders(folderId)
      let descendants = children.map(c => c.id)
      children.forEach(child => {
        descendants = [...descendants, ...getDescendantIds(child.id, visited)]
      })
      return descendants
    }

    const getFolderDepth = (folderId: string, depth = 0): number => {
      const folder = folders.find(f => f.id === folderId)
      if (!folder || !folder.parentId) return depth
      return getFolderDepth(folder.parentId, depth + 1)
    }

    return { rootFolders, getChildFolders, getDescendantIds, getFolderDepth }
  }, [folders])
  useEffect(() => {
    activeConnections.forEach(connId => {
      const requestKey = `databases:${connId}`
      if (databases[connId] || !go?.ListDatabases || metadataRequestsRef.current.has(requestKey)) return
      metadataRequestsRef.current.add(requestKey)
      void go.ListDatabases(connId).then(dbs => {
        if (activeConnectionIdsRef.current.has(connId)) {
          setDatabases(prev => ({ ...prev, [connId]: dbs }))
        }
      }).catch(error => {
        if (activeConnectionIdsRef.current.has(connId)) {
          notify.error(`Failed to load databases: ${getErrorSummary(error instanceof Error ? error.message : String(error))}`)
        }
      }).finally(() => {
        metadataRequestsRef.current.delete(requestKey)
      })
    })
  }, [activeConnections, databases, notify])

  useEffect(() => {
    const query = searchQuery.trim()
    if (!query) {
      searchGenerationRef.current += 1
      setSearchMetadataLoading(0)
      setSearchMetadataErrors([])
      return
    }

    const generation = ++searchGenerationRef.current
    setSearchMetadataErrors([])

    const isCurrentRequest = (key: string, connId: string): boolean =>
      isMountedRef.current &&
      metadataRequestGenerationsRef.current.get(key) === searchGenerationRef.current &&
      activeConnectionIdsRef.current.has(connId)

    const startRequest = (key: string, connId: string, request: () => Promise<void>): void => {
      if (metadataRequestsRef.current.has(key)) {
        if (metadataRequestGenerationsRef.current.has(key)) {
          metadataRequestGenerationsRef.current.set(key, generation)
        }
        return
      }
      metadataRequestsRef.current.add(key)
      metadataRequestGenerationsRef.current.set(key, generation)
      setSearchMetadataLoading(previous => previous + 1)
      void request().catch(() => {
        if (isCurrentRequest(key, connId)) {
          const target = key.replace(/^databases:/, '').replace(/^collections:/, '').replace(':', '/')
          setSearchMetadataErrors(previous => previous.includes(target) ? previous : [...previous, target])
        }
      }).finally(() => {
        metadataRequestsRef.current.delete(key)
        if (isCurrentRequest(key, connId)) {
          setSearchMetadataLoading(previous => Math.max(0, previous - 1))
        }
        metadataRequestGenerationsRef.current.delete(key)
      })
    }

    const loadCollections = (connId: string, dbName: string): void => {
      const cacheKey = `${connId}:${dbName}`
      const listCollections = go?.ListCollections
      if (metadataCacheRef.current.collectionsMap[cacheKey] || !listCollections) return
      startRequest(`collections:${cacheKey}`, connId, async () => {
        const loadedCollections = await listCollections(connId, dbName)
        if (isCurrentRequest(`collections:${cacheKey}`, connId)) {
          setCollectionsMap(previous => ({ ...previous, [cacheKey]: loadedCollections }))
        }
      })
    }

    activeConnections.forEach(connId => {
      const cachedDatabases = metadataCacheRef.current.databases[connId]
      if (cachedDatabases) {
        cachedDatabases.forEach(database => loadCollections(connId, database.name))
        return
      }
      const listDatabases = go?.ListDatabases
      if (!listDatabases) return
      startRequest(`databases:${connId}`, connId, async () => {
        const loadedDatabases = await listDatabases(connId)
        if (isCurrentRequest(`databases:${connId}`, connId)) {
          setDatabases(previous => ({ ...previous, [connId]: loadedDatabases }))
          loadedDatabases.forEach(database => loadCollections(connId, database.name))
        }
      })
    })
  }, [searchQuery, activeConnections, databases])


  useEffect(() => {
    if (go?.ListFavorites) {
      go.ListFavorites().then(keys => {
        setFavorites(new Set(keys || []))
      }).catch(err => {
        console.error('Failed to load favorites:', err)
      })
    }
    if (go?.ListDatabaseFavorites) {
      go.ListDatabaseFavorites().then(keys => {
        setDatabaseFavorites(keys || [])
      }).catch(err => {
        console.error('Failed to load database favorites:', err)
      })
    }
  }, [])

  const handleToggleFavorite = useCallback(async (connId: string, dbName: string, collName: string): Promise<void> => {
    const key = `${connId}:${dbName}:${collName}`
    const isFavorite = favorites.has(key)
    try {
      if (isFavorite) {
        await go?.RemoveFavorite?.(connId, dbName, collName)
        setFavorites(prev => {
          const next = new Set(prev)
          next.delete(key)
          return next
        })
        notify.success(`Removed "${collName}" from favorites`)
      } else {
        await go?.AddFavorite?.(connId, dbName, collName)
        setFavorites(prev => new Set([...prev, key]))
        notify.success(`Added "${collName}" to favorites`)
      }
    } catch (err) {
      notify.error(`Failed to update favorites: ${err instanceof Error ? err.message : String(err)}`)
    }
  }, [favorites, notify])

  const handleToggleDatabaseFavorite = useCallback(async (connId: string, dbName: string): Promise<void> => {
    const key = `db:${connId}:${dbName}`
    const isFavorite = databaseFavorites.includes(key)
    try {
      if (isFavorite) {
        await go?.RemoveDatabaseFavorite?.(connId, dbName)
        setDatabaseFavorites(prev => prev.filter(k => k !== key))
        notify.success(`Removed "${dbName}" from favorites`)
      } else {
        await go?.AddDatabaseFavorite?.(connId, dbName)
        setDatabaseFavorites(prev => [...prev, key])
        notify.success(`Added "${dbName}" to favorites`)
      }
    } catch (err) {
      notify.error(`Failed to update database favorites: ${err instanceof Error ? err.message : String(err)}`)
    }
  }, [databaseFavorites, notify])

  const toggleDbSortMode = (): void => {
    const newMode: DbSortMode = dbSortMode === 'alpha' ? 'lastAccessed' : 'alpha'
    setDbSortMode(newMode)
    try {
      localStorage.setItem('mongopal-db-sort-mode', newMode)
    } catch {
      // Ignore localStorage errors
    }
  }

  const searchResults = useMemo((): SearchResults => {
    const query = searchQuery.toLowerCase().trim()

    if (!query) {
      return {
        filteredConnections: connections as ExtendedSavedConnection[],
        matchInfo: {},
        autoExpandConnections: {},
        autoExpandDatabases: {},
      }
    }

    const filteredConnections: ExtendedSavedConnection[] = []
    const matchInfo: Record<string, ConnectionMatchInfo> = {}
    const autoExpandConnections: Record<string, boolean> = {}
    const autoExpandDatabases: Record<string, boolean> = {}

    connections.forEach(conn => {
      const connNameMatches = conn.name.toLowerCase().includes(query)
      const connDatabases = databases[conn.id] || []

      const matchedDatabases: string[] = []
      const matchedCollections: Record<string, string[]> = {}

      connDatabases.forEach(db => {
        const dbNameMatches = db.name.toLowerCase().includes(query)
        const dbCollections = collectionsMap[`${conn.id}:${db.name}`] || []

        const matchedCollsInDb = dbCollections
          .filter(coll => coll.name.toLowerCase().includes(query))
          .map(coll => coll.name)

        if (dbNameMatches) {
          matchedDatabases.push(db.name)
        }

        if (matchedCollsInDb.length > 0) {
          matchedCollections[db.name] = matchedCollsInDb
          autoExpandDatabases[`${conn.id}:${db.name}`] = true
        }
      })

      const hasMatchingDb = matchedDatabases.length > 0
      const hasMatchingColl = Object.keys(matchedCollections).length > 0

      if (connNameMatches || hasMatchingDb || hasMatchingColl) {
        filteredConnections.push(conn as ExtendedSavedConnection)

        matchInfo[conn.id] = {
          matchedConnection: connNameMatches,
          matchedDatabases,
          matchedCollections,
        }

        if ((hasMatchingDb || hasMatchingColl) && !connNameMatches) {
          autoExpandConnections[conn.id] = true
        }
      }
    })

    return {
      filteredConnections,
      matchInfo,
      autoExpandConnections,
      autoExpandDatabases,
    }
  }, [searchQuery, connections, databases, collectionsMap])

  const { filteredConnections, matchInfo, autoExpandConnections, autoExpandDatabases } = searchResults

  const matchingFolderIds = useMemo(() => {
    if (!searchQuery.trim()) return new Set<string>()
    const foldersById = new Map(folders.map(folder => [folder.id, folder]))
    const ids = new Set<string>()
    filteredConnections.forEach(connection => {
      let folderId = connection.folderId
      while (folderId && !ids.has(folderId)) {
        ids.add(folderId)
        folderId = foldersById.get(folderId)?.parentId
      }
    })
    return ids
  }, [searchQuery, filteredConnections, folders])

  const visibleExpandedFolders = useMemo(() => {
    if (!searchQuery.trim()) return expandedFolders
    return { ...expandedFolders, ...Object.fromEntries(Array.from(matchingFolderIds, id => [id, true])) }
  }, [searchQuery, expandedFolders, matchingFolderIds])

  const visibleExpandedConnections = useMemo(() => {
    if (!searchQuery.trim()) return expandedConnections
    return { ...expandedConnections, ...autoExpandConnections }
  }, [searchQuery, expandedConnections, autoExpandConnections])

  const visibleExpandedDatabases = useMemo(() => {
    if (!searchQuery.trim()) return expandedDatabases
    return { ...expandedDatabases, ...autoExpandDatabases }
  }, [searchQuery, expandedDatabases, autoExpandDatabases])

  const sortConnections = (connList: ExtendedSavedConnection[]): ExtendedSavedConnection[] =>
    [...connList].sort((a, b) => {
      const aTime = a.lastAccessedAt ? new Date(a.lastAccessedAt).getTime() : 0
      const bTime = b.lastAccessedAt ? new Date(b.lastAccessedAt).getTime() : 0
      if (aTime !== bTime) return bTime - aTime
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    })

  const rootConnections = sortConnections(filteredConnections.filter(c => !c.folderId))
  const connectionsByFolder = useMemo(() => {
    const byFolder: Record<string, ExtendedSavedConnection[]> = {}
    filteredConnections.forEach(conn => {
      if (conn.folderId) {
        if (!byFolder[conn.folderId]) {
          byFolder[conn.folderId] = []
        }
        byFolder[conn.folderId].push(conn)
      }
    })
    Object.keys(byFolder).forEach(folderId => {
      byFolder[folderId] = sortConnections(byFolder[folderId])
    })
    return byFolder
  }, [filteredConnections])

  const sortDatabases = useCallback((connId: string, databaseList: DatabaseInfoWithAccess[]): DatabaseInfoWithAccess[] => (
    [...databaseList].sort((a, b) => {
      const aIsFavorite = databaseFavorites.includes(`db:${connId}:${a.name}`)
      const bIsFavorite = databaseFavorites.includes(`db:${connId}:${b.name}`)
      if (aIsFavorite !== bIsFavorite) return aIsFavorite ? -1 : 1
      if (dbSortMode === 'lastAccessed') {
        const aAccessed = a.lastAccessedAt ? new Date(a.lastAccessedAt).getTime() : 0
        const bAccessed = b.lastAccessedAt ? new Date(b.lastAccessedAt).getTime() : 0
        if (aAccessed !== bAccessed) return bAccessed - aAccessed
      }
      return a.name.localeCompare(b.name)
    })
  ), [databaseFavorites, dbSortMode])

  const sortCollections = useCallback((connId: string, dbName: string, collectionList: CollectionInfo[]): CollectionInfo[] => (
    [...collectionList].sort((a, b) => {
      const aIsFavorite = favorites.has(`${connId}:${dbName}:${a.name}`)
      const bIsFavorite = favorites.has(`${connId}:${dbName}:${b.name}`)
      if (aIsFavorite !== bIsFavorite) return aIsFavorite ? -1 : 1
      return a.name.localeCompare(b.name)
    })
  ), [favorites])

  const visibleNodes = useMemo((): VisibleNode[] => {
    const nodes: VisibleNode[] = []

    const getChildFolders = (parentId: string): Folder[] =>
      folders.filter(f => f.parentId === parentId)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

    const addFolder = (folder: Folder, _index: number, _totalSiblings: number, parentNodeId: string | null = null): void => {
      const folderNodeId = `folder:${folder.id}`
      const isExpanded = visibleExpandedFolders[folder.id]
      const folderConnections = connectionsByFolder[folder.id] || []
      const childFolders = getChildFolders(folder.id)
      const hasChildren = folderConnections.length > 0 || childFolders.length > 0

      nodes.push({
        id: folderNodeId,
        type: 'folder',
        folderId: folder.id,
        folderName: folder.name,
        hasChildren,
        expanded: isExpanded ?? false,
        parentId: parentNodeId,
      })

      if (isExpanded) {
        childFolders.forEach((childFolder, childIndex) => {
          addFolder(childFolder, childIndex, childFolders.length + folderConnections.length, folderNodeId)
        })
        folderConnections.forEach((conn, connIndex) => {
          addConnection(conn, childFolders.length + connIndex, childFolders.length + folderConnections.length, folderNodeId)
        })
      }
    }

    const addConnection = (conn: ExtendedSavedConnection, _index: number, _totalConnections: number, parentId: string | null = null): void => {
      const connNodeId = `conn:${conn.id}`
      const isConnected = activeConnections.includes(conn.id)
      const connDatabases = databases[conn.id] || []
      const isExpanded = visibleExpandedConnections[conn.id]

      nodes.push({
        id: connNodeId,
        type: 'connection',
        connectionId: conn.id,
        connectionName: conn.name,
        hasChildren: isConnected && connDatabases.length > 0,
        expanded: isExpanded ?? false,
        parentId,
        isConnected,
      })

      if (isExpanded && isConnected) {
        const connectionMatches = matchInfo[conn.id]
        const sortedDatabases = sortDatabases(conn.id, connDatabases)
          .filter(db => !searchQuery || connectionMatches?.matchedConnection || connectionMatches?.matchedDatabases.includes(db.name) || (connectionMatches?.matchedCollections[db.name] || []).length > 0)

        sortedDatabases.forEach((db, dbIndex) => {
          addDatabase(conn, db, dbIndex, sortedDatabases.length, connNodeId)
        })
      }
    }

    const addDatabase = (conn: ExtendedSavedConnection, db: DatabaseInfoWithAccess, _index: number, _totalDbs: number, parentId: string): void => {
      const connId = conn.id
      const dbNodeId = `db:${connId}:${db.name}`
      const dbExpandKey = `${connId}:${db.name}`
      const isExpanded = visibleExpandedDatabases[dbExpandKey]
      const collections = collectionsMap[dbExpandKey] || []
      const hasCollections = collections.length > 0

      nodes.push({
        id: dbNodeId,
        type: 'database',
        connectionId: connId,
        connectionName: conn.name,
        databaseName: db.name,
        hasChildren: hasCollections || true,
        expanded: isExpanded ?? false,
        parentId,
      })

      const connectionMatches = matchInfo[conn.id]
      const filteredCollections = searchQuery && !connectionMatches?.matchedConnection && !connectionMatches?.matchedDatabases.includes(db.name) && (connectionMatches?.matchedCollections[db.name] || []).length > 0
        ? collections.filter(coll => connectionMatches?.matchedCollections[db.name].includes(coll.name))
        : collections

      if (isExpanded && filteredCollections.length > 0) {
        sortCollections(connId, db.name, filteredCollections).forEach((coll) => {
          const collNodeId = `coll:${connId}:${db.name}:${coll.name}`
          nodes.push({
            id: collNodeId,
            type: 'collection',
            connectionId: connId,
            connectionName: conn.name,
            databaseName: db.name,
            collectionName: coll.name,
            hasChildren: false,
            expanded: false,
            parentId: dbNodeId,
          })
        })
      }
    }

    const rootFolders = folderHelpers.rootFolders
    rootFolders.forEach((folder, idx) => addFolder(folder, idx, rootFolders.length + rootConnections.length))

    rootConnections.forEach((conn, idx) => addConnection(conn, rootFolders.length + idx, rootFolders.length + rootConnections.length))

    return nodes
  }, [
    folders,
    folderHelpers.rootFolders,
    rootConnections,
    connectionsByFolder,
    activeConnections,
    databases,
    visibleExpandedFolders,
    visibleExpandedConnections,
    visibleExpandedDatabases,
    collectionsMap,
    searchQuery,
    matchInfo,
    sortDatabases,
    sortCollections,
  ])

  useEffect(() => {
    const visibleSelectableIds = new Set(visibleNodes.filter(node => node.type !== 'folder').map(node => node.id))
    setSelectedItems(previous => {
      const next = previous.filter(item => visibleSelectableIds.has(item.id))
      return next.length === previous.length ? previous : next
    })
    if (lastSelectedItemId && !visibleSelectableIds.has(lastSelectedItemId)) {
      setLastSelectedItemId(null)
    }
  }, [visibleNodes, lastSelectedItemId])

  // Scroll last accessed database into view after reordering
  useEffect(() => {
    if (lastAccessedDbNodeRef.current && dbSortMode === 'lastAccessed') {
      const nodeId = lastAccessedDbNodeRef.current
      // Wait for DOM to update after reordering
      requestAnimationFrame(() => {
        const element = findTreeItem(treeRef.current, nodeId)
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }
        lastAccessedDbNodeRef.current = null
      })
    }
  }, [visibleNodes, dbSortMode])

  const handleNodeAction = useCallback((node: VisibleNode, action: NodeAction): void => {
    if (!node) return

    switch (action) {
      case 'expand':
        if (node.type === 'folder' && node.folderId) {
          setExpandedFolders(prev => ({ ...prev, [node.folderId!]: true }))
        } else if (node.type === 'connection' && node.connectionId) {
          setExpandedConnections(prev => ({ ...prev, [node.connectionId!]: true }))
          if (!node.isConnected) {
            connect(node.connectionId)
          }
        } else if (node.type === 'database' && node.connectionId && node.databaseName) {
          setExpandedDatabases(prev => ({ ...prev, [`${node.connectionId}:${node.databaseName}`]: true }))
        }
        break

      case 'collapse':
        if (node.type === 'folder' && node.folderId) {
          setExpandedFolders(prev => ({ ...prev, [node.folderId!]: false }))
        } else if (node.type === 'connection' && node.connectionId) {
          setExpandedConnections(prev => ({ ...prev, [node.connectionId!]: false }))
        } else if (node.type === 'database' && node.connectionId && node.databaseName) {
          setExpandedDatabases(prev => ({ ...prev, [`${node.connectionId}:${node.databaseName}`]: false }))
        }
        break

      case 'activate':
        if (node.type === 'folder' && node.folderId) {
          setExpandedFolders(prev => ({ ...prev, [node.folderId!]: !prev[node.folderId!] }))
        } else if (node.type === 'connection' && node.connectionId) {
          if (!node.isConnected) {
            connect(node.connectionId)
          }
          setExpandedConnections(prev => ({ ...prev, [node.connectionId!]: !prev[node.connectionId!] }))
        } else if (node.type === 'database' && node.connectionId && node.databaseName) {
          setExpandedDatabases(prev => ({ ...prev, [`${node.connectionId}:${node.databaseName}`]: !prev[`${node.connectionId}:${node.databaseName}`] }))
        } else if (node.type === 'collection' && node.connectionId && node.databaseName && node.collectionName) {
          openTab(node.connectionId, node.databaseName, node.collectionName)
        }
        break
    }
  }, [connect, openTab])

  const { handleKeyDown: handleTreeKeyDown } = useTreeKeyboardNavigation(
    treeRef as RefObject<HTMLDivElement>,
    visibleNodes,
    handleNodeAction,
    focusedNodeId,
    setFocusedNodeId
  )

  const toggleFolder = (folderId: string): void => {
    setExpandedFolders(prev => ({ ...prev, [folderId]: !prev[folderId] }))
  }

  const toSelectionItem = useCallback((node: VisibleNode): SidebarSelectionItem | null => {
    if (node.type === 'connection' && node.connectionId) {
      const conn = connections.find(c => c.id === node.connectionId) as ExtendedSavedConnection | undefined
      return {
        id: node.id,
        type: 'connection',
        connectionId: node.connectionId,
        connectionName: node.connectionName || conn?.name,
        readOnly: conn?.readOnly,
      }
    }

    if (node.type === 'database' && node.connectionId && node.databaseName) {
      const conn = connections.find(c => c.id === node.connectionId) as ExtendedSavedConnection | undefined
      return {
        id: node.id,
        type: 'database',
        connectionId: node.connectionId,
        connectionName: node.connectionName || conn?.name,
        databaseName: node.databaseName,
        readOnly: conn?.readOnly,
      }
    }

    if (node.type === 'collection' && node.connectionId && node.databaseName && node.collectionName) {
      const conn = connections.find(c => c.id === node.connectionId) as ExtendedSavedConnection | undefined
      return {
        id: node.id,
        type: 'collection',
        connectionId: node.connectionId,
        connectionName: node.connectionName || conn?.name,
        databaseName: node.databaseName,
        collectionName: node.collectionName,
        readOnly: conn?.readOnly,
      }
    }

    return null
  }, [connections])

  const applyPrimarySelection = useCallback((item: SidebarSelectionItem): void => {
    setSelectedConnection(item.connectionId)
    setSelectedDatabase(item.databaseName ?? null)
    setSelectedCollection(item.collectionName ?? null)
  }, [setSelectedConnection, setSelectedDatabase, setSelectedCollection])

  // Tab shortcuts should update the explorer without stealing keyboard
  // focus or replacing a multi-selection being prepared for a batch action.
  const syncedTab = useRef<string | null>(null)
  useEffect(() => {
    if (!currentTab) {
      syncedTab.current = null
      return
    }
    if (syncedTab.current === currentTab.id) return
    const node = visibleNodes.find(item => item.type === 'collection' &&
      item.connectionId === currentTab.connectionId && item.databaseName === currentTab.database &&
      item.collectionName === currentTab.collection)
    if (!node) return
    syncedTab.current = currentTab.id
    if (selectedItems.length > 1 || selectedItems[0]?.id === node.id) return
    const item = toSelectionItem(node)
    if (!item) return
    setSelectedItems([item])
    setLastSelectedItemId(item.id)
    applyPrimarySelection(item)
    findTreeItem(treeRef.current, node.id)?.scrollIntoView({ block: 'nearest' })
  }, [currentTab, selectedItems, visibleNodes, toSelectionItem, applyPrimarySelection])

  const handleSelectItem = useCallback((item: SidebarSelectionItem, event: React.MouseEvent): void => {
    const selectedType = selectedItems[0]?.type
    const isToggleSelection = event.altKey || event.metaKey

    if (event.shiftKey && lastSelectedItemId) {
      const start = visibleNodes.findIndex(node => node.id === lastSelectedItemId)
      const end = visibleNodes.findIndex(node => node.id === item.id)
      const lastItem = start >= 0 ? toSelectionItem(visibleNodes[start]) : null

      if (start >= 0 && end >= 0 && lastItem?.type === item.type) {
        const [from, to] = start < end ? [start, end] : [end, start]
        const rangeItems = visibleNodes
          .slice(from, to + 1)
          .map(toSelectionItem)
          .filter((rangeItem): rangeItem is SidebarSelectionItem => rangeItem?.type === item.type)

        setSelectedItems(rangeItems)
        applyPrimarySelection(item)
        return
      }
    }

    if (isToggleSelection) {
      if (selectedType && selectedType !== item.type) {
        setSelectedItems([item])
        setLastSelectedItemId(item.id)
        applyPrimarySelection(item)
        return
      }

      const exists = selectedItems.some(selected => selected.id === item.id)
      const next = exists
        ? selectedItems.filter(selected => selected.id !== item.id)
        : [...selectedItems, item]

      setSelectedItems(next)
      if (exists) {
        if (next.length === 0) {
          setLastSelectedItemId(null)
          setSelectedConnection(null)
          setSelectedDatabase(null)
          setSelectedCollection(null)
        }
      } else {
        setLastSelectedItemId(item.id)
        applyPrimarySelection(item)
      }
      return
    }

    setSelectedItems([item])
    setLastSelectedItemId(item.id)
    applyPrimarySelection(item)
  }, [
    selectedItems,
    lastSelectedItemId,
    visibleNodes,
    toSelectionItem,
    applyPrimarySelection,
    setSelectedConnection,
    setSelectedDatabase,
    setSelectedCollection,
  ])

  const getContextSelection = useCallback((item: SidebarSelectionItem): SidebarSelectionItem[] => {
    if (selectedItems.length > 1 && selectedItems.some(selected => selected.id === item.id)) {
      return selectedItems
    }
    setSelectedItems([item])
    setLastSelectedItemId(item.id)
    applyPrimarySelection(item)
    return [item]
  }, [selectedItems, applyPrimarySelection])

  const handleCreateFolder = async (parentId = ''): Promise<void> => {
    if (!newFolderName.trim()) return
    try {
      await createFolder(newFolderName.trim(), parentId)
      setNewFolderName('')
      setShowNewFolderInput(false)
      setNewSubfolderParentId(null)
      notify.success('Folder created')
      if (parentId) {
        setExpandedFolders(prev => ({ ...prev, [parentId]: true }))
      }
    } catch (err) {
      notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
    }
  }

  const handleDeleteFolder = async (folderId: string): Promise<void> => {
    try {
      await deleteFolder(folderId)
      notify.success('Folder deleted')
    } catch (err) {
      notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
    }
  }

  const handleRenameFolder = async (folderId: string, newName: string): Promise<void> => {
    if (!newName.trim()) return
    try {
      const folder = folders.find(f => f.id === folderId)
      if (go?.UpdateFolder) {
        await go.UpdateFolder(folderId, newName.trim(), folder?.parentId || '')
        await loadConnections()
        notify.success('Folder renamed')
      }
    } catch (err) {
      notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
    } finally {
      setRenamingFolderId(null)
      setRenameFolderValue('')
    }
  }

  const handleConnectionDragStart = (connId: string): void => {
    setDraggingConnectionId(connId)
  }

  const handleConnectionDragEnd = (): void => {
    setDraggingConnectionId(null)
    setDragOverFolderId(null)
  }

  const handleFolderDragStart = (folderId: string): void => {
    draggingFolderIdRef.current = folderId
    setDraggingFolderId(folderId)
  }

  const handleFolderDragEnd = (): void => {
    draggingFolderIdRef.current = null
    setDraggingFolderId(null)
    setDragOverFolderId(null)
  }

  const handleFolderDragOver = (e: React.DragEvent, folderId: string | null): void => {
    e.preventDefault()
    e.stopPropagation()

    if (draggingFolderIdRef.current === folderId) {
      e.dataTransfer.dropEffect = 'none'
      return
    }

    if (draggingConnectionId || draggingFolderIdRef.current) {
      if (draggingFolderIdRef.current && folderId) {
        const descendants = folderHelpers.getDescendantIds(draggingFolderIdRef.current)
        if (descendants.includes(folderId)) {
          e.dataTransfer.dropEffect = 'none'
          return
        }
      }
      e.dataTransfer.dropEffect = 'move'
      setDragOverFolderId(folderId || 'root')
    }
  }

  const handleFolderDragLeave = (e: React.DragEvent): void => {
    e.preventDefault()
    const relatedTarget = e.relatedTarget as Node | null
    if (!e.currentTarget.contains(relatedTarget)) {
      setDragOverFolderId(null)
    }
  }

  const handleFolderDrop = async (e: React.DragEvent, targetFolderId: string | null): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()

    const connId = e.dataTransfer.getData('application/x-mongopal-connection')
    if (connId && connId !== '') {
      const conn = connections.find(c => c.id === connId)
      const targetId = targetFolderId || ''
      const currentFolderId = conn?.folderId || ''
      if (conn && currentFolderId !== targetId) {
        try {
          await moveConnectionToFolder(connId, targetId)
          const folderName = targetFolderId
            ? folders.find(f => f.id === targetFolderId)?.name || 'folder'
            : 'root'
          notify.success(`Moved connection to ${folderName}`)
        } catch (err) {
          notify.error(`Failed to move connection: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }

    const sourceFolderId = e.dataTransfer.getData('application/x-mongopal-folder')
    if (sourceFolderId && sourceFolderId !== '') {
      const sourceFolder = folders.find(f => f.id === sourceFolderId)
      const targetId = targetFolderId || ''
      const currentParentId = sourceFolder?.parentId || ''

      if (sourceFolderId === targetFolderId) {
        draggingFolderIdRef.current = null
        setDraggingFolderId(null)
        setDragOverFolderId(null)
        return
      }
      const descendants = folderHelpers.getDescendantIds(sourceFolderId)
      if (targetFolderId && descendants.includes(targetFolderId)) {
        notify.warning('Cannot move folder into its own subfolder')
        draggingFolderIdRef.current = null
        setDraggingFolderId(null)
        setDragOverFolderId(null)
        return
      }

      if (sourceFolder && currentParentId !== targetId) {
        try {
          await moveFolderToFolder(sourceFolderId, targetId)
          const folderName = targetFolderId
            ? folders.find(f => f.id === targetFolderId)?.name || 'folder'
            : 'root'
          notify.success(`Moved folder to ${folderName}`)
        } catch (err) {
          notify.error(`Failed to move folder: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }

    setDraggingConnectionId(null)
    draggingFolderIdRef.current = null
    setDraggingFolderId(null)
    setDragOverFolderId(null)
  }

  const showContextMenu = (x: number, y: number, items: ContextMenuItem[]): void => {
    setContextMenu({ x, y, items })
  }

  const handleCopyURI = async (conn: SavedConnection): Promise<void> => {
    try {
      await navigator.clipboard.writeText(conn.uri)
      notify.success('Connection URI copied to clipboard')
    } catch (err) {
      console.error('Failed to copy URI:', err)
      notify.error('Failed to copy URI to clipboard')
    }
  }

  const handleDisconnect = async (connId: string): Promise<void> => {
    await disconnect(connId, closeTabsForConnection)
  }

  const handleDisconnectAll = async (): Promise<void> => {
    if (isDisconnectingAll) {
      return
    }

    setIsDisconnectingAll(true)
    try {
      if ((await disconnectAll(closeAllTabs)) === false) return
      setDatabases({})
      setCollectionsMap({})
      setExpandedConnections({})
      setExpandedDatabases({})
      setSelectedItems([])
      setLastSelectedItemId(null)
      setFocusedNodeId(null)
      setSelectedConnection(null)
      setSelectedDatabase(null)
      setSelectedCollection(null)
      lastAccessedDbNodeRef.current = null
    } finally {
      setIsDisconnectingAll(false)
    }
  }

  const handleDisconnectOthers = async (keepConnId: string): Promise<void> => {
    await disconnectOthers(keepConnId, keepOnlyConnectionTabs)
  }

  const handleDropDatabase = (connId: string, dbName: string, removeFromState: (dbName: string) => void): void => {
    const connection = connections.find(item => item.id === connId) as ExtendedSavedConnection | undefined
    const target: SidebarSelectionItem = {
      id: `db:${connId}:${dbName}`,
      type: 'database',
      connectionId: connId,
      connectionName: connection?.name,
      databaseName: dbName,
      readOnly: connection?.readOnly,
    }
    if (!validateDestructiveTargets([target], 'database')) return
    setConfirmDialog({
      title: `Drop Database "${dbName}"?`,
      message: `This will permanently delete ${formatNamespace(target)} and ALL its collections. This action cannot be undone.`,
      connectionIds: [connId],
      confirmText: 'Drop Database',
      confirmStyle: 'danger',
      onConfirm: async () => {
        if (!validateDestructiveTargets([target], 'database')) {
          setConfirmDialog(null)
          return
        }
        try {
          if ((await closeTabsForDatabase(connId, dbName)) === false) return
          await dropDatabase(connId, dbName)
          removeFromState?.(dbName)
          setDatabases(prev => ({
            ...prev,
            [connId]: (prev[connId] || []).filter(db => db.name !== dbName)
          }))
          notify.success(`Database "${dbName}" dropped`)
          setConfirmDialog(null)
        } catch (err) {
          notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
        }
      },
    })
  }

  const handleDropCollection = (connId: string, dbName: string, collName: string, removeFromState: (dbName: string, collName: string) => void): void => {
    const connection = connections.find(item => item.id === connId) as ExtendedSavedConnection | undefined
    const target: SidebarSelectionItem = {
      id: `coll:${connId}:${dbName}:${collName}`,
      type: 'collection',
      connectionId: connId,
      connectionName: connection?.name,
      databaseName: dbName,
      collectionName: collName,
      readOnly: connection?.readOnly,
    }
    if (!validateDestructiveTargets([target], 'collection')) return
    setConfirmDialog({
      title: `Drop Collection "${collName}"?`,
      message: `This will permanently delete ${formatNamespace(target)} and ALL its documents. This action cannot be undone.`,
      connectionIds: [connId],
      confirmText: 'Drop Collection',
      confirmStyle: 'danger',
      onConfirm: async () => {
        if (!validateDestructiveTargets([target], 'collection')) {
          setConfirmDialog(null)
          return
        }
        try {
          if ((await closeTabsForCollection(connId, dbName, collName)) === false) return
          await dropCollection(connId, dbName, collName)
          removeFromState?.(dbName, collName)
          notify.success(`Collection "${collName}" dropped`)
          setConfirmDialog(null)
        } catch (err) {
          notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
        }
      },
    })
  }

  const handleClearCollection = (connId: string, dbName: string, collName: string): void => {
    const connection = connections.find(item => item.id === connId) as ExtendedSavedConnection | undefined
    const target: SidebarSelectionItem = {
      id: `coll:${connId}:${dbName}:${collName}`,
      type: 'collection',
      connectionId: connId,
      connectionName: connection?.name,
      databaseName: dbName,
      collectionName: collName,
      readOnly: connection?.readOnly,
    }
    if (!validateDestructiveTargets([target], 'collection')) return
    setConfirmDialog({
      title: `Clear Collection "${collName}"?`,
      message: `This will delete ALL documents in ${formatNamespace(target)}. The collection structure will be preserved. This action cannot be undone.`,
      connectionIds: [connId],
      confirmText: 'Clear Collection',
      confirmStyle: 'danger',
      onConfirm: async () => {
        if (!validateDestructiveTargets([target], 'collection')) {
          setConfirmDialog(null)
          return
        }
        try {
          await clearCollection(connId, dbName, collName)
          notify.success(`Collection "${collName}" cleared`)
          setConfirmDialog(null)
        } catch (err) {
          notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
        }
      },
    })
  }

  const clearSelectedItems = (): void => {
    setSelectedItems([])
    setLastSelectedItemId(null)
  }

  const formatNamespace = (item: SidebarSelectionItem): string => {
    const connectionName = item.connectionName || connections.find(connection => connection.id === item.connectionId)?.name || item.connectionId
    if (item.collectionName) return `${connectionName}/${item.databaseName}/${item.collectionName}`
    if (item.databaseName) return `${connectionName}/${item.databaseName}`
    return connectionName
  }

  const validateDestructiveTargets = (items: SidebarSelectionItem[], type: SidebarSelectionItem['type']): boolean => {
    const visibleIds = new Set(Array.from(document.querySelectorAll<HTMLElement>('[data-node-id]'))
      .map(node => node.dataset.nodeId)
      .filter((id): id is string => Boolean(id)))
    const ids = new Set(items.map(item => item.id))
    const isValid = items.length > 0
      && ids.size === items.length
      && items.every(item => item.type === type && visibleIds.has(item.id) && (type === 'connection' || !item.readOnly))
    if (!isValid) {
      notify.warning('The selection changed or is no longer visible. Review the visible items and try again.')
    }
    return isValid
  }

  const handleConnectConnections = (items: SidebarSelectionItem[]): void => {
    items
      .filter(item => !activeConnections.includes(item.connectionId))
      .forEach(item => {
        connect(item.connectionId)
      })
  }

  const handleDisconnectConnections = (items: SidebarSelectionItem[]): void => {
    items
      .filter(item => activeConnections.includes(item.connectionId))
      .forEach(item => {
        disconnect(item.connectionId, closeTabsForConnection)
      })
  }

  const handleRefreshConnection = useCallback(async (connId: string): Promise<void> => {
    const refreshedDatabases = await refreshConnection(connId)
    if (refreshedDatabases !== null) {
      setDatabases(prev => ({ ...prev, [connId]: refreshedDatabases }))
    }
  }, [refreshConnection])

  const handleRefreshConnections = (items: SidebarSelectionItem[]): void => {
    items.forEach(item => {
      void handleRefreshConnection(item.connectionId)
    })
  }

  const handleDeleteConnections = (items: SidebarSelectionItem[]): void => {
    const uniqueItems = Array.from(new Map(items.map(item => [item.connectionId, item])).values())
    if (!validateDestructiveTargets(uniqueItems, 'connection')) return
    setConfirmDialog({
      title: `Delete ${uniqueItems.length} Connections?`,
      message: `Delete the following connections:\n\n${uniqueItems.map(formatNamespace).join('\n')}\n\nThis action cannot be undone.`,
      confirmText: 'Delete Connections',
      confirmStyle: 'danger',
      onConfirm: async () => {
        if (!validateDestructiveTargets(uniqueItems, 'connection')) {
          setConfirmDialog(null)
          return
        }
        try {
          for (const item of uniqueItems) {
            if (activeConnections.includes(item.connectionId)) {
              if ((await disconnect(item.connectionId, closeTabsForConnection)) === false) return
            }
            await deleteConnection(item.connectionId)
          }
          clearSelectedItems()
          setConfirmDialog(null)
        } catch (err) {
          notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
        }
      },
    })
  }

  const handleDropDatabases = (items: SidebarSelectionItem[]): void => {
    const targets = items.filter(item => item.databaseName)
    if (!validateDestructiveTargets(targets, 'database')) return
    setConfirmDialog({
      title: `Drop ${targets.length} Databases?`,
      message: `This will permanently delete the following databases and ALL their collections:\n\n${targets.map(formatNamespace).join('\n')}\n\nThis action cannot be undone.`,
      connectionIds: targets.map(item => item.connectionId),
      confirmText: 'Drop Databases',
      confirmStyle: 'danger',
      onConfirm: async () => {
        if (!validateDestructiveTargets(targets, 'database')) {
          setConfirmDialog(null)
          return
        }
        try {
          for (const item of targets) {
            if ((await closeTabsForDatabase(item.connectionId, item.databaseName!)) === false) return
            await dropDatabase(item.connectionId, item.databaseName!)
          }

          setDatabases(prev => {
            const next = { ...prev }
            targets.forEach(item => {
              next[item.connectionId] = (next[item.connectionId] || []).filter(db => db.name !== item.databaseName)
            })
            return next
          })
          setCollectionsMap(prev => {
            const next = { ...prev }
            targets.forEach(item => {
              delete next[`${item.connectionId}:${item.databaseName}`]
            })
            return next
          })
          clearSelectedItems()
          notify.success(`${targets.length} database${targets.length !== 1 ? 's' : ''} dropped`)
          setConfirmDialog(null)
        } catch (err) {
          notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
        }
      },
    })
  }

  const handleDropCollections = (items: SidebarSelectionItem[]): void => {
    const targets = items.filter(item => item.databaseName && item.collectionName)
    if (!validateDestructiveTargets(targets, 'collection')) return
    setConfirmDialog({
      title: `Drop ${targets.length} Collections?`,
      message: `This will permanently delete the following collections and ALL their documents:\n\n${targets.map(formatNamespace).join('\n')}\n\nThis action cannot be undone.`,
      connectionIds: targets.map(item => item.connectionId),
      confirmText: 'Drop Collections',
      confirmStyle: 'danger',
      onConfirm: async () => {
        if (!validateDestructiveTargets(targets, 'collection')) {
          setConfirmDialog(null)
          return
        }
        try {
          for (const item of targets) {
            if ((await closeTabsForCollection(item.connectionId, item.databaseName!, item.collectionName!)) === false) return
            await dropCollection(item.connectionId, item.databaseName!, item.collectionName!)
          }

          setCollectionsMap(prev => {
            const next = { ...prev }
            targets.forEach(item => {
              const key = `${item.connectionId}:${item.databaseName}`
              next[key] = (next[key] || []).filter(coll => coll.name !== item.collectionName)
            })
            return next
          })
          clearSelectedItems()
          notify.success(`${targets.length} collection${targets.length !== 1 ? 's' : ''} dropped`)
          setConfirmDialog(null)
        } catch (err) {
          notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
        }
      },
    })
  }

  const handleClearCollections = (items: SidebarSelectionItem[]): void => {
    const targets = items.filter(item => item.databaseName && item.collectionName)
    if (!validateDestructiveTargets(targets, 'collection')) return
    setConfirmDialog({
      title: `Clear ${targets.length} Collections?`,
      message: `This will delete ALL documents in the following collections:\n\n${targets.map(formatNamespace).join('\n')}\n\nThe collection structures will be preserved. This action cannot be undone.`,
      connectionIds: targets.map(item => item.connectionId),
      confirmText: 'Clear Collections',
      confirmStyle: 'danger',
      onConfirm: async () => {
        if (!validateDestructiveTargets(targets, 'collection')) {
          setConfirmDialog(null)
          return
        }
        try {
          for (const item of targets) {
            await clearCollection(item.connectionId, item.databaseName!, item.collectionName!)
          }
          notify.success(`${targets.length} collection${targets.length !== 1 ? 's' : ''} cleared`)
          setConfirmDialog(null)
        } catch (err) {
          notify.error(getErrorSummary(err instanceof Error ? err.message : String(err)))
        }
      },
    })
  }

  const handleSelectCollection = (connId: string, dbName: string, collName: string): void => {
    setSelectedConnection(connId)
    setSelectedDatabase(dbName)
    setSelectedCollection(collName)
  }

  const handleOpenCollection = (connId: string, dbName: string, collName: string): void => {
    setSelectedCollection(collName)
    openTab(connId, dbName, collName)
  }

  const handleCollectionsLoaded = useCallback((connId: string, dbName: string, collections: CollectionInfo[]) => {
    if (!activeConnectionIdsRef.current.has(connId)) return
    setCollectionsMap(prev => ({ ...prev, [`${connId}:${dbName}`]: collections }))
  }, [])

  const sidebarContextValue: SidebarContextValue = {
    searchQuery,
    selectedItems,
    selectedItemIds,
    onSelectItem: handleSelectItem,
    getContextSelection,
    favorites,
    databaseFavorites,
    onToggleFavorite: handleToggleFavorite,
    onToggleDatabaseFavorite: handleToggleDatabaseFavorite,
    dbSortMode,
    focusedNodeId,
    onNodeFocus: setFocusedNodeId,
    expandedConnections: visibleExpandedConnections,
    setExpandedConnections,
    expandedDatabases: visibleExpandedDatabases,
    setExpandedDatabases,
    collectionsMap,
    onShowContextMenu: showContextMenu,
    onConnect: connect,
    onDisconnect: handleDisconnect,
    onDisconnectOthers: handleDisconnectOthers,
    activeConnections,
    onConnectConnections: handleConnectConnections,
    onDisconnectConnections: handleDisconnectConnections,
    onRefreshConnections: handleRefreshConnections,
    onDeleteConnections: handleDeleteConnections,
    onSelectDatabase: setSelectedDatabase,
    onSelectCollection: handleSelectCollection,
    onOpenCollection: handleOpenCollection,
    onViewSchema: openSchemaTab,
    onShowStats,
    onManageIndexes,
    onDropDatabase: handleDropDatabase,
    onDropCollection: handleDropCollection,
    onClearCollection: handleClearCollection,
    onDropDatabases: handleDropDatabases,
    onDropCollections: handleDropCollections,
    onClearCollections: handleClearCollections,
    onExportDatabases,
    onImportDatabases,
    onExportCollections,
    onExportCollection,
    onImportCollections,
    onCollectionsLoaded: handleCollectionsLoaded,
    onDatabaseAccessed: (connId: string, dbName: string) => {
      lastAccessedDbNodeRef.current = `db:${connId}:${dbName}`
      setDatabases(prev => ({
        ...prev,
        [connId]: (prev[connId] || []).map(db =>
          db.name === dbName ? { ...db, lastAccessedAt: new Date().toISOString() } : db
        )
      }))
    },
    onError: notify.error,
  }

  const renderFolderNode = (folder: Folder, _index: number, _siblings: number, level = 0): ReactNode => {
    const folderConnections = connectionsByFolder[folder.id] || []
    const childFolders = folderHelpers.getChildFolders(folder.id)

    if (renamingFolderId === folder.id) {
      return (
        <div key={folder.id} className="px-2 py-1" style={{ paddingLeft: `${level * 12 + 8}px` }}>
          <div className="flex items-center gap-1">
            <span className="text-text-muted"><FolderIcon size={16} /></span>
            <input
              type="text"
              className="input py-0.5 px-2 text-sm flex-1"
              value={renameFolderValue}
              onChange={(e) => setRenameFolderValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRenameFolder(folder.id, renameFolderValue)
                if (e.key === 'Escape') {
                  setRenamingFolderId(null)
                  setRenameFolderValue('')
                }
              }}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              onBlur={() => {
                if (renameFolderValue.trim() && renameFolderValue !== folder.name) {
                  handleRenameFolder(folder.id, renameFolderValue)
                } else {
                  setRenamingFolderId(null)
                  setRenameFolderValue('')
                }
              }}
              autoFocus
            />
          </div>
        </div>
      )
    }

    const handleContextMenu = (e: React.MouseEvent): void => {
      e.preventDefault()
      const menuItems: ContextMenuItem[] = [
        { icon: Pencil, label: 'Rename', onClick: () => {
          setRenamingFolderId(folder.id)
          setRenameFolderValue(folder.name)
        }},
        { icon: FolderPlus, label: 'New Subfolder', onClick: () => {
          setNewSubfolderParentId(folder.id)
          setNewFolderName('')
          setShowNewFolderInput(true)
          setExpandedFolders(prev => ({ ...prev, [folder.id]: true }))
        }},
      ]
      if (folder.parentId) {
        menuItems.push({ icon: FolderUp, label: 'Move to Root', onClick: async () => {
          try {
            await moveFolderToFolder(folder.id, '')
            notify.success('Moved folder to root')
          } catch (err) {
            notify.error(`Failed to move folder: ${err instanceof Error ? err.message : String(err)}`)
          }
        }})
      }
      menuItems.push({ type: 'separator' })
      menuItems.push({ icon: Trash2, label: 'Delete Folder', onClick: () => handleDeleteFolder(folder.id), danger: true })
      showContextMenu(e.clientX, e.clientY, menuItems)
    }

    return (
      <FolderNode
        key={folder.id}
        folder={folder}
        level={level}
        childFolders={childFolders}
        folderConnections={folderConnections}
        expanded={visibleExpandedFolders[folder.id] ?? false}
        onToggle={() => toggleFolder(folder.id)}
        onContextMenu={handleContextMenu}
        focusedNodeId={focusedNodeId}
        onNodeFocus={setFocusedNodeId}
        onDragStart={handleFolderDragStart}
        onDragEnd={handleFolderDragEnd}
        onDragOver={(e) => handleFolderDragOver(e, folder.id)}
        onDragLeave={handleFolderDragLeave}
        onDrop={(e) => handleFolderDrop(e, folder.id)}
        isDragOver={dragOverFolderId === folder.id}
        renderFolderNode={renderFolderNode}
        renderConnectionNode={renderConnectionNode}
      />
    )
  }

  const renderConnectionNode = (conn: ExtendedSavedConnection, _index: number, _totalConnections: number, level = 0): ReactNode => {
    const connMatchInfo = matchInfo[conn.id] || {
      matchedConnection: false,
      matchedDatabases: [],
      matchedCollections: {},
    }

    return (
      <ConnectionNode
        key={conn.id}
        connection={conn}
        isConnected={activeConnections.includes(conn.id)}
        isConnecting={isConnecting(conn.id)}
        databases={databases[conn.id] || []}
        onEdit={() => onEditConnection(conn)}
        onDelete={() => onDeleteConnection(conn.id)}
        onDuplicate={() => duplicateConnection(conn.id)}
        onCopyURI={() => handleCopyURI(conn)}
        onRefresh={() => void handleRefreshConnection(conn.id)}
        onShowServerInfo={() => onShowServerInfo?.(conn.id, conn.name)}
        onDragStart={handleConnectionDragStart}
        onDragEnd={handleConnectionDragEnd}
        level={level}
        connectionNameMatched={connMatchInfo.matchedConnection}
        matchingDatabases={connMatchInfo.matchedDatabases}
        matchingCollections={connMatchInfo.matchedCollections}
      />
    )
  }

  return (
    <SidebarProvider value={sidebarContextValue}>
      <aside className="explorer" aria-label="Explorer">
        <header className="explorer-brand">
          <Mark />
          <span>MongoPal</span>
          {onCollapse && (
            <button className="icon-btn" title="Hide explorer" aria-label="Hide explorer" onClick={onCollapse}>
              <PanelLeftClose size={16}/>
            </button>
          )}
        </header>
        <div className="explorer-tools">
          <h2>Explorer</h2>
          <button className="icon-btn" onClick={() => setShowNewFolderInput(true)}
            title="New Folder" aria-label="New Folder">
            <FolderPlus size={15}/>
          </button>
          <button className="icon-btn" onClick={toggleDbSortMode}
            title={dbSortMode === 'alpha' ? 'Sort by Name (click for Recent)' : 'Sort by Recent (click for Name)'}>
            {dbSortMode === 'alpha' ? <ArrowDownAZ size={15}/> : <Clock size={15}/>}
          </button>
          {activeConnections.length > 0 && (
            <button className="icon-btn" onClick={handleDisconnectAll}
              title={`Disconnect All (${activeConnections.length})`}
              aria-label="Disconnect all connections"
              disabled={isDisconnectingAll}>
              <Unplug size={15}/>
            </button>
          )}
          {onNewConnection && (
            <button className="icon-btn" title="New connection" aria-label="New connection" onClick={onNewConnection}>
              <PlusIcon size={17}/>
            </button>
          )}
        </div>
        <div className="explorer-search">
          <Search size={15} />
          <input
            id="explorer-search"
            type="text"
            aria-label="Search connections, databases and collections"
            placeholder="Search explorer"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') setSearchQuery('')
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                treeRef.current?.querySelector<HTMLElement>('[data-node-id]')?.focus()
              }
            }}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          {searchQuery ? (
            <button className="icon-btn" onClick={() => {
              setSearchQuery('')
              document.getElementById('explorer-search')?.focus()
            }} title="Clear search" aria-label="Clear search"><X size={14}/></button>
          ) : <kbd>{modifier}K</kbd>}
        </div>
        {searchQuery.trim() && (
          <div className="explorer-search-status" aria-live="polite">
            <span>Searching {activeConnections.length} connected server{activeConnections.length === 1 ? '' : 's'}</span>
            {searchMetadataLoading > 0 && <span> · Loading metadata…</span>}
            {searchMetadataErrors.length > 0 && <span> · Partial results. Could not load {searchMetadataErrors.join(', ')}</span>}
          </div>
        )}

        {/* New folder input (inline) */}
        {showNewFolderInput && (
          <div className="px-2 py-1.5 border-b border-border">
            {newSubfolderParentId && (
              <div className="text-xs text-text-muted mb-1">
                New subfolder in: {folders.find(f => f.id === newSubfolderParentId)?.name}
              </div>
            )}
            <div className="flex gap-1">
              <input
                type="text"
                className="input min-w-0 flex-1"
                placeholder={newSubfolderParentId ? "Subfolder name" : "Folder name"}
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateFolder(newSubfolderParentId || '')
                  if (e.key === 'Escape') {
                    setShowNewFolderInput(false)
                    setNewFolderName('')
                    setNewSubfolderParentId(null)
                  }
                }}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                autoFocus
              />
              <button className="btn btn-ghost p-1" aria-label="Create folder" onClick={() => handleCreateFolder(newSubfolderParentId || '')}>
                <PlusIcon className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Connection tree */}
        <div
          ref={treeRef}
          className="explorer-tree"
          aria-label="Connections"
          role={visibleNodes.length ? 'tree' : 'status'}
          aria-multiselectable={visibleNodes.length ? true : undefined}
          tabIndex={visibleNodes.length > 0 ? 0 : -1}
          onKeyDown={handleTreeKeyDown}
          onFocus={(e) => {
            if (e.target === treeRef.current && visibleNodes.length > 0 && !focusedNodeId) {
              setFocusedNodeId(visibleNodes[0].id)
              const firstNode = findTreeItem(treeRef.current, visibleNodes[0].id)
              firstNode?.focus()
            }
          }}
        >
          {filteredConnections.length === 0 && folderHelpers.rootFolders.length === 0 ? (
            <p className="explorer-empty">{connections.length === 0 ? 'No connections yet' : 'No matching connections'}</p>
          ) : (
            <>
              {/* Folders (only root folders, children rendered recursively) */}
              {folderHelpers.rootFolders.map((folder, folderIndex) =>
                renderFolderNode(folder, folderIndex, folderHelpers.rootFolders.length + rootConnections.length, 0)
              )}

              {/* Root connections (no folder) - also a drop zone */}
              <div
                className={`root-drop-zone ${dragOverFolderId === 'root' ? 'drag-over' : ''}`}
                onDragOver={(e) => handleFolderDragOver(e, null)}
                onDragLeave={handleFolderDragLeave}
                onDrop={(e) => handleFolderDrop(e, null)}
              >
                {rootConnections.map((conn, connIndex) =>
                  renderConnectionNode(conn, folderHelpers.rootFolders.length + connIndex, folderHelpers.rootFolders.length + rootConnections.length)
                )}
                {/* Show drop indicator when dragging something from inside a folder */}
                {((draggingConnectionId && connections.find(c => c.id === draggingConnectionId)?.folderId) ||
                  (draggingFolderId && folders.find(f => f.id === draggingFolderId)?.parentId)) && (
                  <div
                    className={`px-4 py-2 text-xs text-text-muted italic border border-dashed rounded mx-2 my-1 transition-colors ${
                      dragOverFolderId === 'root'
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border-light'
                    }`}
                  >
                    Drop here to move to root
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <footer className="explorer-links">
          <button title="Manage Connections" onClick={onManageConnections}>
            <Server size={15}/>Manage connections
          </button>
          {onTransfers && (
            <button title="Transfers" aria-controls="transfer-manager" aria-expanded={transfersOpen} onClick={onTransfers}>
              <ArrowDownUp size={15}/>Transfers
            </button>
          )}
          {onSettings && (
            <button title={`Settings (${modifier},)`} onClick={onSettings}>
              <Settings size={15}/>Settings<kbd>{modifier},</kbd>
            </button>
          )}
        </footer>
      </aside>
      {/* Context Menu */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* Confirmation Dialog */}
      {confirmDialog && (
        <ConfirmDialog
          open={true}
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmLabel={confirmDialog.confirmText}
          danger={confirmDialog.confirmStyle === 'danger'}
          protection={deletionPolicy(connections.filter(conn => confirmDialog.connectionIds?.includes(conn.id)))}
          onConfirm={confirmDialog.onConfirm}
          onCancel={() => setConfirmDialog(null)}
        />
      )}
    </SidebarProvider>
  )
}

// Also export as named for backward compatibility
export { Sidebar }
