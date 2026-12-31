import { describe, expect, it, vi } from 'vitest'
import { dirname, join } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { Call, Events } from '@wailsio/runtime'
import { bindingSignatures } from '../test-wails-sigs'
import { EventsOn } from '../src/events'

// Exercise the generated service, replacing only the native IPC transport.
vi.mock('@wailsio/runtime', () => ({
  Call: { ByName: vi.fn() },
  Events: { On: vi.fn() },
}))

describe('Wails 3 desktop integration', () => {
  const signatures = bindingSignatures()

  it('installs the generated service before components read window.go', async () => {
    // The shared integration setup installs mocks in beforeEach.
    await import('../src/desktop')
    const app = window.go.main.App
    expect(Object.keys(app).sort()).toEqual([...signatures.keys()].sort())
    Call.ByName.mockResolvedValueOnce({ success: true })
    const uri = 'mongodb://localhost:27017'
    await expect(app.TestConnection(uri, 'conn1')).resolves.toEqual({ success: true })
    expect(Call.ByName).toHaveBeenCalledWith('main.App.TestConnection', uri, 'conn1')
    expect(signatures.get('FindDocuments')).toBe(5)
    expect(signatures.get('SaveExtendedConnection')).toBe(1)
    expect(signatures.get('CreateIndex')).toBe(5)
  })

  it('forwards one event payload and returns the listener-specific cleanup', () => {
    const unsubscribe = vi.fn()
    Events.On.mockReturnValueOnce(unsubscribe)
    const handler = vi.fn()
    const stop = EventsOn('theme:list-changed', handler)
    const [name, receive] = Events.On.mock.lastCall
    expect(name).toBe('theme:list-changed')
    const data = [{ id: 'light' }, { id: 'dark' }]
    receive({ name, data })
    expect(handler).toHaveBeenCalledWith(data)
    stop()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })

  it('matches argument counts in TypeScript and JSX to the generated Go service', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../src')
    const files = ts.sys.readDirectory(root, ['.js', '.jsx', '.ts', '.tsx'], ['**/*.test.*', '**/*.d.ts', '**/test/**'])
    const violations = []
    const checked = new Set()
    for (const file of files) {
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
      function visit(node) {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
          const name = node.expression.name.text
          const expected = signatures.get(name)
          if (expected !== undefined) {
            checked.add(name)
            if (node.arguments.length !== expected) {
              const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
              violations.push({ file, line: line + 1, name, expected, actual: node.arguments.length })
            }
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
    expect(checked.size).toBeGreaterThan(40)
    expect(violations).toEqual([])
  })
})
