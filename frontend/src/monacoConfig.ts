// Keep the editor and all language workers local for offline use.
import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'
import { isLight } from './theme'
import type { ThemeColors } from './types/wails.d'

loader.config({ monaco })

/** Configure both editor modes from the active workbench theme. */
export function regenerateMonacoThemes(colors: ThemeColors): void {
  const light = isLight(colors.background)
  const tokenRules = [
    { token: 'string.key.json', foreground: colors.textSecondary.slice(1) },
    { token: 'string.value.json', foreground: colors.primary.slice(1) },
    { token: 'number', foreground: colors.info.slice(1) },
    { token: 'keyword', foreground: light ? '7145A1' : 'C7ABF8' },
  ]
  const theme: monaco.editor.IStandaloneThemeData = {
    base: light ? 'vs' : 'vs-dark',
    inherit: true,
    rules: tokenRules,
    colors: {
      'editor.background': colors.surface,
      'editor.foreground': colors.text,
      'editorLineNumber.foreground': colors.textMuted,
      'editorLineNumber.activeForeground': colors.text,
      'editor.lineHighlightBackground': colors.surfaceHover + '90',
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': colors.primary + '40',
      'editor.selectionHighlightBackground': colors.primary + '20',
      'editorCursor.foreground': colors.primary,
      'editorGutter.background': colors.surface,
      'scrollbar.shadow': '#00000000',
      'scrollbarSlider.background': colors.scrollbarThumb + 'A0',
      'scrollbarSlider.hoverBackground': colors.scrollbarThumbHover + 'B0',
      'scrollbarSlider.activeBackground': colors.textMuted + 'A0',
      'editorWidget.background': colors.surface,
      'editorWidget.border': colors.border,
      'input.background': colors.background,
      'input.border': colors.border,
      'input.foreground': colors.text,
      'focusBorder': colors.primary,
      // Monaco shares one active theme among all mounted editors.
      'diffEditor.insertedTextBackground': colors.success + (light ? '0D' : '28'),
      'diffEditor.removedTextBackground': colors.error + (light ? '0D' : '28'),
      'diffEditor.insertedLineBackground': colors.success + '18',
      'diffEditor.removedLineBackground': colors.error + '18',
      'diffEditorGutter.insertedLineBackground': colors.success + '18',
      'diffEditorGutter.removedLineBackground': colors.error + '18',
      'diffEditor.diagonalFill': colors.border + '80',
      'diffEditor.border': colors.border,
    },
  }
  monaco.editor.defineTheme('mongopal-dark', theme)
  monaco.editor.defineTheme('mongopal-diff-dark', theme)
}

export { monaco }
