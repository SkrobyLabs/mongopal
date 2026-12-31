import { useEffect, useRef } from 'react'
import type { editor } from 'monaco-editor'
import { monaco } from '../monacoConfig'
import { registerDocumentLanguage } from './documentLanguage'
import { useDocumentEditorOptions } from './useDocumentEditorOptions'

export type MonacoEditorOptions = editor.IDiffEditorConstructionOptions

export interface MonacoDiffEditorProps {
  original?: string
  modified?: string
  language?: string
  options?: MonacoEditorOptions
  renderSideBySide?: boolean
}

export default function MonacoDiffEditor({
  original = '', modified = '', language = 'json', options, renderSideBySide = true,
}: MonacoDiffEditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const defaults = useDocumentEditorOptions()

  useEffect(() => {
    if (!host.current) return
    registerDocumentLanguage(monaco)
    const diff = monaco.editor.createDiffEditor(host.current, {
      theme: 'mongopal-dark',
      ...defaults,
      ...options,
      readOnly: true,
      originalEditable: false,
      tabFocusMode: true,
      renderSideBySide: true,
      useInlineViewWhenSpaceIsLimited: false,
      enableSplitViewResizing: false,
      renderMarginRevertIcon: false,
      renderGutterMenu: false,
      renderOverviewRuler: false,
      renderLineHighlight: 'none',
      renderIndicators: true,
      glyphMargin: true,
      lineNumbersMinChars: 2,
      lineDecorationsWidth: 22,
      folding: false,
      diffWordWrap: 'inherit',
      ignoreTrimWhitespace: false,
    })

    // Keep one native diff model in both layouts. Monaco aligns wrapped lines,
    // inserts gaps, synchronizes scrolling and calculates the diff in its worker.
    // In stacked mode the second pane sits below the first at the same width.
    const right = diff.getModifiedEditor()
    right.getContainerDomNode().classList.add('document-diff-target')
    const models = {
      original: monaco.editor.createModel(original, language),
      modified: monaco.editor.createModel(modified, language),
    }
    let reveal: number | undefined
    const ready = diff.onDidUpdateDiff(() => {
      const first = diff.getLineChanges()?.[0]
      if (!first) return
      ready.dispose()
      reveal = requestAnimationFrame(() => {
        const line = first.modifiedEndLineNumber ? first.modifiedStartLineNumber : first.originalStartLineNumber
        const editor = first.modifiedEndLineNumber ? right : diff.getOriginalEditor()
        editor.revealLineInCenterIfOutsideViewport(line)
      })
    })
    diff.setModel(models)
    // Monaco's initial layout clears the names supplied at construction.
    // Apply them to the mounted pair, including the native edit contexts.
    diff.getOriginalEditor().updateOptions({ ariaLabel: options?.originalAriaLabel || 'Original document' })
    right.updateOptions({ ariaLabel: options?.modifiedAriaLabel || 'Modified document' })
    return () => {
      if (reveal !== undefined) cancelAnimationFrame(reveal)
      ready.dispose()
      // Monaco requires the pair to be detached before either model is released.
      diff.setModel(null)
      diff.dispose()
      models.original.dispose()
      models.modified.dispose()
    }
  }, [defaults, options, language, modified, original])

  return <div ref={host} style={{ width: renderSideBySide ? '100%' : '200%', height: '100%' }} />
}
