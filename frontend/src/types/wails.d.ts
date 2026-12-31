// Expose the generated service with ordinary promises so tests can substitute
// async functions without implementing Wails' cancellation extensions.
type AppService = typeof import('../../bindings/github.com/peternagy/mongopal/app')
export type WailsAppBindings = {
  [K in Exclude<keyof AppService, 'SaveQuery'>]: (...args: Parameters<AppService[K]>) => Promise<Awaited<ReturnType<AppService[K]>>>
} & {
  // The storage service assigns IDs and timestamps when it saves a new query.
  SaveQuery(query: SavedQueryInput): Promise<SavedQuery>
}

/**
 * Collection profile for pre-query health checks
 */
export interface CollectionProfile {
  avgDocSizeBytes: number
  docCount: number
  fieldCount: number
  totalFieldPaths: number
  maxNestingDepth: number
  topFields: string[]
}

export interface VersionInfo {
  version: string
  commit: string
  shortCommit: string
  isDirty: boolean
  isDev: boolean
  isRelease: boolean
}

/**
 * Collection statistics from collStats command
 */
export interface CollectionStats {
  namespace: string
  count: number
  size: number
  storageSize: number
  avgObjSize: number
  indexCount: number
  totalIndexSize: number
  capped: boolean
}

/**
 * AI query generation result (F077)
 */
export interface AIQueryResult {
  raw: string
  query: string
  explanation: string
  model: string
  inputTokens: number
  outputTokens: number
}

/**
 * Schema inference result
 */
export interface SchemaResult {
  fields: SchemaField[]
  documentCount: number
  sampleSize: number
}

export interface SchemaField {
  path: string
  types: TypeInfo[]
  frequency: number
  nullable: boolean
}

export interface TypeInfo {
  type: string
  count: number
  percentage: number
}

/**
 * Saved query types
 */
export type SavedQuery = Awaited<ReturnType<AppService['SaveQuery']>>
export type SavedQueryInput = Omit<SavedQuery, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }

/**
 * Aggregation result types
 */
export interface AggregationResult {
  documents: string[]
  executionTimeMs: number
}

/**
 * Query/Aggregation explain result
 */
export interface ExplainResult {
  winningPlan: string
  indexUsed: string
  isCollectionScan: boolean
  rawExplain: string
  executionStats?: ExecutionStats
}

export interface ExecutionStats {
  executionTimeMs: number
  totalDocsExamined: number
  totalKeysExamined: number
  nReturned: number
}

/**
 * Index creation options
 */
export interface CreateIndexOptions {
  unique: boolean
  sparse: boolean
  background: boolean
  name: string
  expireAfterSeconds: number
}

/**
 * Script execution result from Go backend (mongosh)
 */
export interface ScriptExecutionResult {
  output: string
  exitCode: number
  error?: string
}

/**
 * Document entry for export
 */
export interface ExportEntry {
  database: string
  collection: string
  docId: string
  json: string
}

/**
 * Encrypted connection sharing result
 */
export interface ConnectionShareResult {
  bundle: string
  key: string
}

export interface BulkConnectionShareResult {
  version: number
  connections: Array<{ name: string; bundle: string }>
  key: string
}

/**
 * Theme color tokens (27 colors)
 */
export interface ThemeColors {
  background: string
  surface: string
  surfaceHover: string
  surfaceActive: string
  textDim: string
  textMuted: string
  textSecondary: string
  textLight: string
  text: string
  border: string
  borderLight: string
  borderHover: string
  primary: string
  primaryHover: string
  primaryMuted: string
  error: string
  errorDark: string
  warning: string
  warningDark: string
  success: string
  successDark: string
  info: string
  infoDark: string
  scrollbarTrack: string
  scrollbarThumb: string
  scrollbarThumbHover: string
}

/**
 * Theme font tokens
 */
export interface ThemeFonts {
  ui: string
  mono: string
}

/**
 * Complete theme definition
 */
export interface Theme {
  id: string
  name: string
  author?: string
  builtin: boolean
  colors: ThemeColors
  fonts?: ThemeFonts
}

/**
 * Server info diagnostics
 */
