import {ApiError, type PublicOAuthIdentity} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {createWorkspaceTransport, workspaceAuth} from '../auth/authTransport'
import {apiRequest, GatewayApiError} from './client'
import {isDigest, isSiId} from './types'
import {createLogicalTrace, type LogicalTrace, newIdempotencyKey} from './trace'
import type {
    Application,
    AuditEntry,
    CatalogExportOperation,
    CatalogOperationItem,
    CatalogQueryParams,
    CatalogTree,
    Credential,
    DraftMutationResult,
    GatewayDraft,
    GatewayDraftDiff,
    GatewayGroup,
    GatewayRelease,
    GatewayScopeBinding,
    IssuedCredential,
    McpManagedTool,
    McpManagedToolOverrideMutation,
    McpMutationResult,
    OperationDetail,
    GatewayOpenApiDocument,
    GatewayOpenApiSyncState,
    GatewayOperationOpenApi,
    GatewayOperationMutationResult,
    Page,
    Scope,
    McpSiServerPin,
    TianshuMcpPage,
    TianshuMcpProtocol,
    TianshuMcpResource,
    TianshuMcpVersion,
    TraceSummary,
    ValidationReport,
} from './types'

const admin = '/api/v1/yuheng/admin'
const queryString = (values: Record<string, string | undefined>): string => {
  const params = new URLSearchParams()
  Object.entries(values).forEach(([name, value]) => {
    const normalized = value?.trim()
    if (normalized) params.set(name, normalized)
  })
  return params.toString()
}

const withQuery = (path: string, values: Record<string, string | undefined>): string => {
  const encoded = queryString(values)
  return encoded ? `${path}?${encoded}` : path
}

const withFilters = (
  path: string,
  values: Record<string, string | undefined>,
  filters?: URLSearchParams,
): string => {
  const params = new URLSearchParams(queryString(values))
  filters?.forEach((value, key) => {
    const normalized = value.trim()
    if (normalized) params.set(key, normalized)
  })
  const encoded = params.toString()
  return encoded ? `${path}?${encoded}` : path
}

const withCatalogQuery = (
  path: string,
  query: CatalogQueryParams,
  includePaging: boolean,
): string => {
  const params = new URLSearchParams()
  for (const rawId of query.applicationIds ?? []) {
    const id = rawId.trim()
    if (id) params.append('applicationIds', id)
  }
  for (const rawOpId of query.operationIds ?? []) {
    const opId = rawOpId.trim()
    if (opId) params.append('operationIds', opId)
  }
  const scalarFields: Array<[string, string | undefined]> = [
    ['bizCode', query.bizCode],
    ['namespace', query.namespace],
    ['env', query.env],
    ['appCode', query.appCode],
    ['keyword', query.keyword],
    ['sourceType', query.sourceType && query.sourceType !== 'ALL' ? query.sourceType : undefined],
    ['protocol', query.protocol && query.protocol !== 'ALL' ? query.protocol : undefined],
  ]
  for (const [key, value] of scalarFields) {
    const normalized = value?.trim()
    if (normalized) params.set(key, normalized)
  }
  if (includePaging) {
    params.set('page', String(query.page ?? 1))
    params.set('size', String(query.size ?? 20))
  }
  const encoded = params.toString()
  return encoded ? `${path}?${encoded}` : path
}

type DraftResponse = Omit<GatewayDraft, 'routes' | 'policies'> & {
  routes: Array<Omit<GatewayDraft['routes'][number], 'routeContent'> & {
    content: Record<string, unknown>
  }>
  policies: Array<Omit<GatewayDraft['policies'][number], 'policyContent'> & {
    content: Record<string, unknown>
  }>
}

type ReleaseResponse = Omit<GatewayRelease, 'id'> & {
  releaseId: string
}

const mapDraft = (draft: DraftResponse): GatewayDraft => ({
  ...draft,
  routes: draft.routes.map(({ content, ...route }) => ({
    ...route,
    routeContent: content,
  })),
  policies: draft.policies.map(({ content, ...policy }) => ({
    ...policy,
    policyContent: content,
  })),
})

