export type Scope = {
  bizCode: string
  appCode: string
  env: string
  namespace: string
}

export type GatewayScopeBinding = Scope & {
  bindingId: string
  appName: string
  connected: boolean
  gatewayApplicationId?: string
}

export type GatewayGroup = {
  id: string
  gatewayGroupCode: string
  displayName: string
  description?: string
  enabled: boolean
  revision: number
  createdAt?: string
  updatedAt?: string
  env: string
  namespace: string
}

export type Application = Omit<Scope, 'appCode'> & {
  id: string
  applicationCode: string
  displayName: string
  description?: string
  ddcMatched: boolean
  revision: number
}

export type Credential = {
  id: string
  accessKey: string
  status: string
  validFrom: string
  validUntil?: string
}

export type IssuedCredential = Credential & {
  secret: string
}

export type GatewayEngineRole = 'API_RPC' | 'MCP'

export type OperationNode = {
  id: string
  operationKey: string
  protocol: 'HTTP' | 'RPC' | string
  methodIdentity: string
  externalAccessible: boolean
  lifecycleStatus: string
  sourceType: GatewayOpenApiSourceType | string
  revision: number
}

export type InterfaceGroupNode = {
  id: string
  code: string
  displayName: string
  sourceType: GatewayOpenApiSourceType | string
  className?: string
  operations: OperationNode[]
}

export type EntityNode = {
  id: string
  code: string
  displayName: string
  interfaceGroups: InterfaceGroupNode[]
}

export type BusinessNode = {
  id: string
  code: string
  displayName: string
  entityDomains: EntityNode[]
}

export type CatalogTree = {
  applicationId: string
  businessDomains: BusinessNode[]
}

export type CatalogOperationItem = {
  id: string
  applicationId: string
  bizCode: string
  applicationCode: string
  applicationDisplayName: string
  env: string
  namespace: string
  businessCode: string
  businessName: string
  entityCode: string
  entityName: string
  interfaceGroupId: string
  interfaceGroupCode: string
  interfaceGroupName: string
  sourceType: GatewayOpenApiSourceType | string
  protocol: 'HTTP' | 'RPC' | string
  operationKey: string
  methodIdentity: string
  externalAccessible: boolean
  lifecycleStatus: string
  revision: number
}

export type CatalogQueryParams = Partial<Scope> & {
  applicationIds?: readonly string[]
  operationIds?: readonly string[]
  keyword?: string
  sourceType?: string
  protocol?: string
  page?: number
  size?: number
}

export type CatalogExportOperation = {
  item: CatalogOperationItem
  providerServiceIdentity: Record<string, unknown>
  definition: OperationDefinition | null
}

export type OperationDefinition = {
  id: string
  operationId: string
  definitionVersion: number
  definitionSha256: string
  summary?: string
  tags: string[]
  requestSchema: Record<string, unknown>
  responseSchema: Record<string, unknown>
  errorSchema: Array<Record<string, unknown>>
  descriptorSnapshot?: Record<string, unknown>
  attributes: Record<string, unknown>
  externalAccessible: boolean
  createdAt: string
  createdBy: string
}

export type OperationDetail = {
  operation: OperationNode & {
    applicationId: string
    interfaceGroupId: string
    providerServiceIdentity: Record<string, unknown>
    currentDefinitionId?: string
  }
  definitions: OperationDefinition[]
}

export type GatewayOperationMutationResult = OperationDetail

export type TraceDetail = {
  traceId: string
  startedAt?: string
  finishedAt?: string
  attempts: readonly {
    attemptId: string
    status: string
    durationMs?: number
    errorCode?: string
  }[]
  redactedAttributes: Readonly<Record<string, string | number | boolean | null>>
}

export type GatewayOpenApiSourceType = 'MANUAL' | 'RPC_DESCRIPTOR' | 'OPENAPI31'

export type GatewayOpenApiSyncStatus =
  | 'DISCOVERED'
  | 'FETCHING'
  | 'VALIDATING'
  | 'INVALID'
  | 'INCONSISTENT_BUILD'
  | 'INGESTING'
  | 'VALID'
  | 'INGEST_FAILED'
  | 'FETCH_FAILED'
  | 'STALE'
  | string

export type GatewayOpenApiSyncState = {
  id: string
  applicationId: string
  buildId: string
  artifactVersion: string
  openapiGroup: string
  sourceType: GatewayOpenApiSourceType | string
  status: GatewayOpenApiSyncStatus
  snapshotId: string | null
  definitionSetId: string | null
  operationCount: number | null
  schemaCount: number | null
  canonicalSha256: string | null
  lastErrorCode: string | null
  lastErrorMessage: string | null
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  nextRetryAt: string | null
}

