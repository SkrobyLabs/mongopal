import { useCallback, useMemo, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import {
  ArrowUpToLine, Check, ChevronRight, Copy, Download, Ellipsis, Folder as FolderIcon, FolderPlus,
  LoaderCircle, LockKeyhole, Pencil, Plus, Search, Server, Trash2, Upload, X,
} from 'lucide-react'
import { useConnection, type Folder, type SavedConnection } from './contexts/ConnectionContext'
import { useTab } from './contexts/TabContext'
import { useNotification } from './NotificationContext'
import ConfirmDialog, { type ConfirmDialogProps } from './ConfirmDialog'
import ConnectionShareOverlay from './connection-form/components/ConnectionShareOverlay'
import { ConnectionMenu, type ConnectionMenuItem, type ConnectionMenuState } from './connection-form/components/ConnectionMenu'
import { canMoveFolder, connectionDirectory, folderPath, type ConnectionGroup } from './connection-form/connectionDirectory'
import './connection-form/connections.css'

interface ConnectionManagerProps {
  onAddConnection: (saveAndConnect?: boolean) => void
  onPasteUri: () => void
  onEditConnection: (connection: SavedConnection) => void
  onClose: () => void
}

type ShareOverlay = { mode: 'export'; connection: SavedConnection } | { mode: 'import' | 'bulk-export' }
type DragItem = { type: 'folder' | 'connection'; id: string }
type FolderDraft = { parentId: string; name: string; rename?: Folder }

function count(value: number, noun: string) {
  return `${value} ${noun}${value === 1 ? '' : 's'}`
}

export default function ConnectionManager({ onAddConnection, onPasteUri, onEditConnection, onClose }: ConnectionManagerProps) {
  const { notify } = useNotification()
  const {
    connections, folders, activeConnections, connectingIds, connect, disconnect, deleteConnection, duplicateConnection,
    createFolder, deleteFolder, moveConnectionToFolder, moveFolderToFolder, loadConnections,
  } = useConnection()
  const { closeTabsForConnection } = useTab()
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState(new Set<string>())
  const [menu, setMenu] = useState<ConnectionMenuState | null>(null)
  const [confirmation, setConfirmation] = useState<Omit<ConfirmDialogProps, 'open' | 'onCancel'> | null>(null)
  const [share, setShare] = useState<ShareOverlay | null>(null)
  const [draft, setDraft] = useState<FolderDraft | null>(null)
  const [savingFolder, setSavingFolder] = useState(false)
  const [drag, setDrag] = useState<DragItem | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [disconnecting, setDisconnecting] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const folderButton = useRef<HTMLButtonElement>(null)
  const closeMenu = useCallback(() => setMenu(null), [])

  const folderMap = useMemo(() => new Map(folders.map(f => [f.id, f])), [folders])
  const root = useMemo(() => connectionDirectory(connections, folders, query), [connections, folders, query])
  const filtering = !!query.trim()
  const empty = !connections.length && !folders.length

  function cancelDraft() {
    setDraft(null)
    folderButton.current?.focus()
  }

  async function submitFolder() {
    if (!draft || !draft.name.trim() || savingFolder) return
    const { rename, parentId } = draft
    const name = draft.name.trim()
    setSavingFolder(true)
    try {
      if (rename) {
        if (name !== rename.name) {
          const go = window.go?.main?.App
          if (!go?.UpdateFolder) throw new Error('Folder updates unavailable')
          await go.UpdateFolder(rename.id, name, parentId)
          await loadConnections()
        }
      } else {
        await createFolder(name, parentId || undefined)
        if (parentId) setCollapsed(current => {
          const next = new Set(current)
          next.delete(parentId)
          return next
        })
      }
      setQuery('')
      cancelDraft()
    } catch {
      notify.error(rename ? 'Could not rename this folder.' : 'Could not create this folder.')
    } finally {
      setSavingFolder(false)
    }
  }

  async function disconnectSaved(id: string) {
    setDisconnecting(id)
    try {
      return await disconnect(id, closeTabsForConnection)
    } finally {
      setDisconnecting(null)
    }
  }

  function confirmDeleteConnection(connection: SavedConnection) {
    const active = activeConnections.includes(connection.id)
    setConfirmation({
      title: 'Delete connection?',
      message: `${active ? 'Disconnect and delete' : 'Delete'} the saved connection “${connection.name}”?\n\nThis cannot be undone. The databases on the server will be kept.`,
      confirmLabel: 'Delete connection',
      danger: true,
      onConfirm: async () => {
        setConfirmation(null)
        if (active && !(await disconnectSaved(connection.id))) return
        await deleteConnection(connection.id)
      },
    })
  }

  function confirmDeleteFolder(folder: Folder) {
    const contents = connections.filter(c => c.folderId === folder.id).length
    const children = folders.filter(f => f.parentId === folder.id).length
    const moved = [contents && count(contents, 'connection'), children && count(children, 'subfolder')].filter(Boolean).join(' and ')
    setConfirmation({
      title: 'Delete folder?',
      message: `Delete “${folderPath(folderMap, folder.id)}”? ${moved ? moved + ' will move to the root. ' : ''}This cannot be undone.`,
      confirmLabel: 'Delete folder',
      danger: true,
      onConfirm: async () => {
        setConfirmation(null)
        try {
          await deleteFolder(folder.id)
        } catch {
          notify.error('Could not delete this folder.')
        }
      },
    })
  }

  async function move(item: DragItem, target: string) {
    const isFolder = item.type === 'folder'
    if (isFolder && !canMoveFolder(folderMap, item.id, target)) return
    const current = isFolder ? folderMap.get(item.id)?.parentId : connections.find(c => c.id === item.id)?.folderId
    if ((current || '') === target) return
    try {
      await (isFolder ? moveFolderToFolder : moveConnectionToFolder)(item.id, target)
      notify.success(`Moved ${item.type} to ${folderMap.get(target)?.name || 'root'}`)
    } catch {
      notify.error(`Could not move this ${item.type}.`)
    }
  }

  function dragHandlers(item: DragItem) {
    return {
      draggable: true,
      onDragStart(event: DragEvent) {
        event.stopPropagation()
        event.dataTransfer.setData(`application/x-mongopal-${item.type}`, item.id)
        event.dataTransfer.effectAllowed = 'move'
        setDrag(item)
      },
      onDragEnd() {
        setDrag(null)
        setDropTarget(null)
      },
    }
  }

  function dropHandlers(target: string) {
    return {
      'data-drop-target': dropTarget === target || undefined,
      onDragOver(event: DragEvent) {
        event.preventDefault()
        event.stopPropagation()
        if (!drag || (drag.type === 'folder' && !canMoveFolder(folderMap, drag.id, target))) {
          setDropTarget(null)
          event.dataTransfer.dropEffect = 'none'
          return
        }
        event.dataTransfer.dropEffect = 'move'
        setDropTarget(target)
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null)
      },
      onDrop(event: DragEvent) {
        event.preventDefault()
        event.stopPropagation()
        if (drag) void move(drag, target)
        setDrag(null)
        setDropTarget(null)
      },
    }
  }

  function openMenu(event: MouseEvent, items: ConnectionMenuItem[]) {
    event.preventDefault()
    const trigger = event.currentTarget.matches('button')
      ? event.currentTarget as HTMLButtonElement
      : event.currentTarget.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')
    if (!trigger) return
    if (menu?.trigger === trigger && event.type === 'click') return closeMenu()
    const bounds = trigger.getBoundingClientRect()
    const cursor = event.type === 'contextmenu' && (event.clientX || event.clientY)
    setMenu({ items, trigger, x: cursor ? event.clientX : bounds.right - 176, y: cursor ? event.clientY : bounds.bottom + 3 })
  }

  function actions(label: string, items: ConnectionMenuItem[]) {
    return (
      <button className="icon-btn" title="More actions" aria-label={label} aria-haspopup="menu"
        aria-expanded={menu?.trigger.getAttribute('aria-label') === label} onClick={event => openMenu(event, items)}>
        <Ellipsis size={17} />
      </button>
    )
  }

  function renderEntry({ connection, endpoint }: ConnectionGroup['entries'][number], depth: number) {
    const { id, name, color, readOnly } = connection
    const connected = activeConnections.includes(id)
    const connecting = connectingIds.has(id)
    const pending = connecting || disconnecting === id
    const status = connecting ? 'Connecting' : disconnecting === id ? 'Disconnecting' : connected ? 'Connected' : 'Disconnected'
    const edit = () => onEditConnection(connection)
    const items: ConnectionMenuItem[] = [
      { label: 'Edit', icon: Pencil, onClick: edit },
      { label: 'Duplicate', icon: Copy, onClick: () => duplicateConnection(id) },
      { label: 'Export', icon: Upload, onClick: () => setShare({ mode: 'export', connection }) },
    ]
    if (connection.folderId) items.push({ label: 'Move to Root', icon: ArrowUpToLine, onClick: () => move({ type: 'connection', id }, '') })
    if (!pending) items.push({ label: 'Delete', icon: Trash2, onClick: () => confirmDeleteConnection(connection), danger: true })

    return (
      <div className="connection-row" key={id} role="group" aria-label={name}
        style={{ paddingLeft: 14 + Math.min(depth, 6) * 14 }}
        {...dragHandlers({ type: 'connection', id })} onContextMenu={event => openMenu(event, items)}
        onDoubleClick={event => { if (!(event.target as Element).closest('button')) edit() }}>
        <span className="connection-swatch" style={{ backgroundColor: color || undefined }} />
        <Server size={16} className="text-text-muted" />
        <div className="connection-identity">
          <strong title={name}>{name}</strong>
          <div>
            <span className="font-mono truncate" title={endpoint?.host}>{endpoint?.host || 'Host unavailable'}</span>
            {endpoint && <span className="connection-type">{endpoint.type}</span>}
          </div>
        </div>
        {readOnly && <span className="connection-access"><LockKeyhole size={13} />Read-only</span>}
        <span className={`connection-status${connected ? ' online' : ''}`} aria-live="polite">
          {pending ? <LoaderCircle size={13} className="animate-spin" /> : <i />} {status}
        </span>
        <button className="btn btn-secondary connection-toggle" disabled={pending || (!!disconnecting && connected)}
          onClick={() => connected ? disconnectSaved(id) : connect(id)}>
          {connected ? 'Disconnect' : 'Connect'}
        </button>
        <button className="icon-btn" title="Edit" aria-label={`Edit ${name}`} onClick={edit}><Pencil size={15} /></button>
        {actions(`More actions for ${name}`, items)}
      </div>
    )
  }

  function renderFolder(group: ConnectionGroup, depth: number): ReactNode {
    const { folder, children, entries } = group
    if (!folder) return null
    const { id, parentId, name } = folder
    const expanded = !collapsed.has(id)
    const items: ConnectionMenuItem[] = [
      { label: 'Rename', icon: Pencil, onClick: () => setDraft({ name, parentId: parentId || '', rename: folder }) },
      { label: 'New Subfolder', icon: FolderPlus, onClick: () => setDraft({ name: '', parentId: id }) },
    ]
    if (parentId) items.push({ label: 'Move to Root', icon: ArrowUpToLine, onClick: () => move({ type: 'folder', id }, '') })
    items.push({ label: 'Delete Folder', icon: Trash2, danger: true, onClick: () => confirmDeleteFolder(folder) })

    return (
      <section key={id} className={depth === 0 ? 'connection-group' : 'connection-subgroup'} {...dropHandlers(id)}>
        <div className="connection-folder" style={{ paddingLeft: 12 + Math.min(depth, 6) * 14 }}
          {...dragHandlers({ type: 'folder', id })} onContextMenu={event => openMenu(event, items)}>
          <button aria-expanded={expanded} onClick={() => setCollapsed(current => {
            const next = new Set(current)
            if (expanded) next.add(id)
            else next.delete(id)
            return next
          })}>
            <ChevronRight size={14} className={expanded ? 'rotate-90' : ''} />
            <FolderIcon size={15} />
            <strong className="truncate" title={name}>{name}</strong>
            <span>{count(group.count, filtering ? 'result' : 'connection')}</span>
          </button>
          {actions(`More actions for folder ${name}`, items)}
        </div>
        {expanded && <>
          {children.map(child => renderFolder(child, depth + 1))}
          {entries.map(entry => renderEntry(entry, depth + 1))}
          {!children.length && !entries.length && <div className="connection-folder-empty">Empty folder</div>}
        </>}
      </section>
    )
  }

  return (
    <div className="dialog-backdrop connection-backdrop fixed inset-0 z-50 flex items-center justify-center">
      <div className="dialog-panel connection-panel connection-manager" role="dialog" aria-modal="true" aria-labelledby="connections-title"
        style={{ display: share ? 'none' : undefined }}
        onKeyDown={event => {
          if (event.key !== 'Escape' || confirmation || share || menu) return
          event.preventDefault()
          event.stopPropagation()
          if (draft) cancelDraft()
          else if (query) setQuery('')
          else onClose()
        }}>
        <header className="dialog-header">
          <span className="dialog-mark"><Server size={16} /></span>
          <h2 className="dialog-title flex-1" id="connections-title">Manage Connections</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close connections"><X size={17} /></button>
        </header>
        <div className="connection-tools">
          <div className="connection-search">
            <Search size={15} />
            <input ref={searchRef} className="input" placeholder="Find connections" aria-label="Find connections"
              data-dialog-initial value={query} onChange={event => { setQuery(event.target.value); setCollapsed(new Set()) }} />
            {query && <button className="icon-btn" aria-label="Clear search"
              onClick={() => { setQuery(''); searchRef.current?.focus() }}><X size={14} /></button>}
          </div>
          <button className="btn btn-secondary" onClick={() => setShare({ mode: 'import' })}><Download size={15} /> Import</button>
          <button className="btn btn-secondary" ref={folderButton} onClick={() => setDraft({ name: '', parentId: '' })}>
            <FolderPlus size={15} /> New Folder
          </button>
          <button className="btn btn-primary" onClick={() => onAddConnection()}><Plus size={16} /> Add Connection</button>
        </div>
        {draft && (
          <form className="connection-folder-form" onSubmit={event => { event.preventDefault(); void submitFolder() }}>
            <label htmlFor="connection-folder-name" className="truncate">
              {draft.rename ? 'Rename folder' : draft.parentId ? `New subfolder in ${folderPath(folderMap, draft.parentId)}` : 'New folder'}
            </label>
            <input id="connection-folder-name" className="input" value={draft.name} autoFocus disabled={savingFolder}
              placeholder={draft.parentId && !draft.rename ? 'Subfolder name' : 'Folder name'}
              onChange={event => setDraft({ ...draft, name: event.target.value })} />
            <button type="button" className="btn btn-ghost" onClick={cancelDraft} disabled={savingFolder}>Cancel</button>
            <button className="btn btn-primary" disabled={savingFolder || !draft.name.trim()}>
              <Check size={15} /> {draft.rename ? 'Rename' : 'Create'}
            </button>
          </form>
        )}
        <div className="connection-list" {...dropHandlers('')}>
          {root.children.map(group => renderFolder(group, 0))}
          {!!root.entries.length && <section className="connection-group">{root.entries.map(entry => renderEntry(entry, 0))}</section>}
          {!root.entries.length && !root.children.length && (
            <div className="connection-empty">
              {empty ? <>
                <Server size={24} className="text-primary" />
                <h3>No connections yet</h3>
                <p>Add a connection or paste a MongoDB URI to get started.</p>
                <div className="flex gap-2">
                  <button className="btn btn-secondary" onClick={onPasteUri}>Paste URI</button>
                  <button className="btn btn-primary" onClick={() => onAddConnection(true)}>Add and connect</button>
                </div>
              </> : <>
                <Search size={22} />
                <h3>No matching connections or folders</h3>
                <button className="btn btn-secondary" onClick={() => { setQuery(''); searchRef.current?.focus() }}>Clear search</button>
              </>}
            </div>
          )}
        </div>
        <footer className="dialog-footer">
          {drag ? <span className="connection-root-drop" {...dropHandlers('')}>Drop here to move to root</span> :
            <span className="connection-totals" role="status">
              {filtering ? `${root.count} of ${count(connections.length, 'connection')}` :
                `${count(connections.length, 'connection')} · ${count(folders.length, 'folder')}`}
            </span>}
          <button className="btn btn-secondary" onClick={() => setShare({ mode: 'bulk-export' })}
            disabled={!connections.length} title="Export connections">
            <Upload size={15} /> Export
          </button>
        </footer>
        {menu && <ConnectionMenu {...menu} onClose={closeMenu} />}
      </div>
      {confirmation && <ConfirmDialog open {...confirmation} onCancel={() => setConfirmation(null)} />}
      {share?.mode === 'export' && (
        <ConnectionShareOverlay mode="export" connectionId={share.connection.id} connectionName={share.connection.name}
          connectionURI={share.connection.uri} folder={folderPath(folderMap, share.connection.folderId)}
          readOnly={share.connection.readOnly} onClose={() => setShare(null)} />
      )}
      {share?.mode === 'bulk-export' && (
        <ConnectionShareOverlay mode="bulk-export" connections={connections} folders={folders} onClose={() => setShare(null)} />
      )}
      {share?.mode === 'import' && (
        <ConnectionShareOverlay mode="import" onClose={() => setShare(null)} onImported={async multiple => {
          await loadConnections()
          if (!multiple) {
            setShare(null)
            notify.success('Connection imported successfully')
          }
        }} />
      )}
    </div>
  )
}