const mapRelease = ({ releaseId, ...release }: ReleaseResponse): GatewayRelease => ({
  ...release,
  id: releaseId,
})

export const tianshuCatalogReadScope = 'TIANSHU_SI_READ'
const tianshuSiRoot = '/api/v1/tianshu/si/resources'
type CatalogActor = Pick<PublicOAuthIdentity, 'issuer' | 'tenantId' | 'subject'>
type CatalogGroup = Pick<GatewayGroup, 'env' | 'namespace'>

const invalidSiResponse = () => new GatewayApiError(502, 'TIANSHU_SI_INVALID_RESPONSE', '天枢 SI 响应缺少有效的资源或版本标识')

const siIdentityFields = new Set(['id', 'resourceId', 'versionNo', 'currentVersionNo'])
const fetchTianshuSi: typeof fetch = async (url, init) => {
  const response = await globalThis.fetch(url, init)
  if (!response.ok) return response
  const text = await response.text()
  try {
    // The SI REST response uses Java Long. Keep the JSON token before binary64 rounding.
    const decoded: unknown = JSON.parse(text, (key: string, value: unknown, token?: {source?: string}) => {
      if (!siIdentityFields.has(key) || typeof value !== 'number') return value
      return token?.source ?? (Number.isSafeInteger(value) ? String(value) : null)
    })
    return Response.json(decoded)
  } catch {
    throw invalidSiResponse()
  }
}

async function readTianshuSi<T>(actor: CatalogActor, path: string, signal?: AbortSignal): Promise<T> {
  const grant = workspaceAuth.tianshu
  const request = grant.context.capture(signal)
  const identity = await grant.identity()
  request.assertCurrent()
  if (!identity) throw new GatewayApiError(401, 'TIANSHU_SI_AUTHORIZATION_REQUIRED', '请先授权天枢目录资源')
  if (!grant.hasScope(tianshuCatalogReadScope) || identity.issuer !== actor.issuer
    || identity.tenantId !== actor.tenantId || identity.subject !== actor.subject) {
    throw new GatewayApiError(403, 'TIANSHU_SI_AUTHORITY_MISMATCH', '天枢目录授权与当前管理身份不匹配')
  }
  try {
    const result = await createWorkspaceTransport('tianshu', fetchTianshuSi).request<T & {success: boolean}>(path, {
      signal: request.signal, headers: {'X-Egon-Tianshu-Tenant': encodeURIComponent(identity.tenantId)},
    })
    if (result?.success !== true) throw invalidSiResponse()
    return result
  } catch (error) {
    if (error instanceof ApiError) throw new GatewayApiError(error.status, error.code, error.message, error.requestId)
    throw error
  }
}

function checkedSiResource(value: TianshuMcpResource, group: CatalogGroup) {
  return value?.kind === 'MCP' && isSiId(value.id) && value.envCode === group.env && value.namespaceCode === group.namespace
    && ['PUBLISHED', 'DEPRECATED'].includes(value.lifecycleStatus)
    && [value.bizCode, value.resourceKey, value.displayName].every(text => typeof text === 'string' && Boolean(text.trim()))
    && (value.currentVersionNo == null || isSiId(value.currentVersionNo))
}