export type GatewayOperationOpenApi = {
  operationId: string
  operationKey: string
  snapshotId: string
  openapiVersion: string
  openapiGroup: string
  path: string
  method: string
  openapiOperationId: string
  requestContentTypes: string[]
  responseContentTypes: string[]
  operation: Record<string, unknown>
  syncedAt: string
}

export type GatewayOpenApiDocument = {
  snapshotId: string
  applicationId: string
  buildId: string
  openapiVersion: string
  documentSha256: string
  canonicalSha256: string
  document: Record<string, unknown>
  fetchedAt: string
  validatedAt: string
}

export type GatewayRouteProfile = 'DEFAULT' | 'OPENAI_HTTP'

export type GatewayTransportProtocol = 'HTTP' | 'WEBSOCKET'

export type GatewayRequestBodyMode = 'AGGREGATED' | 'STREAMING'

export type GatewayTransportResponseMode =
  | 'STANDARD'
  | 'AUTO_STREAM'
  | 'SSE'
  | 'BINARY_STREAM'

export type GatewayRouteTransportPolicy = {
  profile?: GatewayRouteProfile
  transportProtocol?: GatewayTransportProtocol
  requestBodyMode?: GatewayRequestBodyMode
  responseMode?: GatewayTransportResponseMode
  maxRequestBodyBytes?: number
  connectTimeoutMs?: number
  responseHeaderTimeoutMs?: number
  streamIdleTimeoutMs?: number
  totalTimeoutMs?: number
  websocketIdleTimeoutMs?: number
  websocketMaxFrameBytes?: number
  bodyLogEnabled?: boolean
  retryEnabled?: boolean
  [key: string]: unknown
}

export type GatewayRouteContent = {
  host?: string
  httpMethod?: string
  pathPattern?: string
  pathMatchType?: string
  accessZones?: string[]
  priority?: number
  transportPolicy?: GatewayRouteTransportPolicy
  [key: string]: unknown
}

export type DraftRoute = {
  routeId: string
  operationId: string
  routeContent: GatewayRouteContent
  enabled: boolean
}

export type DraftPolicy = {
  policyId: string
  policyType: string
  policyScope: string
  policyContent: Record<string, any>
  enabled: boolean
}

export type GatewayDraft = {
  gatewayGroupId: string
  revision: number
  basedOnReleaseId?: string
  status: string
  changeSummary?: string
  routes: DraftRoute[]
  policies: DraftPolicy[]
  updatedAt: string
}

export type GatewayDraftDiff = {
  basedOnReleaseId?: string
  revision?: number
  routeCount?: number
  policyCount?: number
  draftSha256?: string
  capabilityProfileId?: string
  exposureIssues?: ValidationIssue[]
}

export type DraftMutationResult = {
  revision: number
  resourceId: string
  replayed: boolean
}

export type ValidationIssue = {
  path: string
  code: string
  message: string
  severity?: 'ERROR' | 'WARNING'
}

export type ValidationReport = {
  valid: boolean
  errors: ValidationIssue[]
  warnings: ValidationIssue[]
}

/** Historical engine acknowledgment, retained for read-only audit. */
export type ReleaseTarget = {
  engineRole?: GatewayEngineRole | null
  instanceId: string
  leaseId: string
  status: string
  appliedVersion?: number
  appliedArtifactSha256?: string
  errorCode?: string
  observedAt: string
}

export type ReleaseAttempt = {
  attemptNo: number
  status: string
  changeId?: string
  startedAt: string
  completedAt?: string
  errorCode?: string
  errorMessage?: string
  targets: ReleaseTarget[]
}

export type ReleaseExposureOutcome = {
  exposureId: string
  desiredGeneration: string
  observedGeneration: string
  effectiveState: string
  result: string | null
  errorCode: string | null
}

export type ReleaseClusterTarget = {
  clusterId: string
  kind: string
  namespace: string
  name: string
  uid: string | null
  metadataGeneration: string | null
  resourceVersion: string | null
  converged: boolean
}

