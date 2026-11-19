import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { McpServerWorkbenchPage } from './McpServerWorkbenchPage'

const mocks = vi.hoisted(() => ({ groups: vi.fn(), draft: vi.fn(), resource: vi.fn(), versions: vi.fn(), legacyServer: vi.fn(), operation: vi.fn(), savePolicy: vi.fn() }))
vi.mock('../../api/gatewayApi', () => ({ tianshuCatalogReadScope: 'tianshu:read', gatewayApi: {
  groups: mocks.groups, draft: mocks.draft, tianshuMcpResource: mocks.resource, tianshuMcpVersions: mocks.versions,
  mcpServer: mocks.legacyServer, operation: mocks.operation, savePolicy: mocks.savePolicy,
} }))
vi.mock('../../auth/AuthContext', () => ({ useTianshuCatalogGrant: () => ({
  actor: {issuer: 'https://issuer.example.invalid', tenantId: '1001', subject: 'user-1'}, epoch: 1, hasScope: () => true,
}) }))
vi.mock('../../auth/authTransport', () => ({
  tianshuConsoleLink: (id: string) => `https://tianshu.example.invalid/si/resources/${id}`,
  workspaceAuth: {tianshu: { hasScope: () => true,
    context: {capture: () => ({signal: new AbortController().signal, assertCurrent: () => {}})},
  }},
}))
vi.mock('../../permissions/FieldCatalog', () => ({ useWritableFields: () => true }))
vi.mock('../../app/capabilities', () => ({ useCapability: () => true }))
vi.mock('./McpToolsPanel', () => ({ McpToolsPanel: () => <div>Derived Tools</div> }))
vi.mock('./McpTasksPanel', () => ({ McpTasksPanel: () => <div>Execution Tasks</div> }))
vi.mock('./McpApprovalPanel', () => ({ McpApprovalPanel: () => <div>Execution Approvals</div> }))

const resourceId = '231'
const group = {id: 'group-1', displayName: 'Retail Ops', namespace: 'ops', env: 'test'}
const digest = 'c'.repeat(64)
const pin = { resourceId, versionId: '9007199254740993', versionNo: '3', digestSha256: digest,
  namespaceCode: 'ops', envCode: 'test', bizCode: 'retail', ownerAppCode: 'order', resourceKey: 'order-mcp' }
const setup = (url = `/mcp/servers/group-1/${resourceId}`) => render(
  <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
    <MemoryRouter initialEntries={[url]}><Routes>
      <Route path="/mcp/servers/:groupId/:serverId" element={<McpServerWorkbenchPage />} />
    </Routes></MemoryRouter>
  </QueryClientProvider>,
)
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({matches: false, addListener() {}, removeListener() {}}))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  mocks.groups.mockReset().mockResolvedValue([group])
  mocks.draft.mockReset().mockResolvedValue({revision: 7, status: 'EDITABLE', policies: [{
    policyId: 'order-map', policyType: 'MCP_API_MAPPING', policyScope: 'OPERATION', enabled: true,
    policyContent: {siServer: pin, sourceOperation: {operationId: '91', operationKey: 'order.find', definitionDigest: 'd'.repeat(64)},
      additionalPermissions: ['orders:read'], disabled: false},
  }]})
  mocks.resource.mockReset().mockResolvedValue({id: resourceId, displayName: 'Orders SI', resourceKey: 'order-mcp', currentVersionNo: '9',
    namespaceCode: 'ops', envCode: 'test', bizCode: 'retail', appCode: 'order' })
  mocks.versions.mockReset().mockResolvedValue({records: [{id: '500', versionNo: '9', digestSha256: 'e'.repeat(64)}], page: {total: 1}})
  mocks.operation.mockReset().mockResolvedValue({
    operation: {id: '91', operationKey: 'order.find', protocol: 'HTTP', sourceType: 'OPENAPI31',
      lifecycleStatus: 'ACTIVE', currentDefinitionId: '17'},
    definitions: [{id: '17', operationId: '91', definitionSha256: 'f'.repeat(64),
      attributes: {mcpExposure: {registerMcp: true, mcpServerCode: 'order-mcp'}}}],
  })
  mocks.savePolicy.mockReset().mockResolvedValue({revision: 8, replayed: false})
  mocks.legacyServer.mockReset().mockResolvedValue(undefined)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('MCP SI workbench', () => {
  it('shows a separate pinned reference and the Tianshu history instead of the old authoring workbench', async () => {
    setup()
    expect(await screen.findByText('Orders SI')).toBeVisible()
    expect(await screen.findByText('order.find')).toBeVisible()
    expect(screen.getByText(digest)).toBeVisible()
    expect(await screen.findByText('e'.repeat(64))).toBeVisible()
    expect(screen.getByRole('link', {name: '在天枢查看定义'})).toHaveAttribute('href', `https://tianshu.example.invalid/si/resources/${resourceId}`)
    expect(screen.queryByRole('tab', {name: 'Remote Mounts'})).not.toBeInTheDocument()
    expect(mocks.legacyServer).not.toHaveBeenCalled()
  })

  it('writes the exact current operation and chosen SI digest while retaining tightening rules', async () => {
    setup()
    fireEvent.click(await screen.findByRole('button', {name: '选择此版本'}))
    fireEvent.change(screen.getByLabelText('API Operation ID'), {target: {value: '91'}})
    fireEvent.change(screen.getByLabelText('变更原因'), {target: {value: 'approve version 9'}})
    fireEvent.click(screen.getByRole('button', {name: '保存映射草稿'}))
    await waitFor(() => expect(mocks.savePolicy).toHaveBeenCalledOnce())
    expect(mocks.savePolicy).toHaveBeenCalledWith('group-1', 'order-map', {
      policyType: 'MCP_API_MAPPING', policyScope: 'OPERATION', enabled: true, changeReason: 'approve version 9',
      content: {sourceOperation: {operationId: '91', operationKey: 'order.find', definitionDigest: 'f'.repeat(64)},
        siServer: {...pin, versionId: '500', versionNo: '9', digestSha256: 'e'.repeat(64)},
        additionalPermissions: ['orders:read'], disabled: false, minimumRiskLevel: undefined},
    }, 7)
  })

  it('requires a known group before reading a resource or exposing a mapping form', async () => {
    setup(`/mcp/servers/another-scope/${resourceId}`)
    expect(await screen.findByText('请从 MCP 目录选择玉衡分组与 SI 资源。')).toBeVisible()
    expect(mocks.draft).not.toHaveBeenCalled()
    expect(mocks.resource).not.toHaveBeenCalled()
  })
})
