import {workspaceAuth} from '../auth/authTransport'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { gatewayApi, tianshuCatalogReadScope } from './gatewayApi'

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

beforeEach(() => {
  const context = workspaceAuth.yuheng.context
  vi.spyOn(workspaceAuth.yuheng, 'authority').mockReturnValue({
    context, apiBaseUrl: 'https://yuheng-api.example.invalid', resource: 'https://resources.example.invalid/yuheng',
    authorizationHeader: () => 'Bearer fixture', invalidate: () => context.invalidate(),
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('yuheng API response adapters', () => {
  it('loads OpenAPI sync states with encoded scope filters and immutable reads', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse([{
        id: 'sync-1',
        applicationId: 'application-1',
        buildId: 'build-1',
        artifactVersion: '1.0.0',
        openapiGroup: 'orders',
        sourceType: 'OPENAPI31',
        status: 'VALID',
        snapshotId: 'snapshot-1',
        definitionSetId: 'set-1',
        operationCount: 2,
        schemaCount: 1,
        canonicalSha256: 'a'.repeat(64),
        lastErrorCode: null,
        lastErrorMessage: null,
        lastAttemptAt: null,
        lastSuccessAt: '2026-08-26T03:00:00Z',
        nextRetryAt: null,
      }]))
      .mockResolvedValueOnce(jsonResponse({
        operationId: 'operation-1',
        operationKey: 'orders:http:GET:/orders/{id}',
        sourceType: 'OPENAPI31',
        snapshotId: 'snapshot-1',
        openapiVersion: '3.1.0',
        openapiGroup: 'orders',
        path: '/orders/{id}',
        method: 'GET',
        openapiOperationId: 'getOrder',
        requestContentTypes: ['application/json'],
        responseContentTypes: ['application/json'],
        operation: { operationId: 'getOrder' },
        syncedAt: '2026-08-26T03:00:00Z',
      }))
      .mockResolvedValueOnce(jsonResponse({
        snapshotId: 'snapshot-1',
        applicationId: 'application-1',
        buildId: 'build-1',
        openapiVersion: '3.1.0',
        documentSha256: 'b'.repeat(64),
        canonicalSha256: 'a'.repeat(64),
        document: { openapi: '3.1.0' },
        fetchedAt: '2026-08-26T02:59:00Z',
        validatedAt: '2026-08-26T03:00:00Z',
      }))
    vi.stubGlobal('fetch', fetchMock)

    await gatewayApi.openapiSyncStates({
      bizCode: 'retail',
      namespace: 'ops',
      env: 'test',
      appCode: 'orders',
    })
    await gatewayApi.operationOpenApi('operation-1')
    await gatewayApi.openapiSnapshotDocument('snapshot-1')

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://yuheng-api.example.invalid/api/v1/yuheng/admin/openapi/sync-states?bizCode=retail&namespace=ops&env=test&appCode=orders',
    )
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://yuheng-api.example.invalid/api/v1/yuheng/admin/operations/operation-1/openapi',
    )
    expect(fetchMock.mock.calls[2][0]).toBe(
      'https://yuheng-api.example.invalid/api/v1/yuheng/admin/openapi/snapshots/snapshot-1/document',
    )
    expect(fetchMock.mock.calls.every(([, request]) => (request as RequestInit).method === undefined)).toBe(true)
  })

  it('loads the authoritative scope catalog without static filters', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse([])))
    vi.stubGlobal('fetch', fetchMock)

    await gatewayApi.scopes()

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[0][0]).toBe('https://yuheng-api.example.invalid/api/v1/yuheng/admin/scopes')
  })

  it('loads groups across scopes and applications with optional page-local filters', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse([])))
    vi.stubGlobal('fetch', fetchMock)

    await gatewayApi.groups()
    await gatewayApi.applications({ bizCode: 'retail', env: 'prod' })
    await gatewayApi.applications()

    expect(fetchMock.mock.calls[0][0]).toBe('https://yuheng-api.example.invalid/api/v1/yuheng/admin/yuheng-groups')
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://yuheng-api.example.invalid/api/v1/yuheng/admin/applications?bizCode=retail&env=prod',
    )
    expect(fetchMock.mock.calls[2][0]).toBe('https://yuheng-api.example.invalid/api/v1/yuheng/admin/applications')
  })

  it('loads an application detail through the Yuheng application controller path', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      id: 'application-1',
      bizCode: 'retail',
      applicationCode: 'orders',
      displayName: 'Orders',
      env: 'test',
      namespace: 'yuheng',
      ddcMatched: true,
      revision: 4,
    }))
    vi.stubGlobal('fetch', fetchMock)

    await gatewayApi.application('application-1')

    expect(fetchMock.mock.calls[0][0]).toBe('https://yuheng-api.example.invalid/api/v1/yuheng/admin/applications/application-1')
  })

  it('maps draft content and release identities to the view contract', async () => {
    const release = {
      releaseId: 'release-1',
      gatewayGroupId: 'group-1',
      draftRevision: 2,
      status: 'SUCCESS',
      partialApplied: false,
      validationReport: { valid: true, errors: [], warnings: [] },
      structuredDiff: {},
      changeReason: 'publish',
      createdAt: '2026-07-25T08:00:00Z',
      updatedAt: '2026-07-25T08:00:01Z',
      attempts: [],
    }
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        gatewayGroupId: 'group-1',
        revision: 2,
        status: 'EDITING',
        routes: [{
          gatewayGroupId: 'group-1',
          routeId: 'route-1',
          operationId: 'operation-1',
          content: { listener: 'INTERNAL', protocol: 'HTTP' },
          enabled: true,
          updatedAt: '2026-07-25T08:00:00Z',
          updatedBy: 'admin',
        }],
        policies: [{
          gatewayGroupId: 'group-1',
          policyId: 'policy-1',
          policyType: 'RATE_LIMIT',
          policyScope: 'ROUTE',
          content: { permitsPerSecond: 100 },
          enabled: true,
          updatedAt: '2026-07-25T08:00:00Z',
          updatedBy: 'admin',
        }],
        updatedAt: '2026-07-25T08:00:00Z',
      }))
      .mockResolvedValueOnce(jsonResponse([release])))

    const draft = await gatewayApi.draft('group-1')
    const releases = await gatewayApi.releases('group-1')

    expect(draft.routes[0].routeContent).toEqual({
      listener: 'INTERNAL',
      protocol: 'HTTP',
    })
    expect(draft.policies[0].policyContent).toEqual({
      permitsPerSecond: 100,
    })
    expect(releases[0].id).toBe('release-1')
  })

  it('preserves transport overrides and unknown draft extensions exactly', async () => {
    const transportPolicy = {
      profile: 'OPENAI_HTTP',
      transportProtocol: 'HTTP',
      requestBodyMode: 'STREAMING',
      responseMode: 'AUTO_STREAM',
      bodyLogEnabled: false,
      retryEnabled: false,
      futureOption: false,
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      gatewayGroupId: 'group-1',
      revision: 3,
      status: 'EDITING',
      routes: [{
        routeId: 'route-ai',
        operationId: 'operation-ai',
        content: {
          host: 'ai.example.com',
          httpMethod: 'POST',
          pathPattern: '/v1/**',
          accessZones: ['PUBLIC'],
          transportPolicy,
          futureRouteOption: { enabled: false },
        },
        enabled: true,
      }],
      policies: [],
      updatedAt: '2026-07-30T08:00:00Z',
    })))

    const value = await gatewayApi.draft('group-1')

    expect(value.routes[0].routeContent.transportPolicy).toEqual(transportPolicy)
    expect(value.routes[0].routeContent.futureRouteOption).toEqual({ enabled: false })
  })

  it('reads derived tools using the pinned SI resource ID', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]))
    vi.stubGlobal('fetch', fetchMock)
    await gatewayApi.mcpManagedTools('group-1', '9007199254740993')
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://yuheng-api.example.invalid/api/v1/yuheng/admin/mcp/groups/group-1/managed-tools?serverId=9007199254740993',
    )
  })

  it('sends only strict Managed Tool override fields to the override endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      draftRevision: 8,
      resourceId: 'tool-1',
      resourceRevision: 2,
      replayed: false,
    }))
    vi.stubGlobal('fetch', fetchMock)

    await gatewayApi.updateMcpManagedToolOverride('tool-1', {
      gatewayGroupId: 'group-1',
      serverId: 'server-2',
      additionalPermissions: ['order:audit'],
      minimumRiskLevel: 'HIGH',
      enabled: false,
      expectedRevision: 1,
      expectedDraftRevision: 7,
      changeReason: 'harden production access',
    })

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://yuheng-api.example.invalid/api/v1/yuheng/admin/mcp/managed-tools/tool-1/override',
    )
    const request = fetchMock.mock.calls[0][1] as RequestInit
    expect(request.method).toBe('PUT')
    expect(JSON.parse(String(request.body))).toEqual({
      gatewayGroupId: 'group-1',
      serverId: 'server-2',
      additionalPermissions: ['order:audit'],
      minimumRiskLevel: 'HIGH',
      enabled: false,
      expectedRevision: 1,
      expectedDraftRevision: 7,
      changeReason: 'harden production access',
    })
    expect(new Headers(request.headers).has('Idempotency-Key')).toBe(true)
  })

  it('maps catalog lifecycle commands to the existing Admin paths', async () => {
    const operation = { operation: { id: 'op-1' }, definitions: [] }
    const fetchMock = vi.fn().mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'POST') return Promise.resolve(jsonResponse(operation))
      return Promise.resolve(jsonResponse(operation))
    })
    vi.stubGlobal('fetch', fetchMock)

    await gatewayApi.updateOperationMetadata('op-1', {
      summary: 'Orders',
      tags: ['orders'],
      owner: 'xingyuan',
    })
    await gatewayApi.updateManualDefinition('op-1', {
      summary: 'Orders',
      tags: ['orders'],
      requestSchema: {type: 'object'},
      responseSchema: {type: 'object'},
      errorSchema: [],
      attributes: {},
      externalAccessible: true,
    })
    await gatewayApi.deprecateOperation('op-1')

    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      'https://yuheng-api.example.invalid/api/v1/yuheng/admin/operations/op-1/metadata',
      'https://yuheng-api.example.invalid/api/v1/yuheng/admin/operations/op-1/manual-definition',
      'https://yuheng-api.example.invalid/api/v1/yuheng/admin/operations/op-1/deprecate',
    ])
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({
      summary: 'Orders',
      tags: ['orders'],
      owner: 'xingyuan',
    })
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))).not.toHaveProperty('secret')
    expect((fetchMock.mock.calls[2][1] as RequestInit).body).toBeUndefined()
    expect(new Headers((fetchMock.mock.calls[0][1] as RequestInit).headers).has('Idempotency-Key')).toBe(true)
  })

  it('loads the supported release diff endpoint', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({routes: {changed: 1}}))
      .mockResolvedValueOnce(jsonResponse({valid: true, errors: [], warnings: []}))
    vi.stubGlobal('fetch', fetchMock)

    await expect(gatewayApi.releaseDiff('release-1')).resolves.toEqual({routes: {changed: 1}})
    await expect(gatewayApi.validateDraft('group-1', undefined)).resolves.toEqual({valid: true, errors: [], warnings: []})
    expect(fetchMock.mock.calls[0][0]).toBe('https://yuheng-api.example.invalid/api/v1/yuheng/admin/releases/release-1/diff')
    expect(fetchMock.mock.calls[1][0]).toBe('https://yuheng-api.example.invalid/api/v1/yuheng/admin/yuheng-groups/group-1/draft/validate')
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe('POST')
  })
})

