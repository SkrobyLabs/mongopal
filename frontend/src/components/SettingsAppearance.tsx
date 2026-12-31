import { useId, useState } from 'react'
import { FolderOpen, RefreshCw } from 'lucide-react'
import { resolveColors } from '../theme'
import { MONO_FONTS, UI_FONTS, useTheme } from './contexts/ThemeContext'
import type { Theme } from '../types/wails'

function ThemeThumbnail({ theme }: { theme: Theme }) {
  const colors = resolveColors(theme.colors)
  return (
    <span className="settings-thumbnail" aria-hidden="true"
      style={{ borderColor: colors.border, backgroundColor: colors.surface }}>
      <span style={{ backgroundColor: colors.surfaceActive }} />
      <span>
        <i style={{ backgroundColor: colors.primary, width: '55%' }} />
        <i style={{ backgroundColor: colors.textMuted, width: '85%' }} />
        <i style={{ backgroundColor: colors.borderHover, width: '68%' }} />
      </span>
    </span>
  )
}

export default function SettingsAppearance({ lineNumbers }: { lineNumbers: boolean }) {
  const { themes, currentTheme, setTheme, reloadThemes, openThemesDir, uiFontId, monoFontId, setUIFont, setMonoFont } = useTheme()
  const [error, setError] = useState('')
  const [reloading, setReloading] = useState(false)
  const uiId = useId()
  const monoId = useId()

  async function reload() {
    setError('')
    setReloading(true)
    try {
      await reloadThemes()
    } catch {
      setError('Could not reload themes. Check the themes folder and try again.')
    } finally {
      setReloading(false)
    }
  }

  return (
    <div className="settings-appearance">
      <fieldset className="min-w-0">
        <legend className="font-medium mb-1.5">Color theme</legend>
        <div className="settings-themes">
          {themes.map(theme => (
            <button
              key={theme.id}
              className="settings-theme"
              aria-pressed={currentTheme?.id === theme.id}
              title={theme.author ? theme.name + ' · ' + theme.author : theme.name}
              onClick={() => {
                setError('')
                void setTheme(theme.id).catch(() => setError('Could not apply this theme. Reload themes and try again.'))
              }}
            >
              <ThemeThumbnail theme={theme} />
              <span className="settings-theme-name">
                <span className="truncate" dir="auto">{theme.name}</span>
              </span>
              {!theme.builtin && theme.author && (
                <span className="settings-help block truncate pl-6" dir="auto">{theme.author}</span>
              )}
            </button>
          ))}
          {!themes.length && <p className="settings-help">No themes loaded. Try reloading themes.</p>}
        </div>
      </fieldset>

      <div className="settings-fonts">
        <div className="settings-field">
          <label htmlFor={uiId}>UI Font</label>
          <select id={uiId} className="input min-w-0" value={uiFontId} onChange={event => setUIFont(event.target.value)}>
            {UI_FONTS.map(font => <option key={font.id} value={font.id}>{font.label}</option>)}
          </select>
        </div>
        <div className="settings-field">
          <label htmlFor={monoId}>Monospace Font</label>
          <select id={monoId} className="input min-w-0" value={monoFontId} onChange={event => setMonoFont(event.target.value)}>
            {MONO_FONTS.map(font => <option key={font.id} value={font.id}>{font.label}</option>)}
          </select>
        </div>
      </div>

      <figure>
        <figcaption className="font-medium mb-1.5">Query and results preview</figcaption>
        <div className="settings-sample">
          <code>
            {lineNumbers && <i aria-hidden="true">1</i>}
            <span className="text-info">db</span>.orders.<span className="text-primary">find</span>({'{}'})
          </code>
          <table aria-label="Sample results">
            <thead><tr><th>ref</th><th>customer</th><th>total</th></tr></thead>
            <tbody><tr><td>NS-1048</td><td>Maya Chen</td><td className="text-info">124.50</td></tr></tbody>
          </table>
        </div>
      </figure>

      <div className="flex flex-wrap gap-2">
        <button className="btn btn-secondary" onClick={() => {
          setError('')
          void openThemesDir().catch(() => setError('Could not open the themes folder.'))
        }}>
          <FolderOpen size={15} /> Open Themes Folder
        </button>
        <button className="btn btn-ghost" disabled={reloading} onClick={reload}>
          <RefreshCw size={15} className={reloading ? 'animate-spin' : ''} /> Reload Themes
        </button>
      </div>
      {error && <p role="alert" className="text-error">{error}</p>}
    </div>
  )
}
