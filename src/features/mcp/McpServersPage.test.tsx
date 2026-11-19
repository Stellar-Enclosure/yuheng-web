import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { McpServersPage } from './McpServersPage'

const mocks = vi.hoisted(() => ({
  groups: vi.fn(), draft: vi.fn(), mcpServers: vi.fn(), catalog: vi.fn(),
  actor: { issuer: 'https://issuer.example.invalid', subject: 'user-1', tenantId: '1001' },
  authorized: false,
}))
vi.mock('../../api/gatewayApi', () => ({
  tianshuCatalogReadScope: 'tianshu:read',
  gatewayApi: { groups: mocks.groups, draft: mocks.draft, mcpServers: mocks.mcpServers, tianshuMcpCatalog: mocks.catalog },
}))
vi.mock('../../auth/AuthContext', () => ({
  useTianshuCatalogGrant: () => ({ actor: mocks.actor, epoch: 2, hasScope: () => mocks.authorized, configured: true }),
}))
vi.mock('../../auth/authTransport', () => ({ tianshuConsoleLink: () => undefined }))
vi.mock('../../permissions/FieldCatalog', () => ({ useWritableFields: () => true }))
vi.mock('../../app/capabilities', () => ({ useCapability: () => true }))
vi.mock('../../hooks/useGatewayScopeBindings', () => ({
  useGatewayScopeBindings: () => ({ data: [], isLoading: false, error: null, refetch: vi.fn() }),
}))

const digest = 'a'.repeat(64)
const pinnedId = '9007199254740993'
const binding = {
  resourceId: pinnedId, versionId: '9007199254740994', versionNo: '3', digestSha256: digest,
  bizCode: 'retail', namespaceCode: 'ops', envCode: 'local', ownerAppCode: 'order', resourceKey: 'order-mcp',
}
const group = { id: 'group-1', gatewayGroupCode: 'local', displayName: 'Retail Local', env: 'local', namespace: 'ops' }
const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/mcp/servers']}><McpServersPage /></MemoryRouter>
  </QueryClientProvider>,
)

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  mocks.authorized = false
  mocks.groups.mockReset().mockResolvedValue([group])
  mocks.draft.mockReset().mockResolvedValue({ revision: 7, policies: [
    { policyId: 'mapping', policyType: 'MCP_API_MAPPING', policyScope: 'OPERATION', enabled: true,
      policyContent: { siServer: binding, sourceOperation: { operationId: '45', operationKey: 'order.find', definitionDigest: digest },
        additionalPermissions: [], disabled: false } },
  ] })
  mocks.mcpServers.mockReset().mockResolvedValue([])
  mocks.catalog.mockReset().mockResolvedValue({
    records: [{ id: '400', displayName: 'Inventory SI', resourceKey: 'inventory-mcp', appCode: 'order', currentVersionNo: '9' }],
    page: { total: 1 },
  })
})

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('McpServersPage', () => {
  it('retains the pinned version with its exact public ID and keeps native definition writes out of Yuheng', async () => {
    renderPage()
    expect(await screen.findByText('order-mcp')).toBeVisible()
    expect(screen.getByText(digest)).toBeVisible()
    expect(screen.getByRole('link', { name: '工作台' })).toHaveAttribute('href', `/mcp/servers/group-1/${pinnedId}`)
    expect(screen.queryByRole('button', { name: '新增 Server' })).not.toBeInTheDocument()
    expect(mocks.mcpServers).not.toHaveBeenCalled()
    expect(mocks.catalog).not.toHaveBeenCalled()
  })

  it('lists additional SI resources only with an independent catalog grant', async () => {
    mocks.authorized = true
    renderPage()
    expect(await screen.findByText('Inventory SI')).toBeVisible()
    expect(mocks.catalog).toHaveBeenCalledWith(mocks.actor, group, 1, expect.any(AbortSignal))
    expect(screen.getByRole('link', { name: '选择版本' })).toHaveAttribute('href', '/mcp/servers/group-1/400')
  })
})