export type GatewayRelease = {
  id: string
  gatewayGroupId: string
  draftRevision: number
  basedOnReleaseId?: string
  rollbackOfReleaseId?: string
  status: string
  partialApplied: boolean
  changeId?: string
  validationReport: ValidationReport
  structuredDiff: Record<string, unknown>
  changeReason: string
  createdAt: string
  updatedAt: string
  attempts?: ReleaseAttempt[]
  exposureOutcomes?: ReleaseExposureOutcome[]
  clusterTargets?: ReleaseClusterTarget[]
}

export type TraceSummary = {
  eventId?: string
  traceId: string
  startedAt: string
  durationMs: number
  protocol: string
  gatewayGroupId: string
  operationKey: string
  statusCategory: string
  engineInstanceId?: string | null
  providerService?: string | null
}

export type AuditEntry = {
  id: string
  actorId: string
  actorType: string
  source: string
  traceId?: string
  resourceType: string
  resourceId: string
  action: string
  beforeSummary?: Record<string, unknown>
  afterSummary?: Record<string, unknown>
  draftRevision?: number
  releaseId?: string
  successful: boolean
  errorCode?: string
  occurredAt: string
}

export type McpMutationResult = {
  draftRevision: number
  resourceId: string
  resourceRevision: number
  replayed: boolean
}

export type McpToolRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'

export type McpManagedTool = {
  toolId: string
  gatewayGroupId: string
  operationId: string
  operationKey: string
  name: string
  description?: string
  operationProtocol: string
  inputSchema: Record<string, unknown>
  outputSchema: Record<string, unknown>
  codeServerId: string
  codeServerCode: string
  serverId: string
  serverCode: string
  codePermissions: string[]
  additionalPermissions: string[]
  effectivePermissions: string[]
  codeRiskLevel: McpToolRiskLevel
  minimumRiskLevel?: McpToolRiskLevel
  effectiveRiskLevel: McpToolRiskLevel
  idempotent: boolean
  enabled: boolean
  overrideRevision: number
}

export type McpManagedToolOverrideMutation = {
  gatewayGroupId: string
  serverId?: string
  additionalPermissions: string[]
  minimumRiskLevel?: McpToolRiskLevel
  enabled?: false
  expectedRevision: number
  expectedDraftRevision: number
  changeReason: string
}

export type McpTask = {
  id: string
  principalFingerprint: string
  subjectId: string
  tenantId: string
  clientId: string
  serverCode: string
  toolName: string
  requestDigest: string
  state: string
  inputPayload?: Record<string, unknown>
  resultPayload?: Record<string, unknown>
  errorPayload?: Record<string, unknown>
  workerOwner?: string
  leaseUntil?: string
  executionDeadline: string
  expiresAt: string
  attemptCount: number
  maxAttempts: number
  revision: number
  createdAt: string
  updatedAt: string
}

export type McpApproval = {
  approvalId: string
  approvalToken: string
  expiresAt: string
}

export type Page<T> = {
  items: T[]
  page: number
  size: number
  total: number
}

export type AdminErrorBody = {
  code?: string
  message?: string
  currentRevision?: number
  traceId?: string
  errors?: ValidationIssue[]
}

export type TianshuMcpResource = {
  id: string
  bizCode: string
  namespaceCode: string
  envCode: string
  appCode?: string
  kind: 'MCP'
  resourceKey: string
  displayName: string
  lifecycleStatus: 'PUBLISHED' | 'DEPRECATED'
  currentVersionNo?: string
}

export type TianshuMcpVersion = {
  id: string
  resourceId: string
  versionNo: string
  kind: 'MCP'
  envCode: string
  digestSha256: string
  publishedTime: string
}

export type TianshuMcpProtocol = {
  version: string
  transport: 'STDIO' | 'SSE' | 'STREAMABLE_HTTP'
  endpoint?: string
}

export type TianshuMcpPage<T> = { records: T[]; page: { total: number } }

export type McpSiServerPin = {
  resourceId: string
  versionId: string
  versionNo: string
  digestSha256: string
  bizCode: string
  namespaceCode: string
  envCode: string
  ownerAppCode?: string
  resourceKey: string
}

export type McpApiMapping = {
  siServer: McpSiServerPin
  sourceOperation: { operationId: string; operationKey: string; definitionDigest: string }
  additionalPermissions: string[]
  minimumRiskLevel?: McpToolRiskLevel
  disabled: boolean
}

export const isDigest = (input: unknown): input is string => typeof input === 'string' && /^[a-f0-9]{64}$/.test(input)

export const isSiId = (input: unknown): input is string =>
  typeof input === 'string' && /^[1-9][0-9]{0,18}$/.test(input) && BigInt(input) <= 9223372036854775807n
