#!/usr/bin/env node
import { dirname, join } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

// Use the TypeScript parser so types such as Record<string, number> count as
// one parameter. Wails writes these wrappers when running make generate.
export function bindingSignatures() {
  const path = join(dirname(fileURLToPath(import.meta.url)), 'bindings/github.com/peternagy/mongopal/app.ts')
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest)
  const signatures = new Map()
  for (const node of source.statements) {
    if (ts.isFunctionDeclaration(node) && node.name &&
        node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
      signatures.set(node.name.text, node.parameters.length)
    }
  }
  return signatures
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const signatures = bindingSignatures()
  console.log('Found', signatures.size, 'functions')
  for (const [name, count] of signatures) console.log(name, count)
}
