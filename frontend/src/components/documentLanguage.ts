import type { editor, languages } from 'monaco-editor'
import type { BeforeMount } from '@monaco-editor/react'
import { shellToJson } from '../utils/queryParser'
import { stringifyExtendedJsonShell } from '../utils/ejsonShell'

export const documentLanguage = 'mongopal-document'

// A document can contain both Extended JSON and mongosh constructors. A JS
// program parser flags ordinary field names as syntax errors. Reuse the theme's
// JSON tokens here and validate with the same parser as the save path.
export const registerDocumentLanguage: BeforeMount = monaco => {
  if (monaco.languages.getLanguages().some((language: languages.ILanguageExtensionPoint) => language.id === documentLanguage)) return
  monaco.languages.register({ id: documentLanguage })
  monaco.languages.setMonarchTokensProvider(documentLanguage, {
    tokenPostfix: '.json',
    defaultToken: '',
    tokenizer: {
      root: [
        [/\s+/, 'white'],
        [/[{}()[\]]/, '@brackets'],
        [/"(?:[^"\\]|\\.)*"(?=\s*:)/, 'string.key'],
        [/'(?:[^'\\]|\\.)*'(?=\s*:)/, 'string.key'],
        [/[a-zA-Z_$][\w$]*(?=\s*:)/, 'string.key'],
        [/"(?:[^"\\]|\\.)*"/, 'string.value'],
        [/'(?:[^'\\]|\\.)*'/, 'string.value'],
        [/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, 'number'],
        [/\b(?:true|false|null|new)\b/, 'keyword'],
        [/[a-zA-Z_$][\w$]*(?=\s*\()/, 'keyword'],
        [/[:,]/, 'delimiter'],
      ],
    },
  })
  monaco.languages.setLanguageConfiguration(documentLanguage, {
    brackets: [['{', '}'], ['[', ']'], ['(', ')']],
    autoClosingPairs: [
      { open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' },
      { open: '"', close: '"', notIn: ['string'] }, { open: "'", close: "'", notIn: ['string'] },
    ],
    indentationRules: {
      increaseIndentPattern: /[{[(]\s*$/,
      decreaseIndentPattern: /^\s*[}\])]/,
    },
  })
  monaco.languages.registerDocumentFormattingEditProvider(documentLanguage, {
    provideDocumentFormattingEdits(model: editor.ITextModel, options: languages.FormattingOptions) {
      try {
        const parsed: unknown = JSON.parse(shellToJson(model.getValue()))
        return [{ range: model.getFullModelRange(), text: stringifyExtendedJsonShell(parsed, options.tabSize) }]
      } catch {
        return []
      }
    },
  })
}
