import { useRef, useState } from 'react'
import { Keyboard, Search, X } from 'lucide-react'
import PreferencesDialog from './PreferencesDialog'

interface Shortcut {
  label: string
  keys: string
  alternative?: string
  keywords?: string
}

interface ShortcutGroup {
  category: string
  items: Shortcut[]
}

function shortcuts(mac: boolean): ShortcutGroup[] {
  const mod = mac ? 'Cmd+' : 'Ctrl+'
  const alt = mac ? 'Option+' : 'Alt+'
  return [
    {
      category: 'General',
      items: [
        { label: 'Search explorer', keys: mod + 'K' },
        { label: 'New document (insert)', keys: mod + 'N' },
        { label: 'Open settings', keys: mod + ',' },
        { label: 'Show keyboard shortcuts', keys: mod + '/', alternative: mod + '?' },
        { label: 'Close dialog or cancel', keys: 'Escape' },
      ],
    },
    {
      category: 'Query Editor',
      items: [
        { label: 'Execute query', keys: mod + 'Enter', keywords: 'run query' },
        { label: 'Find in editor', keys: mod + 'F' },
        { label: 'Find and replace', keys: mac ? 'Cmd+Option+F' : 'Ctrl+H' },
        { label: 'Generate query in Ask AI', keys: mod + 'Enter' },
      ],
    },
    {
      category: 'Document Editor',
      items: [
        { label: 'Save document', keys: mod + 'S' },
        { label: 'Insert document (insert mode)', keys: mod + 'Enter' },
        { label: 'Find in document', keys: mod + 'F' },
      ],
    },
    {
      category: 'Tabs',
      items: [
        { label: 'Close current tab', keys: mod + 'W' },
        { label: 'Close all tabs', keys: mod + 'Shift+W' },
        { label: 'Jump to tab by number', keys: mod + '1–9' },
        { label: 'Next tab', keys: mod + 'Shift+]', alternative: mod + alt + '→' },
        { label: 'Previous tab', keys: mod + 'Shift+[', alternative: mod + alt + '←' },
        { label: 'Open tab menu', keys: 'Shift+F10' },
      ],
    },
    {
      category: 'Navigation',
      items: [
        { label: 'Move in explorer', keys: '↑', alternative: '↓' },
        { label: 'Collapse or expand in explorer', keys: '←', alternative: '→' },
        { label: 'First or last explorer item', keys: 'Home', alternative: 'End' },
        { label: 'Activate explorer item', keys: 'Enter', alternative: 'Space' },
        { label: 'Open explorer context menu', keys: 'Shift+F10', alternative: 'Right-click', keywords: 'tree' },
        { label: 'Open collection in new tab', keys: 'Double-click' },
      ],
    },
    {
      category: 'Results table',
      items: [
        { label: 'Move between rows', keys: '↑', alternative: '↓' },
        { label: 'First or last row on page', keys: 'Home', alternative: 'End' },
        { label: 'View document', keys: 'Enter' },
        { label: 'Select or deselect row', keys: 'Space' },
        { label: 'Clear selection', keys: 'Escape' },
        { label: 'Export selected documents', keys: mod + 'E' },
        { label: 'Review deletion of selected documents', keys: 'Delete', alternative: 'Backspace' },
      ],
    },
    {
      category: 'Connection form',
      items: [
        { label: 'Test connection', keys: mod + 'T' },
        { label: 'Save connection', keys: mod + 'S' },
        { label: 'Previous or next section', keys: mod + '[', alternative: mod + ']' },
      ],
    },
  ]
}

function normalize(value: string) {
  return value.toLowerCase().replace(/⌘|command/g, 'cmd ').replace(/⌥/g, 'option ').replace(/⇧/g, 'shift ')
    .replace(/[+\s]+/g, ' ').trim()
}

function KeyCaps({ keys }: { keys: string }) {
  return (
    <span className="inline-flex gap-1">
      {keys.split('+').map(key => (
        <kbd key={key} aria-label={key}>{key === 'Cmd' ? '⌘' : key}</kbd>
      ))}
    </span>
  )
}

export interface KeyboardShortcutsProps {
  onClose: () => void
}

export default function KeyboardShortcuts({ onClose }: KeyboardShortcutsProps) {
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const mac = navigator.platform.toUpperCase().includes('MAC')
  const term = normalize(query)
  const groups = shortcuts(mac).map(({ category, items }) => ({
    category,
    items: items.filter(item =>
      [item.label, category, item.keys, item.alternative, item.keywords].some(value => value && normalize(value).includes(term))),
  })).filter(group => group.items.length)
  const count = groups.reduce((total, group) => total + group.items.length, 0)

  return (
    <PreferencesDialog title="Keyboard Shortcuts" icon={Keyboard} className="shortcuts-dialog" onClose={onClose}
      footer={(
        <>
          <span className="settings-help mr-auto flex items-center gap-2">
            <KeyCaps keys={mac ? 'Cmd+/' : 'Ctrl+/'} /> Show shortcuts
          </span>
          <button className="btn btn-primary" onClick={onClose}>Done</button>
        </>
      )}>
      <div className="shortcuts-search">
        <Search size={15} />
        <input className="input" ref={input} data-dialog-initial type="text" aria-label="Find a shortcut"
          placeholder="Find a shortcut" value={query} onChange={event => setQuery(event.target.value)}
          autoComplete="off" spellCheck={false} />
        {query && (
          <button className="icon-btn" aria-label="Clear search" title="Clear search" onClick={() => {
            setQuery('')
            input.current?.focus()
          }}><X size={14} /></button>
        )}
        <span role="status" className="sr-only">{count} {count === 1 ? 'shortcut' : 'shortcuts'}</span>
      </div>
      <div key={term} className="shortcuts-list" tabIndex={0} role="region" aria-label="Shortcut reference">
        {!count && <p className="text-center py-8 text-text-muted">No matching shortcuts</p>}
        {groups.map(group => (
          <section key={group.category}>
            <h3 className="eyebrow mb-2">{group.category}</h3>
            <dl className="settings-group">
              {group.items.map(item => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>
                    <KeyCaps keys={item.keys} />
                    {item.alternative && <><span className="settings-help">or</span><KeyCaps keys={item.alternative} /></>}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </PreferencesDialog>
  )
}
