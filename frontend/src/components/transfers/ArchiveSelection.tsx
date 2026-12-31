import { useState } from 'react'
import type { ArchivePreviewDatabase } from '../../types/wails'
import { CollectionRow, DatabaseRow, SelectActions } from './TransferSelection'
import { selectArchive } from './transferUtils'

type Selection = Map<string, Set<string>>

export function ArchiveSelection({
  databases, selection, onSelect, expandSmall, single,
}: {
  databases: ArchivePreviewDatabase[]
  selection: Selection
  onSelect: (value: Selection) => void
  expandSmall?: boolean
  single?: boolean
}) {
  const [expanded, setExpanded] = useState(() => new Set(
    expandSmall && databases.length <= 5 ? databases.map(db => db.name) : []
  ))
  const count = [...selection.values()].reduce((total, collections) => total + collections.size, 0)
  const selected = single ? count + ' selected'
    : count + ' collection' + (count === 1 ? '' : 's') + ' in ' +
      selection.size + ' database' + (selection.size === 1 ? '' : 's')

  const update = (name: string, collections: Set<string>) => {
    const next = new Map(selection)
    if (collections.size) next.set(name, collections)
    else next.delete(name)
    onSelect(next)
  }
  const toggleCollection = (name: string, collection: string) => {
    const collections = new Set(selection.get(name))
    if (collections.has(collection)) collections.delete(collection)
    else collections.add(collection)
    update(name, collections)
  }
  const toggleExpand = (name: string) => {
    const next = new Set(expanded)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    setExpanded(next)
  }

  return (
    <>
      <SelectActions
        count={selected}
        selectAll={() => onSelect(selectArchive(databases))}
        deselectAll={() => onSelect(new Map())}
      />
      <div className="transfer-list">
        {!databases.length && <p className="transfer-caption p-3">No databases found in archive</p>}
        {databases.map(db => {
          const names = selection.get(db.name)
          const total = db.collections.length
          const totalDocs = db.collections.reduce((sum, coll) => sum + coll.documents, 0)
          const status = !names?.size ? 'unchecked' : names.size === total ? 'checked' : 'indeterminate'
          const rows = total ? db.collections.map(coll => (
            <CollectionRow
              key={coll.name}
              name={coll.name}
              checked={!!names?.has(coll.name)}
              onChange={() => toggleCollection(db.name, coll.name)}
              metadata={coll.documents > 0 || expandSmall || single ? coll.documents.toLocaleString() + ' docs' : undefined}
            />
          )) : <p className="transfer-caption p-3">No collections in this database</p>
          if (single) return rows
          return (
            <DatabaseRow
              key={db.name}
              name={db.name}
              status={status}
              disabled={!total}
              expanded={expanded.has(db.name)}
              onToggle={() => update(db.name, status === 'checked' ? new Set() : new Set(db.collections.map(coll => coll.name)))}
              onExpand={() => toggleExpand(db.name)}
              metadata={<>
                <span>{total} {total === 1 ? 'collection' : 'collections'}</span>
                {totalDocs > 0 && <span>{totalDocs.toLocaleString()} docs</span>}
              </>}
            >
              {rows}
            </DatabaseRow>
          )
        })}
      </div>
    </>
  )
}