describe('Tianshu SI Resource', () => {
  const actor = {issuer: 'https://issuer.example.invalid', tenantId: '1001', subject: 'owner'}
  const group = {env: 'test', namespace: 'ops'}
  const role = workspaceAuth.tianshu
  const identity = {...actor, resource: 'https://resources.example.invalid/tianshu', clientId: 'tianshu-portal', accessExpiresAt: Date.now() + 120000}

  beforeEach(() => {
    vi.spyOn(role, 'identity').mockResolvedValue(identity)
    vi.spyOn(role, 'hasScope').mockImplementation(scope => scope === tianshuCatalogReadScope)
    vi.spyOn(role, 'authority').mockReturnValue({
      context: role.context, apiBaseUrl: 'https://tianshu-api.example.invalid', resource: identity.resource,
      authorizationHeader: () => 'Bearer tianshu-only', invalidate: () => role.context.invalidate(),
    })
  })

  it('keeps the original Java Long lexeme and sends only the matching Resource credential', async () => {
    const body = '{"success":true,"records":[{"id":9007199254740993,"kind":"MCP","envCode":"test","namespaceCode":"ops","bizCode":"store","displayName":"Store","resourceKey":"store","lifecycleStatus":"PUBLISHED"}],"page":{"total":1}}'
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body))
    vi.stubGlobal('fetch', fetcher)
    await expect(gatewayApi.tianshuMcpCatalog(actor, group, 2)).resolves.toMatchObject({records: [{id: '9007199254740993'}]})
    const [url, request] = fetcher.mock.calls[0]!
    expect(url).toBe('https://tianshu-api.example.invalid/api/v1/tianshu/si/resources?kind=MCP&envCode=test&namespaceCode=ops&pageNo=2&pageSize=20')
    expect(new Headers(request?.headers).get('Authorization')).toBe('Bearer tianshu-only')
    expect(new Headers(request?.headers).get('X-Egon-Tianshu-Tenant')).toBe('1001')
    expect(new Headers(request?.headers).has('X-Yuheng-Contract-Version')).toBe(false)
    expect(workspaceAuth.yuheng.authority).not.toHaveBeenCalled()
  })

  it('accepts protocol metadata only for the exact pinned SI version and keeps execution material out of the view', async () => {
    const pin = {resourceId: '101', versionId: '231', versionNo: '9', digestSha256: 'd'.repeat(64),
      bizCode: 'store', envCode: 'test', namespaceCode: 'ops', resourceKey: 'orders'}
    const body = {id: 231, resourceId: 101, versionNo: 9, kind: 'MCP', envCode: 'test', digestSha256: pin.digestSha256,
      specJson: JSON.stringify({protocolVersion: '2025-11-25', transport: 'STREAMABLE_HTTP', endpoint: 'https://mcp.example.invalid/orders?session=fixture',
        headers: {'X-Example': 'omitted'}, credentialRef: 'secret://not-for-display', capabilityFingerprint: 'a'.repeat(64)})}
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({success: true, data: body}))
      .mockResolvedValueOnce(jsonResponse({success: true, data: {...body, id: 232}}))
    vi.stubGlobal('fetch', fetcher)
    await expect(gatewayApi.tianshuMcpProtocol(actor, pin)).resolves.toEqual({
      version: '2025-11-25', transport: 'STREAMABLE_HTTP', endpoint: 'https://mcp.example.invalid/orders',
    })
    await expect(gatewayApi.tianshuMcpProtocol(actor, pin)).rejects.toMatchObject({code: 'TIANSHU_SI_INVALID_RESPONSE'})
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(Array(2).fill('https://tianshu-api.example.invalid/api/v1/tianshu/si/resources/101/versions/9'))
  })

  it('rejects a mismatched signed-in actor before a catalog request', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    await expect(gatewayApi.tianshuMcpCatalog({...actor, tenantId: '2002'}, group, 1)).rejects.toMatchObject({status: 403})
    await expect(gatewayApi.tianshuMcpResource({...actor, subject: 'different-user'}, group, '10')).rejects.toMatchObject({status: 403})
    expect(fetcher).not.toHaveBeenCalled()
  })
})
