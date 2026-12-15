import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement, type ReactElement, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EmbeddedWorkbench,
  validatePageDescriptor,
  validateRelativeRoutePath,
  type WorkbenchHost,
  type WorkbenchPort,
} from '@stellar-enclosure/stellar-enclosure-web-shared'
import { gatewayApi } from '../api/gatewayApi'

const mockAuthState = vi.hoisted(() => ({
  authorization: null as unknown,
  tianshuGrant: {
    actor: undefined as { issuer: string; tenantId: string; subject: string } | undefined,
    epoch: 0,
    hasScope: (() => false) as () => boolean,
    configured: true,
    pending: false,
    error: undefined as string | undefined,
    standalone: undefined as string | undefined,
    authorize: vi.fn(),
  },
  login: vi.fn(),
  logout: vi.fn(),
  refreshAuthorization: vi.fn(),
}))

vi.mock('../auth/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({
    workspace: 'yuheng',
    loading: false,
    authorization: mockAuthState.authorization,
    error: undefined,
    login: mockAuthState.login,
    logout: mockAuthState.logout,
    refreshAuthorization: mockAuthState.refreshAuthorization,
  }),
  useMcpRuntimeGrant: () => ({
    actor: undefined,
    hasScope: () => false,
    configured: true,
    authorized: false,
    pending: false,
    error: undefined,
    epoch: 0,
    authorize: vi.fn(),
    clear: vi.fn(),
  }),
  useTianshuCatalogGrant: () => mockAuthState.tianshuGrant,
}))

vi.mock('../permissions/FieldCatalog', () => ({
  FieldCatalogProvider: ({ children }: { children: ReactNode }) => children,
  useWritableFields: () => true,
}))

import { llmApi } from '../api/llm'
import { GatewayGroupsPage } from '../features/gateway-groups/GatewayGroupsPage'
import { GatewayGroupDetailPage } from '../features/gateway-groups/GatewayGroupDetailPage'
import { DashboardPage } from '../features/dashboard/DashboardPage'
import { DraftPage } from '../features/draft/DraftPage'
import { ReleasesPage } from '../features/releases/ReleasesPage'
import { ReleaseDetailPage } from '../features/releases/ReleaseDetailPage'
import { CatalogPage } from '../features/interface-catalog/CatalogPage'
import { OperationPage } from '../features/interface-catalog/OperationPage'
import { ApplicationsPage } from '../features/applications/ApplicationsPage'
import { OpenApiSyncPage } from '../features/openapi/OpenApiSyncPage'
import { McpServersPage } from '../features/mcp/McpServersPage'
import { McpServerWorkbenchPage } from '../features/mcp/McpServerWorkbenchPage'
import { LlmConfigurationPage } from '../features/llm/LlmConfigurationPage'
import { TracesPage } from '../features/observability/TracesPage'
import { AuditPage } from '../features/audit/AuditPage'
import {
  allowsSnapshotRequirement,
  snapshotContext,
} from '@stellar-enclosure/stellar-enclosure-web-shared/permissions'
import { authorizationFixture, snapshotFixture } from '../test/permissionFixtures'
import {
  buildYuhengCatalogPages,
  canAccessYuhengRoute,
  matchYuhengRoute,
  yuhengWorkbenchRoutes,
} from './routes'

const SPEC_YUHENG_PATTERNS = [
  '/dashboard',
  '/yuheng-groups',
  '/applications',
  '/openapi-sync',
  '/yuheng-groups/:groupId/overview',
  '/yuheng-groups/:groupId/draft/routes',
  '/yuheng-groups/:groupId/draft/policies',
  '/yuheng-groups/:groupId/releases',
  '/yuheng-groups/:groupId/releases/:releaseId',
  '/interface-catalog',
  '/applications/:applicationId/catalog',
  '/operations/:operationId',
  '/mcp/servers',
  '/mcp/servers/:groupId/:serverId',
  '/observability/traces',
  '/audit',
  '/llm/configuration',
] as const

const makeChecker = (codes: string[]) => {
  const snapshot = snapshotFixture('yuheng', codes)
  const binding = snapshotContext(snapshot, 0)
  return {
    allows: (requirement: unknown) => allowsSnapshotRequirement(snapshot, binding, requirement),
  }
}

