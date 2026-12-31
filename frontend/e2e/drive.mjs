// These journeys click the same controls as desktop users. The isolated
// transport supplies only replies, file selections and asynchronous events.
import { expect } from '@playwright/test'

export const treeItem = (page, name) => page.locator('[data-node-id]').filter({ has: page.getByText(name, { exact: true }) }).first()
export const title = (page, name) => page.locator('[title^="' + name + '"]:visible').first()
const button = (page, name) => page.getByRole('button', { name, exact: true }).last()
const text = (page, name) => page.getByText(name, { exact: true }).last()

export async function openTree(page) {
  await treeItem(page, 'Northstar').dblclick()
  await treeItem(page, 'commerce').dblclick()
  await expect(treeItem(page, 'orders')).toBeVisible()
  await dismissNotifications(page)
}

async function dismissNotifications(page) {
  const dismiss = page.locator('button[title="Dismiss"]:visible')
  for (let i = 0; i < 5 && await dismiss.count(); i++) await dismiss.first().click()
}

export async function openOrders(page) {
  await openTree(page)
  await treeItem(page, 'orders').dblclick()
  await expect(page.getByText('Mia Chen', { exact: true }).first()).toBeVisible()
  await expect(page.locator('.monaco-editor:visible').first()).toBeVisible()
}

async function menu(page, node, name) {
  await treeItem(page, node).click({ button: 'right' })
  if (name) await text(page, name).click()
}

async function rowMenu(page, index = 1) {
  const action = page.getByRole('button', { name: 'Document actions for row ' + index, exact: true })
  await action.hover()
  await action.click()
}