export interface ServerInfo {
  serverVersion: string
  gitVersion: string
  modules: string[]
  openSSLVersion: string
  topology: string
  maxBsonSize: number
  maxMsgSize: number
  maxWriteBatch: number
  readOnly: boolean
  fcv: string
  fcvError?: string
  host?: ServerHostInfo
  status?: ServerStatusInfo
  replicaSet?: ReplicaSetInfo
  rawServerStatus?: string
  rawReplStatus?: string
  errors?: Record<string, string>
}

export interface ServerHostInfo {
  hostname: string
  os: string
  arch: string
  cpus: number
  memoryMB: number
}

export interface ServerStatusInfo {
  uptime: number
  connsActive: number
  connsCurrent: number
  connsAvailable: number
  connsTotalCreated: number
  opsInsert: number
  opsQuery: number
  opsUpdate: number
  opsDelete: number
  opsGetmore: number
  opsCommand: number
  memResident: number
  memVirtual: number
  networkBytesIn: number
  networkBytesOut: number
  networkRequests: number
  storageEngine: string
}

export interface ReplicaSetInfo {
  name: string
  members: ReplicaSetMember[]
}

export interface ReplicaSetMember {
  id: number
  name: string
  stateStr: string
  health: number
  uptime: number
  optimeDate: string
  syncSource?: string
  self: boolean
}

/**
 * JSON export options
 */
export interface JSONExportOptions {
  filter?: string
  filePath?: string
  pretty?: boolean
  array?: boolean
}

/**
 * JSON import options
 */
export interface JSONImportOptions {
  filePath: string
  mode: 'skip' | 'override'
}

/**
 * JSON import preview
 */
export interface JSONImportPreview {
  filePath: string
  format: 'ndjson' | 'jsonarray'
  documentCount: number
  fileSize: number
  sampleDoc: string
}

/**
 * Import result (shared across import types)
 */
export interface ImportResult {
  databases: DatabaseImportResult[]
  documentsInserted: number
  documentsSkipped: number
  documentsFailed?: number
  documentsParseError?: number
  documentsDropped?: number
  errors: string[]
  cancelled?: boolean
}

export interface DatabaseImportResult {
  name: string
  collections: CollectionImportResult[]
  currentCount?: number
}

export interface CollectionImportResult {
  name: string
  documentsInserted: number
  documentsSkipped: number
  documentsParseError?: number
  currentCount?: number
  indexErrors?: string[]
}

/**
 * CSV import preview options
 */
export interface CSVImportPreviewOptions {
  filePath: string
  delimiter?: string
  maxRows?: number
}

/**
 * CSV import options
 */
export interface CSVImportOptions {
  filePath: string
  delimiter?: string
  hasHeaders: boolean
  fieldNames?: string[]
  typeInference: boolean
  mode: 'skip' | 'override'
}

/**
 * CSV import preview result
 */
export interface CSVImportPreview {
  filePath: string
  headers: string[]
  sampleRows: string[][]
  totalRows: number
  fileSize: number
  delimiter: string
}

/**
 * BSON tool availability
 */
export interface ToolAvailability {
  mongodump: boolean
  mongodumpVersion?: string
  mongorestore: boolean
  mongorestoreVersion?: string
}

/**
 * Mongodump export options
 */
export interface MongodumpOptions {
  databases?: string[]
  database?: string
  collections?: string[]
  excludeCollections?: string[]
  databaseCollections?: Record<string, string[]>
  outputPath: string
}

/**
 * Mongorestore import options
 */
export interface MongorestoreOptions {
  inputPath: string
  database?: string
  collection?: string
  drop?: boolean
  dryRun?: boolean
  files?: string[]
  nsInclude?: string[]
}

/**
 * A file entry returned by ScanImportDir
 */
export interface ImportDirEntry {
  name: string
  size: number
}

/**
 * Archive preview from mongorestore --dryRun
 */
export interface ArchivePreview {
  databases: ArchivePreviewDatabase[]
}

export interface ArchivePreviewDatabase {
  name: string
  collections: ArchivePreviewCollection[]
}

export interface ArchivePreviewCollection {
  name: string
  documents: number
}

/**
 * Wails main module structure
 */
export interface WailsMainModule {
  App?: WailsAppBindings
}

/**
 * Wails Go bindings structure
 */
export interface WailsGoBindings {
  main?: WailsMainModule
}

/**
 * Extend the Window interface to include Wails bindings
 */
declare global {
  interface Window {
    go?: WailsGoBindings
  }
}

export {}