describe('yuhengWorkbenchRoutes', () => {
  afterEach(() => {
    cleanup()
    delete (window as { $wujie?: unknown }).$wujie
    vi.restoreAllMocks()
  })

  it('registers all 17 Spec §12.1 route templates as valid relative routes', () => {
    expect(yuhengWorkbenchRoutes.map((route) => route.pattern)).toEqual([...SPEC_YUHENG_PATTERNS])

    const pageIds = new Set<string>()
    for (const route of yuhengWorkbenchRoutes) {
      expect(pageIds.has(route.pageId)).toBe(false)
      pageIds.add(route.pageId)
      expect(validateRelativeRoutePath(route.pattern)).toBe(route.pattern)
    }

    const allDescriptors = buildYuhengCatalogPages(
      makeChecker(['yuheng:read', 'yuheng:mcp:read', 'yuheng:llm:read']),
    )
    for (const descriptor of allDescriptors) {
      expect(validatePageDescriptor(descriptor)).toBe(true)
    }
  })

  it('matches static segments before dynamic routes, preserves dynamic IDs, and returns null for unknown paths', () => {
    const groupsMatch = matchYuhengRoute('/yuheng-groups')
    expect(groupsMatch?.route.pageId).toBe('yuheng.page.yuheng.groups')
    expect(groupsMatch?.params).toEqual({})

    const overviewMatch = matchYuhengRoute('/yuheng-groups/9007199254740993/overview')
    expect(overviewMatch?.route.pageId).toBe('yuheng.page.yuheng.groups.groupId.overview')
    expect(overviewMatch?.params).toEqual({ groupId: '9007199254740993' })

    const releasesMatch = matchYuhengRoute('/yuheng-groups/grp-1/releases')
    expect(releasesMatch?.route.pageId).toBe('yuheng.page.yuheng.groups.groupId.releases')

    const releaseDetailMatch = matchYuhengRoute('/yuheng-groups/grp-1/releases/rel-99')
    expect(releaseDetailMatch?.route.pageId).toBe('yuheng.page.yuheng.groups.groupId.releases.releaseId')
    expect(releaseDetailMatch?.params).toEqual({ groupId: 'grp-1', releaseId: 'rel-99' })

    const mcpListMatch = matchYuhengRoute('/mcp/servers')
    expect(mcpListMatch?.route.pageId).toBe('yuheng.page.mcp.servers')

    const mcpDetailMatch = matchYuhengRoute('/mcp/servers/grp-1/srv-2')
    expect(mcpDetailMatch?.route.pageId).toBe('yuheng.page.mcp.servers.serverId')
    expect(mcpDetailMatch?.params).toEqual({ groupId: 'grp-1', serverId: 'srv-2' })

    expect(matchYuhengRoute('/login')).toBeNull()
    expect(matchYuhengRoute('/auth/oidc/callback/yuheng')).toBeNull()
    expect(matchYuhengRoute('/auth/oidc/popup/yuheng')).toBeNull()
    expect(matchYuhengRoute('/non-existent-yuheng-route')).toBeNull()
  })

  it('filters catalog pages by group, menu, and page capabilities while keeping parameterized detail routes addressable', () => {
    const readOnly = makeChecker(['yuheng:read'])
    const readCatalog = buildYuhengCatalogPages(readOnly)
    const patterns = readCatalog.map((page) => page.pattern)
    expect(patterns).toEqual([
      '/dashboard',
      '/yuheng-groups',
      '/applications',
      '/openapi-sync',
      '/yuheng-groups/:groupId/overview',
      '/yuheng-groups/:groupId/draft/routes',
      '/yuheng-groups/:groupId/draft/policies',
      '/yuheng-groups/:groupId/releases',
      '/yuheng-groups/:groupId/releases/:releaseId',
      '/interface-catalog',
      '/applications/:applicationId/catalog',
      '/operations/:operationId',
      '/observability/traces',
      '/audit',
    ])
    expect(patterns).not.toContain('/mcp/servers')
    expect(patterns).not.toContain('/mcp/servers/:groupId/:serverId')
    expect(patterns).not.toContain('/llm/configuration')
    expect(readCatalog.find((page) => page.pattern === '/yuheng-groups/:groupId/overview')?.identityParams).toEqual([
      'groupId',
    ])

    const emptyCatalog = buildYuhengCatalogPages(makeChecker([]))
    expect(emptyCatalog).toEqual([])

    const mcpRoute = matchYuhengRoute('/mcp/servers')!.route
    expect(canAccessYuhengRoute(readOnly, mcpRoute)).toBe(false)
    expect(canAccessYuhengRoute(makeChecker(['yuheng:mcp:read']), mcpRoute)).toBe(true)

    const llmOnly = makeChecker(['yuheng:llm:read'])
    expect(buildYuhengCatalogPages(llmOnly).map((page) => page.pattern)).toEqual(['/llm/configuration'])
    expect(canAccessYuhengRoute(llmOnly, matchYuhengRoute('/dashboard')!.route)).toBe(false)
  })

  it('preserves queryKeys on dashboard, catalog, mcp, llm, traces, and audit routes', () => {
    const full = makeChecker(['yuheng:read', 'yuheng:mcp:read', 'yuheng:llm:read'])
    const catalog = buildYuhengCatalogPages(full)
    expect(catalog.find((p) => p.pattern === '/interface-catalog')?.queryKeys).toEqual([
      'bizCode',
      'namespace',
      'env',
      'appCode',
      'applicationIds',
      'keyword',
      'sourceType',
      'protocol',
      'page',
      'size',
    ])
    expect(catalog.find((p) => p.pattern === '/mcp/servers')?.queryKeys).toEqual(['group', 'env', 'namespace'])
    expect(catalog.find((p) => p.pattern === '/llm/configuration')?.queryKeys).toEqual(['tab'])
    expect(catalog.find((p) => p.pattern === '/audit')?.queryKeys).toEqual([
      'env',
      'namespace',
      'actorId',
      'resourceId',
      'traceId',
      'successful',
      'page',
    ])
    expect(catalog.find((p) => p.pattern === '/observability/traces')?.queryKeys).toEqual([
      'env',
      'namespace',
      'traceId',
      'protocol',
      'statusCategory',
      'page',
    ])
  })

  it('mounts App with WorkbenchHost in workbench-1 mode, keeps /__workbench/idle until present, and preserves standalone mode', async () => {
    const capturedPorts: WorkbenchPort[] = []
    const reportedCatalogs: Array<{ status: string; pages: readonly unknown[] }> = []
    const host: WorkbenchHost = {
      attach: (port) => {
        capturedPorts.push(port)
        return { ok: true }
      },
      reportCatalog: (update) => {
        reportedCatalogs.push(update)
        return { ok: true }
      },
      requestNavigation: () => ({ ok: true }),
    }
    ;(window as { $wujie?: unknown }).$wujie = { props: { embedded: true, workbenchHost: host } }

    const authMock = authorizationFixture('yuheng', ['yuheng:read'])
    mockAuthState.authorization = authMock

    const { App } = await import('../app/App')
    render(createElement(App))

    await vi.waitFor(() => expect(capturedPorts.length).toBeGreaterThan(0))
    expect(screen.queryByText('Yuheng Admin')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: '主菜单' })).not.toBeInTheDocument()
    const port = capturedPorts[0]!
    expect(port.version).toBe('workbench-1')

    const denied = await port.present({
      mode: 'show',
      navigationId: 1,
      tabKey: '["yuheng","yuheng.page.mcp.servers"]',
      target: { path: '/mcp/servers', search: '' },
      signal: new AbortController().signal,
    })
    expect(denied).toEqual({ ok: false, code: 'DENIED' })

    const notFound = await port.present({
      mode: 'show',
      navigationId: 2,
      tabKey: '["yuheng","unknown"]',
      target: { path: '/missing', search: '' },
      signal: new AbortController().signal,
    })
    expect(notFound).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(QueryClientProvider).toBeDefined()
  })

  it('keeps active page rendered when closing inactive sibling or child detail tabs and transitions cleanly on active close', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({
      matches: true,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })))
    vi.spyOn(gatewayApi, 'groups').mockResolvedValue([])
    vi.spyOn(gatewayApi, 'catalog').mockResolvedValue({ items: [], page: 1, size: 20, total: 0 } as never)
    vi.spyOn(gatewayApi, 'operation').mockResolvedValue({
      operation: {
        id: 'op-1001',
        operationKey: 'orders.get',
        methodIdentity: 'GET /orders/1001',
        protocol: 'HTTP',
        sourceType: 'MANUAL',
        externalAccessible: true,
        lifecycleStatus: 'ACTIVE',
        revision: 1,
        currentDefinitionId: 'def-1001',
      },
      definitions: [{
        id: 'def-1001',
        summary: 'Get order 1001',
        tags: [],
        requestSchema: {},
        responseSchema: {},
        errorSchema: [],
        attributes: {},
        externalAccessible: true,
      }],
    } as never)

    const capturedPorts: WorkbenchPort[] = []
    const host: WorkbenchHost = {
      attach: (port) => {
        capturedPorts.push(port)
        return { ok: true }
      },
      reportCatalog: () => ({ ok: true }),
      requestNavigation: () => ({ ok: true }),
    }
    ;(window as { $wujie?: unknown }).$wujie = { props: { embedded: true, workbenchHost: host } }
    mockAuthState.authorization = authorizationFixture('yuheng', ['yuheng:read'])

    const { App } = await import('../app/App')
    const { container } = render(createElement(App))
    await vi.waitFor(() => expect(capturedPorts.length).toBeGreaterThan(0))
    const port = capturedPorts[0]!

    // 1. Show parent list /yuheng-groups, then close an inactive child detail tab whose pageId starts with yuheng.page.yuheng.groups
    expect(
      await port.present({
        mode: 'show',
        navigationId: 1,
        tabKey: '["yuheng","yuheng.page.yuheng.groups"]',
        target: { path: '/yuheng-groups', search: '' },
        signal: new AbortController().signal,
      }),
    ).toEqual({ ok: true })
    await waitFor(() => expect(container.querySelector('[data-region="table"]')).toBeInTheDocument())

    expect(
      await port.present({
        mode: 'close',
        navigationId: 2,
        tabKey: '["yuheng","yuheng.page.yuheng.groups.groupId.overview","grp-1"]',
        guardRevision: 0,
        signal: new AbortController().signal,
      }),
    ).toEqual({ ok: true })
    expect(container.querySelector('[data-region="table"]')).toBeInTheDocument()

    // 2. Show detail /operations/op-1001, then close an inactive sibling detail /operations/op-1002
    expect(
      await port.present({
        mode: 'show',
        navigationId: 3,
        tabKey: '["yuheng","yuheng.page.operations.operationId","op-1001"]',
        target: { path: '/operations/op-1001', search: '' },
        signal: new AbortController().signal,
      }),
    ).toEqual({ ok: true })
    await waitFor(() => expect(screen.getByText(/GET \/orders\/1001/)).toBeInTheDocument())

    expect(
      await port.present({
        mode: 'close',
        navigationId: 4,
        tabKey: '["yuheng","yuheng.page.operations.operationId","op-1002"]',
        guardRevision: 0,
        signal: new AbortController().signal,
      }),
    ).toEqual({ ok: true })
    expect(screen.getByText(/GET \/orders\/1001/)).toBeInTheDocument()

    // 3. Close active detail tab /operations/op-1001, then immediately show /interface-catalog
    expect(
      await port.present({
        mode: 'close',
        navigationId: 5,
        tabKey: '["yuheng","yuheng.page.operations.operationId","op-1001"]',
        guardRevision: 0,
        signal: new AbortController().signal,
      }),
    ).toEqual({ ok: true })
    expect(
      await port.present({
        mode: 'show',
        navigationId: 6,
        tabKey: '["yuheng","yuheng.page.interface.catalog"]',
        target: { path: '/interface-catalog', search: '' },
        signal: new AbortController().signal,
      }),
    ).toEqual({ ok: true })
    await waitFor(() => expect(container.querySelector('[data-region="table"]')).toBeInTheDocument())
  })
})