export async function editText(page, content) {
  const editor = page.locator('.monaco-editor:visible .view-lines').last()
  await editor.click({ position: { x: 8, y: 9 } })
  await page.keyboard.press('ControlOrMeta+a')
  // Dispatch a single paste. Simulating keystrokes auto-closes braces and
  // applies Monaco's newline indentation to already formatted JSON.
  await page.evaluate(value => {
    const data = new DataTransfer()
    data.setData('text/plain', value)
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, content)
}

async function connections(page, id) {
  await title(page, 'Manage Connections').click()
  const heading = page.getByRole('heading', { name: 'Manage Connections' })
  await expect(heading).toBeVisible()
  if (id === 'connections') return
  if (id.startsWith('share-')) {
    if (id === 'share-import') await button(page, 'Import').click()
    else if (id === 'share-all') await page.getByRole('button', { name: 'Export', exact: true }).first().click()
    else {
      await page.getByRole('button', { name: 'More actions for Northstar' }).click()
      await page.getByRole('menuitem', { name: 'Export', exact: true }).click()
    }
    return
  }
  if (id === 'new-connection') {
    await button(page, 'Add Connection').click()
    await page.getByPlaceholder('My MongoDB Connection').fill('Local development')
    return
  }
  await title(page, 'Edit').click()
  if (id === 'connection-uri') return button(page, 'URI').click()
  if (!await page.getByTestId('advanced-toggle').isChecked()) await text(page, 'Advanced').click()
  await text(page, id.charAt(0).toUpperCase() + id.slice(1)).click()
}

async function query(page, id) {
  await openOrders(page)
  switch (id) {
    case 'table': return
    case 'sql':
      await text(page, 'SQL').click()
      await editText(page, 'SELECT * FROM orders LIMIT 50')
      await title(page, 'Run query').click()
      return
    case 'json': return page.getByRole('tab', { name: /^json$/i }).click()
    case 'explain': return page.getByRole('tab', { name: /^explain$/i }).click()
    case 'columns': return title(page, 'Manage columns').click()
    case 'bulk':
      for (const check of (await page.locator('[aria-label^="Select document "]').all()).slice(0, 2)) await check.click()
      return
    case 'row-menu': return rowMenu(page)
    case 'query-history': return title(page, 'Query history').click()
    case 'saved-list': return title(page, 'Saved Queries').click()
    case 'save-query':
      await title(page, 'Save current query').click()
      await page.locator('input:visible').last().fill('Paid orders')
      return
    case 'saved-manager':
      await title(page, 'Saved Queries').click()
      await text(page, 'Manage All').click()
      return
    case 'ai':
      await title(page, 'Generate query with AI').click()
      await page.locator('#ai-query-prompt').fill('Find paid orders over $100')
      await button(page, 'Generate query').click()
      await expect(page.getByText(/Finds paid orders/)).toBeVisible()
      return
    case 'query-error':
      await page.evaluate(() => { window.__mongoPalTest.failures.FindDocuments = 'Query exceeded the time limit' })
      await title(page, 'Run query').click()
      await expect(page.getByText(/exceeded the time limit/).first()).toBeVisible()
      return
    default: throw new Error('Unknown query view ' + id)
  }
}

async function documentView(page, id) {
  await openOrders(page)
  if (id === 'compare') {
    await rowMenu(page)
    await text(page, 'Compare with...').click()
    await rowMenu(page, 2)
    await text(page, 'Compare to source').click()
    return
  }
  if (id === 'insert') {
    await title(page, 'Insert new document').click()
    await title(page, 'Insert document').waitFor()
    await editText(page, JSON.stringify({ ref: 'NS-1049', customer: 'Ada Hayes', status: 'pending', total: 65 }, null, 2))
    return
  }
  await rowMenu(page)
  await text(page, id === 'document' ? 'View Document' : 'Edit Document').click()
  await title(page, 'Format JSON').waitFor()
  if (id === 'document') return
  const updated = await page.evaluate(() => ({ ...window.__mongoPalTest.documents[0], status: 'shipped' }))
  await editText(page, JSON.stringify(updated, null, 2))
  await expect(title(page, 'Unsaved changes')).toBeVisible()
  if (id === 'dirty-close') await page.locator('button[title="Close tab"]').last().click()
  if (id === 'review') {
    await title(page, 'Save (').click()
    await expect(page.locator('button[title$="history entries"]')).toBeEnabled()
    await dismissNotifications(page)
    await page.locator('button[title$="history entries"]').click()
    await text(page, 'Baseline').click()
  }
}

async function structure(page, id) {
  await openTree(page)
  if (id === 'server') return menu(page, 'Northstar', 'Server Info...')
  if (id === 'stats') return menu(page, 'orders', 'Show Stats...')
  if (id === 'indexes' || id === 'new-index') {
    await menu(page, 'orders', 'Manage Indexes...')
    await expect(text(page, 'status_1')).toBeVisible()
    if (id === 'new-index') {
      await text(page, 'Create Index').click()
      await page.getByPlaceholder('field.path').first().fill('customer')
    }
    return
  }
  await menu(page, 'orders', 'View Schema...')
  if (id === 'schema-json') await text(page, 'JSON').click()
  if (id === 'json-schema') await text(page, 'JSON Schema').click()
}

async function transfers(page, id) {
  if (['export', 'export-database', 'export-progress', 'transfers'].includes(id)) {
    await openTree(page)
    if (id === 'export-database') return menu(page, 'commerce', 'Export Collections...')
    await menu(page, 'Northstar', 'Export Databases...')
    await text(page, 'JSON (ZIP)').click()
    await text(page, 'Select All').click()
    if (id === 'export') return
    await text(page, 'Browse...').click()
    await button(page, 'Export').click()
    await page.evaluate(() => window.__mongoPalTest.emit('export:progress', {
      databaseIndex: 2, databaseTotal: 4, collectionIndex: 4, collectionTotal: 6, database: 'commerce', collection: 'orders',
      current: 64, total: 128, processedDocs: 64, totalDocs: 128,
    }))
    if (id === 'transfers') {
      await button(page, 'Hide').click()
      await title(page, 'Transfer manager').click()
    }
    return
  }
  await openOrders(page)
  if (id.startsWith('export-')) {
    await title(page, 'Export collection').click()
    await text(page, id === 'export-bson' ? 'Export with mongodump' : 'Export as ' + id.slice(7).toUpperCase()).click()
    // WebKit omits native select options from body.innerText.
    if (id === 'export-json') {
      const format = page.getByRole('dialog', { name: 'Export as JSON' }).getByRole('combobox')
      await expect(format).toHaveValue('ndjson')
      await expect(format.locator('option:checked')).toHaveText('NDJSON (one document per line)')
    }
    return
  }
  await title(page, 'Import into').click()
  if (id === 'import') return
  await page.evaluate(key => {
    const fixture = window.__mongoPalTest
    fixture.file = { 'import-zip': 'northstar.zip', 'import-bson': 'orders.archive', 'import-csv': 'orders.csv' }[key] || 'orders.json'
    if (key === 'import-progress') fixture.pending = 'ImportJSON'
  }, id)
  await text(page, 'Choose File...').click()
  if (id === 'import-bson') return button(page, 'Next').click()
  if (id === 'import-zip') return
  await page.locator('input[list="target-db-list"]').fill('commerce')
  await page.locator('input[list="target-coll-list"]').fill('orders')
  if (id === 'import-csv' || id === 'import-json') return
  await button(page, 'Preview Changes').click()
  await expect(button(page, 'Import')).toBeVisible()
  if (id === 'import-preview') return
  await button(page, 'Import').click()
  if (id === 'import-progress') {
    await page.evaluate(() => window.__mongoPalTest.emit('import:progress', { collection: 'orders', current: 64, total: 128 }))
  }
}

async function preferences(page, id) {
  await openTree(page)
  if (id === 'shortcuts') return title(page, 'Keyboard Shortcuts').click()
  if (id === 'performance') return title(page, 'Performance').click()
  if (id === 'notifications') {
    await page.evaluate(() => window.__mongoPalTest.emit('app:warning', { message: 'Staging is offline. Reconnect to refresh the database list.' }))
    await title(page, 'Dismiss').waitFor()
    await dismissNotifications(page)
    return title(page, 'Notification history').click()
  }
  await title(page, 'Settings (').click()
  const tabs = { appearance: 'Appearance', general: 'General', editor: 'Editor', safety: 'Safety', largedoc: 'Large documents', ai: 'AI assistant', developer: 'Developer' }
  await button(page.getByRole('navigation', { name: 'Settings sections' }), tabs[id.slice(9)]).click()
}

async function workspace(page, id) {
  switch (id) {
    case 'welcome': return
    case 'explorer': return openTree(page)
    case 'search':
      await openTree(page)
      await page.getByPlaceholder('Search explorer').fill('orders')
      return
    case 'collection-menu':
      await openTree(page)
      return menu(page, 'orders')
    case 'confirm':
      await openTree(page)
      return menu(page, 'orders', 'Drop Collection...')
    case 'tab-menu':
      await openOrders(page)
      await treeItem(page, 'products').dblclick()
      await page.locator('[title="Close tab"]').last().locator('..').click({ button: 'right' })
  }
}

const navigate = { Workspace: workspace, Connections: connections, Queries: query, Documents: documentView, Structure: structure, Transfers: transfers, Preferences: preferences }

// Check the actual destination, including result data where applicable.
// Clicking a tab or opening a dialog alone isn't sufficient evidence.
const landmarks = {
  welcome: 'Welcome to MongoPal',
  explorer: 'shipments',
  search: 'orders_archive',
  'collection-menu': 'Manage Indexes',
  'tab-menu': 'Close Others',
  confirm: 'cannot be undone',
  connections: 'New Folder',
  'new-connection': 'Default Database',
  'connection-uri': 'Copy URI',
  authentication: 'Authentication Mechanism',
  network: 'CA Certificate',
  options: 'Max Pool Size',
  safety: 'Destructive Operation Safety',
  appearance: 'Connection Color',
  'share-import': 'Import from URI',
  'share-export': 'Copy URI',
  'share-all': 'Select All (3 connections)',
  table: 'Mia Chen',
  sql: 'find({}).limit(50)',
  json: '"$oid"',
  explain: 'IXSCAN',
  columns: 'Column Visibility',
  bulk: '2 documents selected',
  'row-menu': 'Edit Document',
  'query-history': 'SELECT * FROM orders LIMIT 50',
  'saved-list': 'Manage All',
  'save-query': 'Description (optional)',
  'saved-manager': '3 saved queries',
  ai: 'Finds paid orders',
  'query-error': 'Query exceeded the time limit',
  document: 'view only',
  edit: '"shipped"',
  insert: 'Ada Hayes',
  compare: 'Document Comparison',
  review: 'Restore this version',
  'dirty-close': 'Save changes before closing',
  schema: 'Array',
  'schema-json': '"sampleSize"',
  'json-schema': '"$schema"',
  indexes: 'createdAt_-1',
  'new-index': 'TTL (seconds)',
  stats: 'Collection Statistics',
  server: 'wiredTiger',
  export: '4 selected',
  'export-database': '6 selected',
  'export-json': 'Export as JSON',
  'export-csv': 'Flatten arrays',
  'export-bson': '100.11',
  'export-progress': 'Overall Progress',
  transfers: '2/4 items',
  import: 'Select a file to import',
  'import-json': 'orders.json',
  'import-csv': 'Infer types',
  'import-bson': 'Drop existing collections',
  'import-zip': 'Import from database',
  'import-preview': 'Will Insert',
  'import-progress': '64 / 128',
  'import-done': 'Import Complete',
  'settings-appearance': 'MongoPal Light',
  'settings-general': 'Default query limit',
  'settings-editor': 'Freeze _id column',
  'settings-safety': 'Confirm before delete',
  'settings-largedoc': 'Max visible columns',
  'settings-ai': 'Enable AI query assistant',
  'settings-developer': 'Debug logging',
  shortcuts: 'Execute query',
  notifications: 'Staging is offline',
  performance: 'Heap Used',
}

export async function showScreen(page, baseURL, screen, theme = 'dark') {
  await page.goto(baseURL + '/?theme=' + theme + (screen.id === 'welcome' ? '&empty=1' : ''))
  await page.waitForFunction(() => window.__mongoPalTest?.calls.some(call => call.method === 'ListFolders'))
  await navigate[screen.group](page, screen.id)
  await expect(page.locator('body')).toContainText(landmarks[screen.id], { useInnerText: true, ignoreCase: true })
  await page.mouse.move(3, 4)
  await page.evaluate(() => document.fonts.ready)
  // Allow Monaco's scheduled layout and CSS transitions to paint.
  await page.waitForTimeout(350)
  const unknown = await page.evaluate(() => window.__mongoPalTest.unexpected)
  expect(unknown, 'Unimplemented Wails test calls').toEqual([])
}
