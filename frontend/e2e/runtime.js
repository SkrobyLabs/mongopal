// The test transport runs entirely inside the current browser page. Reloading
// resets the database. Never import this file from the native desktop bundle.
import builtins from '../../internal/theme/builtin.json'

const params = new URLSearchParams(location.search)
const themes = [...builtins]
if (params.has('custom')) {
  themes.push({
    id: 'custom', name: 'Indigo', author: 'Local sample', builtin: false,
    colors: { ...builtins[0].colors, background: '#181828', surface: '#24213D', primary: '#C3B6FF' },
  })
}
const now = '2026-12-18T10:38:00Z'
const db = 'commerce'
const collection = 'orders'
const namespace = db + '.' + collection
const id = 'northstar'
const people = [
  'Mia Chen', 'Owen Brooks', 'Sana Patel', 'Elias Martin', 'Nora Park', 'Luca Moretti',
  'Clara Ortiz', 'Ren Ito', 'Zoe Allen', 'Imani Ellis', 'Hana Lee', 'Leo Grant',
  'Aya Ibrahim', 'Max Weber', 'Jules Reed', 'Anya Khan', 'Ben Adams', 'Theo Bell',
]
const documents = Array.from({ length: 128 }, (_, i) => ({
  _id: { $oid: '694328080d191426' + (0xbacf108e - i).toString(16) },
  ref: 'NS-' + (1048 - i),
  customer: people[i % people.length],
  status: ['paid', 'pending', 'shipped', 'paid', 'refunded', 'shipped', 'paid'][i % 7],
  total: [184.5, 42.75, 310, 76.49, 124.9, 95.5, 215.99, 65, 126.2][i % 9],
  createdAt: { $date: new Date(Date.parse(now) - i * 8100000).toISOString() },
  items: Array.from({ length: 1 + i % 3 }, (_, j) => ({ sku: 'BK-' + (402 + i + j), qty: j + 1 })),
}))
const connections = params.has('empty') ? [] : [
  { id, name: 'Northstar', uri: 'mongodb://localhost:27017/commerce', color: '#38BD89', readOnly: false, createdAt: now },
  { id: 'staging', name: 'Staging', uri: 'mongodb://staging.example.test:27017', color: '#6699ee', readOnly: false, createdAt: now },
  { id: 'prod', name: 'Production', uri: 'mongodb://primary.example.test:27017', color: '#f59e0b', readOnly: true, createdAt: now },
]
if (connections.length && params.has('protected')) {
  Object.assign(connections[0], { destructiveDelay: 2, requireDeleteConfirmation: true })
}
if (connections.length && params.has('readonly')) connections[0].readOnly = true
if (connections.length && params.has('long')) {
  connections[0].name = 'Northstar · European fulfilment and consolidated financial reporting'
  Object.assign(documents[0], {
    ref: 'NS-1048-' + 'A'.repeat(100), nullable: null, inStock: false,
    metadata: { lines: [{ customer: 'Lee', amount: 0 }] }, exact: { $numberDecimal: '12345678900.00012' },
  })
}
const databases = ['analytics', db, 'inventory', 'support'].map((name, i) => ({ name, sizeOnDisk: (i + 1) * 10485760, empty: false }))
function collections(_, database) {
  const names = database === db ? ['audit_log', 'customers', 'invoices', 'orders', 'products', 'shipments']
    : database === 'analytics' ? ['events', 'orders_archive', 'sessions'] : ['records', 'snapshots']
  if (params.has('punctuation') && database === db) names.push('quotes "and" [brackets]')
  return names.map((name, i) => ({ name, count: [832, 39, 106, documents.length, 64, 52][i], type: 'collection', sizeOnDisk: 65536 }))
}
const saved = ['Paid orders', 'Open orders', 'High value orders'].map((name, i) => ({
  id: 'q' + i, name, description: ['Ready to ship', 'Payment pending', 'Over $100'][i],
  query: ['db.orders.find({ status: "paid" })', 'SELECT * FROM orders WHERE status = \'pending\'', 'db.orders.find({ total: { $gt: 100 } })'][i],
  queryMode: i === 1 ? 'sql' : 'mongo', formatVersion: 1, createdAt: now, updatedAt: now,
  connectionId: id, database: db, collection,
}))
const indexes = ['_id_', 'status_1', 'createdAt_-1'].map((name, i) => ({
  name, keys: [{ _id: 1 }, { status: 1 }, { createdAt: -1 }][i],
  keyOrder: [['_id', 'status', 'createdAt'][i]], usageAvailable: true, version: 2,
  unique: i === 0, sparse: false, ttl: 0, size: (i + 1) * 8192, usageCount: [892, 214, 29][i],
}))
const schema = {
  collection, sampleSize: 100, totalDocs: documents.length,
  fields: {
    _id: { type: 'ObjectId', occurrence: 100 }, ref: { type: 'String', occurrence: 100 },
    customer: { type: 'String', occurrence: 90 }, status: { type: 'String', occurrence: 100 },
    total: { type: 'Double', occurrence: 100 }, createdAt: { type: 'Date', occurrence: 100 },
    items: { type: 'Array<Object>', occurrence: 90, arrayType: { type: 'Object', occurrence: 0, fields: {
      sku: { type: 'String', occurrence: 100 }, qty: { type: 'Int32', occurrence: 100 },
    } } },
  },
}
const server = {
  serverVersion: '7.0.15', topology: 'Replica Set', fcv: '7.0', modules: [], errors: [],
  host: { hostname: 'localhost', os: 'Linux', arch: 'x86_64', cpus: 8, memoryMB: 8192 },
  maxBsonSize: 16777216, maxMsgSize: 48000000, maxWriteBatch: 100000,
  status: { uptime: 364844, connsActive: 12, connsCurrent: 42, connsAvailable: 458, connsTotalCreated: 2718,
    opsInsert: 801, opsQuery: 3248, opsUpdate: 85, opsDelete: 9, opsGetmore: 86, opsCommand: 2310, memResident: 358,
    memVirtual: 1040, networkBytesIn: 6487232, networkBytesOut: 124890848, networkRequests: 7412, storageEngine: 'wiredTiger' },
  replicaSet: { name: 'rs0', members: [{ id: 0, name: 'localhost:27017', stateStr: 'PRIMARY', health: 1, uptime: 364844, self: true }] },
}
const state = {
  calls: [], failures: {}, unexpected: [], file: 'orders.json', drafts: '', connected: [],
  theme: params.get('theme') === 'light' ? 1 : 0, documents, emit,
}
window.__mongoPalTest = state
const listeners = new Map()
function emit(name, data) {
  listeners.get(name)?.forEach(callback => callback({ name, data }))
}
export const Events = {
  On(name, callback) {
    if (!listeners.has(name)) listeners.set(name, new Set())
    const callbacks = listeners.get(name)
    callbacks.add(callback)
    return () => callbacks.delete(callback)
  },
}
function find(_conn, _db, _coll, filter, { skip = 0, limit = 50 } = {}) {
  const rows = filter.includes('paid') ? documents.filter(doc => doc.status === 'paid') : documents
  return { documents: rows.slice(skip, skip + limit).map(doc => JSON.stringify(doc)), total: rows.length,
    hasMore: rows.length > skip + limit, queryTimeMs: 12, warnings: [] }
}
function connection(key) { return connections.find(conn => conn.id === key) }
const filePath = () => '/Samples/' + state.file
const share = { bundle: 'SAMPLE-BUNDLE', key: 'SAMPLE-KEY' }
function preview() {
  return { filePath: filePath(), exportedAt: now, databases: databases.slice(0, 2).map(({ name }) => ({
    name, documentCount: 128, collectionCount: 2, collections: collections(id, name).map(c => ({ name: c.name, docCount: c.count })),
  })) }
}
const importResult = {
  databases: [{ name: db, collections: [{ name: collection, documentsInserted: 126, documentsSkipped: 2,
    documentsParseError: 0, currentCount: 128, indexErrors: [] }] }],
  documentsInserted: 126, documentsSkipped: 2, documentsFailed: 0, documentsParseError: 0, documentsDropped: 0, errors: [],
}
const noop = () => {}
const handlers = {
  GetVersionInfo: () => ({ version: '0.6.3', isDev: false, isRelease: true }),
  GetThemes: () => themes,
  GetCurrentTheme: () => themes[state.theme],
  SetTheme: key => { state.theme = themes.findIndex(t => t.id === key); emit('theme:changed', themes[state.theme]) },
  ReloadThemes: noop, OpenThemesDir: noop, SetDebugEnabled: noop,
  GetAIAPIKeyStatus: () => 'configured',
  GenerateAIQuery: () => ({ query: 'db.orders.find({ status: "paid", total: { $gt: 100 } })', explanation: 'Finds paid orders with a total above $100.', model: 'sonnet', inputTokens: 234, outputTokens: 46 }),
  LoadDrafts: () => state.drafts, PersistDrafts: value => { state.drafts = value }, CompleteDraftFlush: noop,
  ListSavedConnections: () => connections, ListFolders: () => [],
  MoveConnectionToFolder: (key, folderId) => { connection(key).folderId = folderId },
  Connect: key => { state.connected.push(key) }, Disconnect: key => { state.connected = state.connected.filter(k => k !== key) },
  DisconnectAll: () => { state.connected = [] },
  GetConnectionStatus: key => ({ connected: state.connected.includes(key) }),
  GetConnectionInfo: key => ({ id: key, type: 'replicaSet', replicaSet: 'rs0', primary: 'localhost', serverVersion: '7.0.15' }),
  GetSavedConnection: connection,
  GetExtendedConnection: key => ({ ...connection(key), mongoUri: connection(key).uri, tlsEnabled: true }),
  TestConnection: () => ({ success: true, serverVersion: '7.0.15', topology: 'Replica Set', latency: 12, replicaSet: 'rs0' }),
  SaveExtendedConnection: data => {
    const conn = { ...data, id: data.id || 'new', uri: data.mongoUri }
    if (connection(data.id)) Object.assign(connection(data.id), conn)
    else connections.push(conn)
    return conn
  },
  ConnectionToURI: key => connection(key)?.uri || connections[0]?.uri,
  ConnectionFromURI: uri => ({ id: 'new', name: 'Imported', uri }),
  ExportEncryptedConnection: () => share, ExportEncryptedConnectionFromForm: () => share,
  ExportEncryptedConnections: () => ({ version: 1, connections: connections.map(c => ({ name: c.name, bundle: share.bundle })), key: share.key }),
  AuthenticateForPasswordReveal: noop, IsAuthenticatedForPasswordReveal: () => false, GetAuthGracePeriodRemaining: () => 0,
  ListDatabases: () => databases, ListCollections: collections, UpdateDatabaseAccessed: noop,
  ListFavorites: () => [], ListDatabaseFavorites: () => [],
  ListSavedQueries: () => saved, SaveQuery: q => ({ ...q, id: 'new', createdAt: now, updatedAt: now }),
  FindDocuments: find, AggregateDocuments: find,
  CheckMongoshAvailable: () => [true, '2.4.0'],
  ExecuteScriptWithDatabase: () => ({ output: JSON.stringify(documents.slice(0, 5)), error: '', exitCode: 0 }),
  GetDocument: (_conn, _db, _coll, key) => JSON.stringify(documents.find(doc => String(key).includes(doc._id.$oid)) || documents[0]),
  ValidateJSON: json => { JSON.parse(json) },
  UpdateDocument: (_conn, _db, _coll, key, json) => {
    const row = documents.findIndex(doc => key.includes(doc._id.$oid))
    if (row < 0) throw new Error('Document not found')
    documents[row] = JSON.parse(json)
  },
  InsertDocument: (_conn, _db, _coll, json) => {
    const doc = { _id: { $oid: '694328080d191426bacef000' }, ...JSON.parse(json) }
    documents.push(doc)
    return JSON.stringify(doc._id)
  },
  ListIndexes: () => indexes,
  CreateIndex: (_conn, _db, _coll, keys, options) => {
    const keyOrder = options.keyOrder || Object.keys(keys)
    const name = options.name || keyOrder.map(key => key + '_' + keys[key]).join('_')
    indexes.push({ ...options, name, keyOrder, keys, size: 8192, version: 2 })
    return name
  },
  DropIndex: (_conn, _db, _coll, name) => {
    const position = indexes.findIndex(index => index.name === name)
    if (position < 1) throw new Error('Cannot drop index')
    indexes.splice(position, 1)
  },
  GetCollectionProfile: () => ({ avgDocSizeBytes: 512, docCount: documents.length, fieldCount: 7, totalFieldPaths: 9, maxNestingDepth: 2, topFields: Object.keys(documents[0]) }),
  GetCollectionStats: () => ({ namespace, count: 128, size: 65536, storageSize: 81920, avgObjSize: 512, indexCount: 3, totalIndexSize: 49152, capped: false }),
  InferCollectionSchema: (_conn, _db, _coll, size) => ({ ...schema, sampleSize: Math.min(documents.length, size || 10) }),
  ExplainQuery: () => ({
    queryPlanner: { namespace, winningPlanStage: 'IXSCAN', rejectedPlans: 0, parsedQuery: '{}' },
    executionStats: { executionSuccess: true, nReturned: 24, totalKeysExamined: 24, totalDocsExamined: 24, executionTimeMs: 3 },
    winningPlan: 'FETCH → IXSCAN', indexUsed: 'status_1', isCollectionScan: false,
    rawExplain: JSON.stringify({ stage: 'FETCH', inputStage: { stage: 'IXSCAN', indexName: 'status_1' } }),
  }),
  GetServerInfo: () => server,
  GetPerformanceMetrics: () => ({ heapAlloc: 50331648, heapSys: 68157440, heapInuse: 52428800, stackInuse: 4194304, sys: 89128960,
    totalAllocated: 428867584, goroutines: 32, numGC: 28, lastGCPauseNs: 210000, activeConnections: 1, uptimeSeconds: 2520 }),
  GetDatabasesForExport: () => databases, GetCollectionsForExport: collections,
  CheckToolAvailability: () => ({ mongodump: true, mongodumpVersion: '100.11', mongorestore: true, mongorestoreVersion: '100.11' }),
  GetCSVSavePath: () => '/Samples/orders.csv', GetJSONSavePath: () => '/Samples/orders.json',
  GetZipSavePath: () => '/Samples/commerce.zip', GetBSONSavePath: () => '/Samples/orders.archive',
  ExportCollectionAsCSV: noop, ExportCollectionAsJSON: noop, ExportDatabases: noop, ExportSelectiveDatabases: noop, ExportCollections: noop,
  GetImportFilePath: filePath, DetectFileFormat: () => state.file.endsWith('.json') ? 'jsonarray' : state.file.split('.').pop(),
  PreviewJSONFile: () => ({ filePath: filePath(), format: 'jsonarray', fileSize: 65536, documentCount: 128, sampleDoc: JSON.stringify(documents[0]) }),
  PreviewCSVFile: () => ({ filePath: filePath(), headers: ['ref', 'customer', 'status', 'total'], sampleRows: documents.slice(0, 3).map(row => [row.ref, row.customer, row.status, String(row.total)]), totalRows: 128, fileSize: 65536, delimiter: ',' }),
  PreviewArchive: () => ({ databases: [{ name: db, collections: [{ name: collection, documents: 128 }] }] }),
  PreviewCollectionsImportFile: preview, PreviewCollectionsImportFilePath: preview, PreviewImportFile: preview, PreviewImportFilePath: preview,
  DryRunImport: () => importResult, DryRunImportJSON: () => importResult, DryRunImportCSV: () => importResult, DryRunSelectiveImport: () => importResult,
  ImportJSON: () => importResult, ImportCSV: () => importResult, ImportDatabases: () => importResult,
  PauseImport: () => { state.importPaused = true; emit('import:paused') },
  ResumeImport: () => { state.importPaused = false; emit('import:resumed') },
  PauseExport: () => { state.exportPaused = true; emit('export:paused') },
  ResumeExport: () => { state.exportPaused = false; emit('export:resumed') },
  IsImportPaused: () => !!state.importPaused, IsExportPaused: () => !!state.exportPaused,
  CancelExport: () => emit('export:cancelled', { database: db, collection }),
  CancelImport: () => { emit('import:cancelled'); state.finish?.() },
}
export const Call = {
  async ByName(name, ...args) {
    const method = name.split('.').at(-1)
    state.calls.push({ method, args })
    if (state.failures[method]) throw new Error(state.failures[method])
    if (!Object.hasOwn(handlers, method)) {
      state.unexpected.push(method)
      throw new Error('No test fixture for ' + method)
    }
    if (state.pending === method) await new Promise(resolve => { state.finish = resolve })
    return structuredClone(await handlers[method](...args))
  },
}
