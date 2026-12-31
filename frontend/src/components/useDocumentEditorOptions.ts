import { useEffect, useMemo, useState } from 'react'
import type { editor } from 'monaco-editor'
import { MONO_FONTS, useTheme } from './contexts/ThemeContext'
import { loadSettings } from './Settings'

export function useDocumentEditorOptions(): editor.IEditorOptions {
  const { monoFontId } = useTheme()
  const [settings, setSettings] = useState(loadSettings)
  useEffect(() => {
    const reload = () => setSettings(loadSettings())
    window.addEventListener('mongopal-settings-changed', reload)
    return () => window.removeEventListener('mongopal-settings-changed', reload)
  }, [])

  return useMemo<editor.IEditorOptions>(() => ({
    fontFamily: MONO_FONTS.find(font => font.id === monoFontId)?.value ?? MONO_FONTS[0].value,
    fontSize: 13,
    lineHeight: 20,
    stickyScroll: { enabled: false },
    lineNumbers: settings.showLineNumbers ? 'on' : 'off',
    lineNumbersMinChars: 3,
    lineDecorationsWidth: 13,
    wordWrap: settings.wordWrap ? 'on' : 'off',
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    overviewRulerBorder: false,
    padding: { top: 12, bottom: 12 },
    renderWhitespace: 'selection',
    links: false,
    automaticLayout: true,
  }), [monoFontId, settings.showLineNumbers, settings.wordWrap])
}
