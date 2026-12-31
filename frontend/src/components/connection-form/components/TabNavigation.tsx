import { ArrowDownUp, LockKeyhole, Palette, Server, Settings2, ShieldCheck } from 'lucide-react'
import type { TabId, TabInfo } from '../ConnectionFormTypes'

const icons = {
  connection: Server,
  authentication: LockKeyhole,
  network: ArrowDownUp,
  options: Settings2,
  safety: ShieldCheck,
  appearance: Palette,
}

interface TabNavigationProps {
  tabs: TabInfo[]
  activeTab: TabId
  onTabChange: (tabId: TabId) => void
}

export function TabNavigation({ tabs, activeTab, onTabChange }: TabNavigationProps) {
  return (
    <nav className="connection-tabs" role="tablist" aria-label="Connection settings"
      onKeyDown={event => {
        const index = tabs.findIndex(tab => tab.id === activeTab)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
          : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
          : event.key === 'ArrowRight' ? (index + 1) % tabs.length : null
        if (next === null) return
        event.preventDefault()
        onTabChange(tabs[next].id)
        event.currentTarget.querySelectorAll('button')[next].focus()
      }}>
      {tabs.map(({ id, label, errorCount, warningCount }) => {
        const active = id === activeTab
        const Icon = icons[id]
        return (
          <button key={id} role="tab" id={`connection-tab-${id}`} aria-selected={active}
            aria-controls="connection-settings" tabIndex={active ? 0 : -1}
            className={active ? 'border-primary' : ''} onClick={() => onTabChange(id)}>
            <Icon size={15} /> <span>{label}</span>
            {(errorCount + warningCount > 0) && (
              <span className={errorCount ? 'text-error' : 'text-warning'}
                title={`${errorCount} errors, ${warningCount} warnings`}>
                {errorCount + warningCount}
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
}
