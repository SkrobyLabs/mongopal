import type { Folder, SavedConnection } from '../contexts/ConnectionContext'

/**
 * The explorer receives a MongoDB URI, which may still contain a username,
 * database, or private options. Only display a validated seed list.
 */
export function connectionEndpoint(uri: string) {
  const match = /^mongodb(\+srv)?:\/\/([^/?#]+)(?:\/[^/?#@]*)?(?:\?([^#]*))?$/i.exec(uri)
  if (!match) return null
  const authority = match[2]
  const hosts = authority.slice(authority.lastIndexOf('@') + 1).split(',')
  const validHost = /^(?:[\p{L}\p{N}_.-]+|\[[a-f\d:.]+\])(?::\d{1,5})?$/iu
  if (!hosts.every(host => validHost.test(host))) return null

  const type = match[1] ? 'SRV'
    : new URLSearchParams(match[3]).has('replicaSet') ? 'Replica'
    : hosts.length > 1 ? 'Sharded' : 'Standalone'
  return { type, host: hosts.join(', ') }
}

export function folderPath(folders: Map<string, Folder>, folderId?: string): string {
  const path: string[] = []
  const visited = new Set<string>()
  while (folderId && !visited.has(folderId)) {
    visited.add(folderId)
    const folder = folders.get(folderId)
    if (!folder) break
    path.unshift(folder.name)
    folderId = folder.parentId
  }
  return path.join(' / ')
}

export function canMoveFolder(folders: Map<string, Folder>, sourceId: string, targetId: string) {
  const visited = new Set([sourceId])
  while (targetId) {
    if (visited.has(targetId)) return false
    visited.add(targetId)
    targetId = folders.get(targetId)?.parentId || ''
  }
  return true
}

interface DirectoryEntry {
  connection: SavedConnection
  endpoint: ReturnType<typeof connectionEndpoint>
}

export interface ConnectionGroup {
  folder?: Folder
  children: ConnectionGroup[]
  entries: DirectoryEntry[]
  count: number
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

/** Keep matched connections under their parents. A folder match includes its contents. */
export function connectionDirectory(connections: SavedConnection[], folders: Folder[], query: string): ConnectionGroup {
  const search = query.trim().toLocaleLowerCase()
  const root: ConnectionGroup = { children: [], entries: [], count: 0 }
  const groups = new Map<string, ConnectionGroup>()
  for (const folder of [...folders].sort(byName)) {
    groups.set(folder.id, { folder, children: [], entries: [], count: 0 })
  }
  for (const group of groups.values()) {
    const parent = groups.get(group.folder?.parentId || '') ?? root
    parent.children.push(group)
  }
  for (const connection of [...connections].sort(byName)) {
    const group = groups.get(connection.folderId || '') ?? root
    group.entries.push({ connection, endpoint: connectionEndpoint(connection.uri) })
  }
  function filter(group: ConnectionGroup, includeAll: boolean): boolean {
    const include = includeAll || !!group.folder?.name.toLocaleLowerCase().includes(search)
    group.children = group.children.filter(child => filter(child, include))
    if (!include) {
      group.entries = group.entries.filter(({ connection, endpoint }) =>
        [connection.name, endpoint?.host, endpoint?.type].some(value => value?.toLocaleLowerCase().includes(search)),
      )
    }
    group.count = group.children.reduce((sum, child) => sum + child.count, group.entries.length)
    return include || group.count > 0 || group.children.length > 0
  }
  filter(root, !search)
  return root
}