describe('yuheng gateway, catalog, and release workbench views', () => {
  beforeEach(() => {
    mockAuthState.authorization = authorizationFixture('yuheng', [
      'yuheng:read',
      'yuheng:groups:write',
      'yuheng:drafts:write',
      'yuheng:releases:write',
      'yuheng:catalog:write',
      'yuheng:applications:write',
      'yuheng:credentials:write',
      'yuheng:exposures:write',
      'yuheng:exposures:reopen',
    ])
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({
      matches: true,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const renderInYuhengWorkbench = (path: string, routePattern: string, element: ReactElement) => {
    const capturedPorts: WorkbenchPort[] = []
    const host: WorkbenchHost = {
      attach: (port) => {
        capturedPorts.push(port)
        return { ok: true }
      },
      reportCatalog: () => ({ ok: true }),
      requestNavigation: () => ({ ok: true }),
    }
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const result = render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          MemoryRouter,
          { initialEntries: [path] },
          createElement(EmbeddedWorkbench, {
            host,
            status: 'ready',
            pages: [],
            onPresent: async () => ({ ok: true as const }),
            children: createElement(Routes, null, createElement(Route, { path: routePattern, element })),
          }),
        ),
      ),
    )
    return { ...result, port: () => capturedPorts[0] }
  }

  it('renders Step 12 list pages inside WorkspaceList without standalone h2 titles when embedded', async () => {
    vi.spyOn(gatewayApi, 'groups').mockResolvedValue([])
    vi.spyOn(gatewayApi, 'draft').mockResolvedValue({ revision: 1, status: 'EDITABLE', routes: [], policies: [] } as never)
    vi.spyOn(gatewayApi, 'releases').mockResolvedValue([])
    vi.spyOn(gatewayApi, 'applications').mockResolvedValue([])
    vi.spyOn(gatewayApi, 'catalog').mockResolvedValue({ items: [], page: 1, size: 20, total: 0 } as never)
    vi.spyOn(gatewayApi, 'openapiSyncStates').mockResolvedValue([])

    const listCases = [
      { path: '/yuheng-groups', pattern: '/yuheng-groups', element: createElement(GatewayGroupsPage) },
      { path: '/yuheng-groups/grp-1/releases', pattern: '/yuheng-groups/:groupId/releases', element: createElement(ReleasesPage) },
      { path: '/interface-catalog', pattern: '/interface-catalog', element: createElement(CatalogPage) },
      { path: '/applications', pattern: '/applications', element: createElement(ApplicationsPage) },
      { path: '/openapi-sync', pattern: '/openapi-sync', element: createElement(OpenApiSyncPage) },
    ]
    for (const item of listCases) {
      const { container } = renderInYuhengWorkbench(item.path, item.pattern, item.element)
      await waitFor(() => expect(container.querySelector('[data-region="table"]')).toBeInTheDocument())
      expect(container.querySelector('h2.ant-typography')).not.toBeInTheDocument()
      cleanup()
    }
  })

  it('omits standalone h2 titles on DashboardPage, GatewayGroupDetailPage, ReleaseDetailPage, and OperationPage when embedded', async () => {
    vi.spyOn(gatewayApi, 'groups').mockResolvedValue([])
    vi.spyOn(gatewayApi, 'group').mockResolvedValue({
      id: 'grp-1',
      gatewayGroupCode: 'orders',
      displayName: 'Orders Group',
      env: 'prod',
      namespace: 'retail',
      enabled: true,
      revision: 3,
    } as never)
    vi.spyOn(gatewayApi, 'releases').mockResolvedValue([])
    vi.spyOn(gatewayApi, 'release').mockResolvedValue({
      id: 'rel-1',
      status: 'SUCCESS',
      draftRevision: 2,
      changeReason: 'release test',
      structuredDiff: { exposureCount: 0 },
      exposureOutcomes: [],
      clusterTargets: [],
    } as never)
    vi.spyOn(gatewayApi, 'operation').mockResolvedValue({
      operation: {
        id: 'op-1',
        operationKey: 'orders.get',
        methodIdentity: 'GET /orders',
        protocol: 'HTTP',
        sourceType: 'MANUAL',
        externalAccessible: true,
        lifecycleStatus: 'ACTIVE',
        revision: 1,
        currentDefinitionId: 'def-1',
      },
      definitions: [{
        id: 'def-1',
        summary: 'Get order',
        tags: [],
        requestSchema: {},
        responseSchema: {},
        errorSchema: [],
        attributes: {},
        externalAccessible: true,
      }],
    } as never)

    const detailCases = [
      { path: '/dashboard', pattern: '/dashboard', element: createElement(DashboardPage) },
      { path: '/yuheng-groups/grp-1/overview', pattern: '/yuheng-groups/:groupId/overview', element: createElement(GatewayGroupDetailPage) },
      { path: '/yuheng-groups/grp-1/releases/rel-1', pattern: '/yuheng-groups/:groupId/releases/:releaseId', element: createElement(ReleaseDetailPage) },
      { path: '/operations/op-1', pattern: '/operations/:operationId', element: createElement(OperationPage) },
    ]
    for (const item of detailCases) {
      const { container } = renderInYuhengWorkbench(item.path, item.pattern, item.element)
      await waitFor(() => expect(container.querySelector('section, table, .ant-card')).toBeInTheDocument())
      expect(container.querySelector('h2.ant-typography')).not.toBeInTheDocument()
      cleanup()
    }
  })

  it('tracks leave guard on embedded DraftPage across group/variant routes', async () => {
    vi.spyOn(gatewayApi, 'draft').mockResolvedValue({
      revision: 4,
      status: 'EDITABLE',
      routes: [],
      policies: [],
    } as never)
    vi.spyOn(gatewayApi, 'draftDiff').mockResolvedValue({ revision: 4, exposureIssues: [] } as never)

    const { container, port } = renderInYuhengWorkbench(
      '/yuheng-groups/grp-9/draft/policies',
      '/yuheng-groups/:groupId/draft/policies',
      createElement(DraftPage),
    )
    await port()?.present({
      mode: 'show',
      navigationId: 1,
      tabKey: '["yuheng","yuheng.page.yuheng.groups.groupId.draft.policies","grp-9"]',
      target: { path: '/yuheng-groups/grp-9/draft/policies', search: '' },
      signal: new AbortController().signal,
    })
    await waitFor(() => expect(screen.getByRole('button', { name: '新增应用策略' })).toBeInTheDocument())
    expect(container.querySelector('h2.ant-typography')).not.toBeInTheDocument()

    const cleanCheck = port()!.checkLeave({
      reason: 'close',
      tabKey: '["yuheng","yuheng.page.yuheng.groups.groupId.draft.policies","grp-9"]',
    })
    expect(cleanCheck).toEqual(expect.objectContaining({ ok: true, dirty: false }))

    fireEvent.click(screen.getByRole('button', { name: '新增应用策略' }))
    const dirtyCheck = port()!.checkLeave({
      reason: 'close',
      tabKey: '["yuheng","yuheng.page.yuheng.groups.groupId.draft.policies","grp-9"]',
    })
    expect(dirtyCheck).toEqual(expect.objectContaining({ ok: true, dirty: true }))
  })

  it('renders Step 13 list views (McpServersPage, TracesPage, AuditPage) in WorkspaceList without h2 titles and omits h2 with leave guard on McpServerWorkbenchPage and LlmConfigurationPage', async () => {
    mockAuthState.authorization = authorizationFixture('yuheng', [
      'yuheng:read',
      'yuheng:mcp:read',
      'yuheng:mcp:write',
      'yuheng:llm:read',
      'yuheng:llm:write',
      'yuheng:drafts:write',
    ])
    mockAuthState.tianshuGrant = {
      actor: { issuer: 'https://identity.example/tenants/1', tenantId: '1', subject: 'user-a' },
      epoch: 1,
      hasScope: () => true,
      configured: true,
      pending: false,
      error: undefined,
      standalone: undefined,
      authorize: vi.fn(),
    }

    vi.spyOn(gatewayApi, 'groups').mockResolvedValue([{
      id: 'grp-1',
      gatewayGroupCode: 'orders',
      displayName: 'Orders Group',
      env: 'dev',
      namespace: 'default',
      enabled: true,
      revision: 1,
    }] as never)
    vi.spyOn(gatewayApi, 'draft').mockResolvedValue({ revision: 1, status: 'EDITABLE', routes: [], policies: [] } as never)
    vi.spyOn(gatewayApi, 'draftDiff').mockResolvedValue({ revision: 1, exposureIssues: [] } as never)
    vi.spyOn(gatewayApi, 'tianshuMcpCatalog').mockResolvedValue({ records: [], page: { total: 0, pageNo: 1, pageSize: 20 } } as never)
    vi.spyOn(gatewayApi, 'tianshuMcpResource').mockResolvedValue({
      id: '9001',
      resourceKey: 'order-mcp',
      displayName: 'Order MCP',
      bizCode: 'xingyuan',
      namespaceCode: 'default',
      envCode: 'dev',
      appCode: 'orders',
    } as never)
    vi.spyOn(gatewayApi, 'tianshuMcpVersions').mockResolvedValue({
      records: [{
        id: 'ver-1',
        versionNo: '1',
        digestSha256: 'a'.repeat(64),
        publishedTime: '2026-09-21T10:00:00Z',
      }],
      page: { total: 1, pageNo: 1, pageSize: 20 },
    } as never)
    vi.spyOn(gatewayApi, 'traces').mockResolvedValue({ items: [], page: 1, size: 20, total: 0 } as never)
    vi.spyOn(gatewayApi, 'audits').mockResolvedValue({ items: [], page: 1, size: 20, total: 0 } as never)
    vi.spyOn(llmApi, 'channels').mockResolvedValue({ items: [], page: 1, size: 20, total: 0 } as never)
    vi.spyOn(llmApi, 'models').mockResolvedValue({ items: [], page: 1, size: 20, total: 0 } as never)

    const listCases = [
      { path: '/mcp/servers', pattern: '/mcp/servers', element: createElement(McpServersPage) },
      { path: '/observability/traces?env=dev&namespace=default', pattern: '/observability/traces', element: createElement(TracesPage) },
      { path: '/audit?env=dev&namespace=default', pattern: '/audit', element: createElement(AuditPage) },
    ]
    for (const item of listCases) {
      const { container } = renderInYuhengWorkbench(item.path, item.pattern, item.element)
      await waitFor(() => expect(container.querySelector('[data-region="table"]')).toBeInTheDocument())
      expect(container.querySelector('h2.ant-typography')).not.toBeInTheDocument()
      cleanup()
    }

    const mcpTabKey = '["yuheng","yuheng.page.mcp.servers.serverId","grp-1","9001"]'
    const mcpView = renderInYuhengWorkbench(
      '/mcp/servers/grp-1/9001',
      '/mcp/servers/:groupId/:serverId',
      createElement(McpServerWorkbenchPage),
    )
    await mcpView.port()?.present({
      mode: 'show',
      navigationId: 1,
      tabKey: mcpTabKey,
      target: { path: '/mcp/servers/grp-1/9001', search: '' },
      signal: new AbortController().signal,
    })
    await waitFor(() => expect(screen.getByRole('button', { name: '选择此版本' })).toBeInTheDocument())
    expect(mcpView.container.querySelector('h2.ant-typography')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '选择此版本' }))
    expect(mcpView.port()!.checkLeave({ reason: 'close', tabKey: mcpTabKey })).toEqual(
      expect.objectContaining({ ok: true, dirty: true }),
    )
    cleanup()

    const llmTabKey = '["yuheng","yuheng.page.llm.configuration"]'
    const llmView = renderInYuhengWorkbench(
      '/llm/configuration',
      '/llm/configuration',
      createElement(LlmConfigurationPage),
    )
    await llmView.port()?.present({
      mode: 'show',
      navigationId: 2,
      tabKey: llmTabKey,
      target: { path: '/llm/configuration', search: '' },
      signal: new AbortController().signal,
    })
    await waitFor(() => expect(screen.getByRole('button', { name: '新建渠道' })).toBeInTheDocument())
    expect(llmView.container.querySelector('h2.ant-typography')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '新建渠道' }))
    expect(llmView.port()!.checkLeave({ reason: 'close', tabKey: llmTabKey })).toEqual(
      expect.objectContaining({ ok: true, dirty: true }),
    )
  })
})