export const gatewayApi = {
  scopes: (signal?: AbortSignal) =>
    apiRequest<GatewayScopeBinding[]>(`${admin}/scopes`, { signal }),
  groups: (signal?: AbortSignal) =>
    apiRequest<GatewayGroup[]>(`${admin}/yuheng-groups`, { signal }),
  createGroup: (
    group: {
      gatewayGroupCode: string
      displayName: string
      env: string
      namespace: string
      description?: string
    },
    trace = createLogicalTrace(),
  ) => apiRequest<GatewayGroup>(`${admin}/yuheng-groups`, {
    method: 'POST',
    body: group,
    trace,
    idempotencyKey: newIdempotencyKey(),
  }),
  updateGroup: (
    groupId: string,
    group: { displayName: string; description?: string; expectedRevision: number },
    trace = createLogicalTrace(),
  ) => apiRequest<GatewayGroup>(`${admin}/yuheng-groups/${groupId}`, {
    method: 'PUT',
    body: group,
    trace,
    idempotencyKey: newIdempotencyKey(),
  }),
  setGroupEnabled: (
    groupId: string,
    enabled: boolean,
    trace = createLogicalTrace(),
  ) => apiRequest<GatewayGroup>(
    `${admin}/yuheng-groups/${groupId}/${enabled ? 'enable' : 'disable'}`,
    { method: 'POST', trace, idempotencyKey: newIdempotencyKey() },
  ),
  group: (groupId: string, signal?: AbortSignal) =>
    apiRequest<GatewayGroup>(`${admin}/yuheng-groups/${groupId}`, { signal }),
  applications: (filters: Partial<Scope> = {}, signal?: AbortSignal) =>
    apiRequest<Application[]>(withQuery(`${admin}/applications`, filters), { signal }),
  application: (applicationId: string, signal?: AbortSignal) =>
    apiRequest<Application>(`${admin}/applications/${encodeURIComponent(applicationId)}`, { signal }),
  createApplication: (
    application: {
      bizCode: string
      applicationCode: string
      displayName: string
      env: string
      namespace: string
      description?: string
    },
  ) => apiRequest<Application>(`${admin}/applications`, {
    method: 'POST',
    body: application,
    idempotencyKey: newIdempotencyKey(),
  }),
  updateApplication: (
    applicationId: string,
    application: {
      displayName: string
      description?: string
      expectedRevision: number
    },
  ) => apiRequest<Application>(`${admin}/applications/${applicationId}`, {
    method: 'PUT',
    body: application,
    idempotencyKey: newIdempotencyKey(),
  }),
  credentials: (applicationId: string, signal?: AbortSignal) =>
    apiRequest<Credential[]>(`${admin}/applications/${applicationId}/credentials`, { signal }),
  createCredential: (applicationId: string) =>
    apiRequest<IssuedCredential>(`${admin}/applications/${applicationId}/credentials`, {
      method: 'POST',
      idempotencyKey: newIdempotencyKey(),
    }),
  rotateCredential: (applicationId: string, keyId: string, overlapMinutes: number) =>
    apiRequest<IssuedCredential>(
      `${admin}/applications/${applicationId}/credentials/${keyId}/rotate`,
      {
        method: 'POST',
        body: { overlapMinutes },
        idempotencyKey: newIdempotencyKey(),
      },
    ),
  revokeCredential: (applicationId: string, keyId: string) =>
    apiRequest<Credential>(
      `${admin}/applications/${applicationId}/credentials/${keyId}/revoke`,
      { method: 'POST', idempotencyKey: newIdempotencyKey() },
    ),
  catalog: (query: CatalogQueryParams = {}, signal?: AbortSignal) =>
    apiRequest<Page<CatalogOperationItem>>(
      withCatalogQuery(`${admin}/catalog`, query, true),
      { signal },
    ),
  catalogTrees: (
    query: Omit<CatalogQueryParams, 'page' | 'size'> = {},
    signal?: AbortSignal,
  ) =>
    apiRequest<CatalogTree[]>(
      withCatalogQuery(`${admin}/catalog/trees`, query, false),
      { signal },
    ),
  catalogExportOperations: (
    query: Omit<CatalogQueryParams, 'page' | 'size'> = {},
    signal?: AbortSignal,
  ) =>
    apiRequest<CatalogExportOperation[]>(
      withCatalogQuery(`${admin}/catalog/export-operations`, query, false),
      { signal },
    ),
  createManualInterfaceGroup: (
    applicationId: string,
    hierarchy: {
      businessCode: string
      businessName: string
      entityCode: string
      entityName: string
      interfaceGroupCode: string
      interfaceGroupName: string
      className?: string
      description?: string
    },
  ) => apiRequest<{ id: string }>(
    `${admin}/applications/${applicationId}/manual-interface-groups`,
    {
      method: 'POST',
      body: hierarchy,
      idempotencyKey: newIdempotencyKey(),
    },
  ),
  createManualOperation: (
    interfaceGroupId: string,
    operation: Record<string, unknown>,
  ) => apiRequest<OperationDetail>(
    `${admin}/interface-groups/${interfaceGroupId}/manual-operations`,
    {
      method: 'POST',
      body: operation,
      idempotencyKey: newIdempotencyKey(),
    },
  ),
  operation: (operationId: string, signal?: AbortSignal) =>
    apiRequest<OperationDetail>(`${admin}/operations/${operationId}`, { signal }),
  updateOperationMetadata: (
    operationId: string,
    body: { summary?: string; tags: string[]; owner?: string },
    trace = createLogicalTrace(),
  ) => apiRequest<GatewayOperationMutationResult>(
    `${admin}/operations/${encodeURIComponent(operationId)}/metadata`,
    {
      method: 'PUT',
      body,
      trace,
      idempotencyKey: newIdempotencyKey(),
    },
  ),
  updateManualDefinition: (
    operationId: string,
    body: Record<string, unknown>,
    trace = createLogicalTrace(),
  ) => apiRequest<GatewayOperationMutationResult>(
    `${admin}/operations/${encodeURIComponent(operationId)}/manual-definition`,
    {
      method: 'PUT',
      body,
      trace,
      idempotencyKey: newIdempotencyKey(),
    },
  ),
  deprecateOperation: (operationId: string, trace = createLogicalTrace()) =>
    apiRequest<GatewayOperationMutationResult>(
      `${admin}/operations/${encodeURIComponent(operationId)}/deprecate`,
      {
        method: 'POST',
        trace,
        idempotencyKey: newIdempotencyKey(),
      },
    ),
  openapiSyncStates: (filters: Partial<Scope> = {}, signal?: AbortSignal) =>
    apiRequest<GatewayOpenApiSyncState[]>(
      withQuery(`${admin}/openapi/sync-states`, filters),
      { signal },
    ),
  operationOpenApi: (operationId: string, signal?: AbortSignal) =>
    apiRequest<GatewayOperationOpenApi>(
      `${admin}/operations/${encodeURIComponent(operationId)}/openapi`,
      { signal },
    ),
  openapiSnapshotDocument: (snapshotId: string, signal?: AbortSignal) =>
    apiRequest<GatewayOpenApiDocument>(
      `${admin}/openapi/snapshots/${encodeURIComponent(snapshotId)}/document`,
      { signal },
    ),
  draft: async (groupId: string, signal?: AbortSignal) =>
    mapDraft(await apiRequest<DraftResponse>(
      `${admin}/yuheng-groups/${groupId}/draft`,
      { signal },
    )),
  saveRoute: (
    groupId: string,
    routeId: string,
    route: {
      operationId: string
      content: Record<string, unknown>
      enabled: boolean
      changeReason: string
    },
    revision: number,
    trace = createLogicalTrace(),
  ) => {
    const idempotencyKey = newIdempotencyKey()
    return apiRequest<DraftMutationResult>(
      `${admin}/yuheng-groups/${groupId}/draft/routes/${routeId}`,
      {
      method: 'PUT',
      body: { ...route, expectedRevision: revision, idempotencyKey },
      trace,
      idempotencyKey,
      },
    )
  },
  savePolicy: (
    groupId: string,
    policyId: string,
    policy: {
      policyType: string
      policyScope: string
      content: Record<string, unknown>
      enabled: boolean
      changeReason: string
    },
    revision: number,
    trace = createLogicalTrace(),
  ) => {
    const idempotencyKey = newIdempotencyKey()
    return apiRequest<DraftMutationResult>(
      `${admin}/yuheng-groups/${encodeURIComponent(groupId)}/draft/policies/${encodeURIComponent(policyId)}`,
      {
        method: 'PUT',
        body: { ...policy, expectedRevision: revision, idempotencyKey },
        trace,
        idempotencyKey,
      },
    )
  },
  deleteRoute: (
    groupId: string,
    routeId: string,
    revision: number,
    changeReason: string,
  ) => {
    const idempotencyKey = newIdempotencyKey()
    return apiRequest<DraftMutationResult>(
      `${admin}/yuheng-groups/${groupId}/draft/routes/${routeId}`,
      {
      method: 'DELETE',
      body: { expectedRevision: revision, changeReason, idempotencyKey },
      idempotencyKey,
      },
    )
  },
  deletePolicy: (
    groupId: string,
    policyId: string,
    revision: number,
    changeReason: string,
  ) => {
    const idempotencyKey = newIdempotencyKey()
    return apiRequest<DraftMutationResult>(
      `${admin}/yuheng-groups/${encodeURIComponent(groupId)}/draft/policies/${encodeURIComponent(policyId)}`,
      {
      method: 'DELETE',
      body: { expectedRevision: revision, changeReason, idempotencyKey },
      idempotencyKey,
      },
    )
  },
  validateDraft: (groupId: string, trace: LogicalTrace | undefined) =>
    apiRequest<ValidationReport>(`${admin}/yuheng-groups/${groupId}/draft/validate`, {
      method: 'POST',
      trace,
    }),
  draftDiff: (groupId: string, signal?: AbortSignal) =>
    apiRequest<GatewayDraftDiff>(`${admin}/yuheng-groups/${groupId}/draft/diff`, {
      signal,
    }),
  releases: async (groupId: string, signal?: AbortSignal) =>
    (await apiRequest<ReleaseResponse[]>(
      `${admin}/yuheng-groups/${groupId}/releases`,
      { signal },
    )).map(mapRelease),
  release: (
    releaseId: string,
    signal?: AbortSignal,
    trace?: LogicalTrace,
  ) =>
    apiRequest<ReleaseResponse>(`${admin}/releases/${releaseId}`, {
      signal,
      trace,
    }).then(mapRelease),
  releaseDiff: (releaseId: string, signal?: AbortSignal) =>
    apiRequest<Record<string, unknown>>(
      `${admin}/releases/${encodeURIComponent(releaseId)}/diff`,
      { signal },
    ),
  publish: (
    groupId: string,
    draftRevision: number,
    changeReason: string,
    trace = createLogicalTrace(),
  ) =>
    apiRequest<ReleaseResponse>(`${admin}/yuheng-groups/${groupId}/releases`, {
      method: 'POST',
      body: { expectedDraftRevision: draftRevision, changeReason },
      trace,
      idempotencyKey: newIdempotencyKey(),
    }).then(mapRelease),
  retryRelease: (releaseId: string, trace = createLogicalTrace()) =>
    apiRequest<ReleaseResponse>(`${admin}/releases/${releaseId}/retry`, {
      method: 'POST',
      body: { reason: 'Retry from Yuheng Admin Web' },
      trace,
      idempotencyKey: newIdempotencyKey(),
    }).then(mapRelease),
  rollback: (
    groupId: string,
    releaseId: string,
    expectedDraftRevision: number,
    reason: string,
    trace = createLogicalTrace(),
  ) =>
    apiRequest<ReleaseResponse>(`${admin}/yuheng-groups/${groupId}/rollback`, {
      method: 'POST',
      body: {
        sourceReleaseId: releaseId,
        expectedDraftRevision,
        changeReason: reason,
      },
      trace,
      idempotencyKey: newIdempotencyKey(),
    }).then(mapRelease),
  traces: (
    scope: Pick<Scope, 'env' | 'namespace'>,
    filters: URLSearchParams,
    signal?: AbortSignal,
  ) =>
    apiRequest<Page<TraceSummary>>(
      withFilters(`${admin}/observability/traces`, scope, filters),
      { signal },
    ),
  audits: (
    scope: Pick<Scope, 'env' | 'namespace'>,
    filters: URLSearchParams,
    signal?: AbortSignal,
  ) => apiRequest<Page<AuditEntry>>(withFilters(`${admin}/audit`, scope, filters), {
      signal,
    }),
  async tianshuMcpCatalog(actor: CatalogActor, group: CatalogGroup, pageNo: number, signal?: AbortSignal) {
    const params = new URLSearchParams({kind: 'MCP', envCode: group.env, namespaceCode: group.namespace,
      pageNo: String(pageNo), pageSize: '20'})
    const page = await readTianshuSi<TianshuMcpPage<TianshuMcpResource>>(actor, `${tianshuSiRoot}?${params}`, signal)
    if (!Array.isArray(page.records) || !Number.isSafeInteger(page.page?.total)) throw invalidSiResponse()
    // The catalog can also return unpublished resources. Only immutable published choices are shown.
    return {...page, records: page.records.filter(value => checkedSiResource(value, group))}
  },
  async tianshuMcpResource(actor: CatalogActor, group: CatalogGroup, resourceId: string, signal?: AbortSignal) {
    if (!isSiId(resourceId)) throw invalidSiResponse()
    const {data} = await readTianshuSi<{data: TianshuMcpResource}>(actor, `${tianshuSiRoot}/${resourceId}`, signal)
    if (!checkedSiResource(data, group) || data.id !== resourceId) throw invalidSiResponse()
    return data
  },
  async tianshuMcpVersions(actor: CatalogActor, resource: TianshuMcpResource, pageNo: number, signal?: AbortSignal) {
    if (!isSiId(resource.id)) throw invalidSiResponse()
    const page = await readTianshuSi<TianshuMcpPage<TianshuMcpVersion>>(actor,
      `${tianshuSiRoot}/${resource.id}/versions?pageNo=${pageNo}&pageSize=20`, signal)
    if (!Array.isArray(page.records) || !Number.isSafeInteger(page.page?.total)
      || page.records.some(value => !isSiId(value?.id) || value.resourceId !== resource.id || value.kind !== 'MCP'
        || value.envCode !== resource.envCode || !isSiId(value.versionNo) || !isDigest(value.digestSha256))) {
      throw invalidSiResponse()
    }
    return page
  },
  async tianshuMcpProtocol(actor: CatalogActor, pin: McpSiServerPin, signal?: AbortSignal): Promise<TianshuMcpProtocol> {
    if (!isSiId(pin.resourceId) || !isSiId(pin.versionNo)) throw invalidSiResponse()
    const {data} = await readTianshuSi<{data: TianshuMcpVersion & {specJson?: string}}>(actor,
      `${tianshuSiRoot}/${pin.resourceId}/versions/${pin.versionNo}`, signal)
    if (data?.id !== pin.versionId || data?.resourceId !== pin.resourceId || data.versionNo !== pin.versionNo
      || data.kind !== 'MCP' || data.envCode !== pin.envCode || data.digestSha256 !== pin.digestSha256 || !data.specJson) {
      throw invalidSiResponse()
    }
    try {
      const spec = JSON.parse(data.specJson) as {protocolVersion?: string; transport?: TianshuMcpProtocol['transport']; endpoint?: string}
      const transport = spec.transport
      const version = spec.protocolVersion
      if (!version || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(version)
        || (transport !== 'STDIO' && transport !== 'SSE' && transport !== 'STREAMABLE_HTTP')) throw invalidSiResponse()
      if (transport === 'STDIO' || !spec.endpoint) return {version, transport}
      const endpoint = new URL(spec.endpoint)
      if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) throw invalidSiResponse()
      // Display the endpoint reference as text. Query values and credentials stay out of diagnostics.
      return {version, transport, endpoint: endpoint.origin + endpoint.pathname}
    } catch {
      throw invalidSiResponse()
    }
  },
  mcpManagedTools: (
    gatewayGroupId: string,
    serverId: string,
    signal?: AbortSignal,
  ) => apiRequest<McpManagedTool[]>(
    `${admin}/mcp/groups/${gatewayGroupId}/managed-tools?${new URLSearchParams({ serverId })}`,
    { signal },
  ),
  updateMcpManagedToolOverride: (
    toolId: string,
    override: McpManagedToolOverrideMutation,
  ) => apiRequest<McpMutationResult>(`${admin}/mcp/managed-tools/${toolId}/override`, {
    method: 'PUT',
    body: override,
    idempotencyKey: newIdempotencyKey(),
  }),
  deleteMcpManagedToolOverride: (
    toolId: string,
    control: {
      gatewayGroupId: string
      expectedRevision: number
      expectedDraftRevision: number
      changeReason: string
    },
  ) => apiRequest<McpMutationResult>(`${admin}/mcp/managed-tools/${toolId}/override`, {
    method: 'DELETE',
    body: control,
    idempotencyKey: newIdempotencyKey(),
  }),
}
