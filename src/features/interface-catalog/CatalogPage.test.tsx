vi.mock('../../permissions/FieldCatalog', () => ({ useWritableFields: () => true }))
vi.mock('../../app/capabilities', () => ({ useCapability: () => true }))

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gatewayApi } from '../../api/gatewayApi'
import type { Application, CatalogOperationItem, CatalogTree, Page } from '../../api/types'
import { buildCatalogSearchParams, CatalogPage, toMultiApplicationTree, toTree } from './CatalogPage'

const catalog: CatalogTree = {
  applicationId: 'application-1',
  businessDomains: [{
    id: 'business-1',
    code: 'retail',
    displayName: 'Retail',
    entityDomains: [{
      id: 'entity-1',
      code: 'orders',
      displayName: 'Orders',
      interfaceGroups: [
        {
          id: 'group-http',
          code: 'http',
          displayName: 'HTTP',
          sourceType: 'OPENAPI31',
          operations: [{
            id: 'operation-http',
            operationKey: 'orders.get',
            protocol: 'HTTP',
            methodIdentity: 'GET /orders',
            externalAccessible: true,
            lifecycleStatus: 'ACTIVE',
            sourceType: 'OPENAPI31',
            revision: 1,
          }],
        },
        {
          id: 'group-rpc',
          code: 'rpc',
          displayName: 'RPC',
          sourceType: 'RPC_DESCRIPTOR',
          operations: [{
            id: 'operation-rpc',
            operationKey: 'orders.lookup',
            protocol: 'RPC',
            methodIdentity: 'Lookup',
            externalAccessible: false,
            lifecycleStatus: 'ACTIVE',
            sourceType: 'RPC_DESCRIPTOR',
            revision: 1,
          }],
        },
      ],
    }],
  }],
}

const appsFixture: Application[] = [
  {
    id: '101',
    bizCode: 'xingyuan',
    applicationCode: 'yuheng-admin',
    displayName: '玉衡网关管理',
    env: 'test',
    namespace: 'ziwei-test',
    ddcMatched: true,
    revision: 1,
  },
  {
    id: '102',
    bizCode: 'xingyuan',
    applicationCode: 'yaoguang-admin',
    displayName: '瑶光知识库',
    env: 'test',
    namespace: 'ziwei-test',
    ddcMatched: true,
    revision: 1,
  },
]

const operationItemsFixture: CatalogOperationItem[] = [
  {
    id: '501',
    applicationId: '101',
    bizCode: 'xingyuan',
    applicationCode: 'yuheng-admin',
    applicationDisplayName: '玉衡网关管理',
    env: 'test',
    namespace: 'ziwei-test',
    businessCode: 'xingyuan',
    businessName: '平台治理域',
    entityCode: 'yuheng-admin',
    entityName: 'Gateway Admin',
    interfaceGroupId: '401',
    interfaceGroupCode: 'yuheng-admin',
    interfaceGroupName: 'GatewayCatalogController',
    sourceType: 'OPENAPI31',
    protocol: 'HTTP',
    operationKey: 'yuheng-admin:http:GET:/api/v1/yuheng/admin/catalog',
    methodIdentity: 'GET /api/v1/yuheng/admin/catalog',
    externalAccessible: true,
    lifecycleStatus: 'ACTIVE',
    revision: 1,
  },
  {
    id: '502',
    applicationId: '102',
    bizCode: 'xingyuan',
    applicationCode: 'yaoguang-admin',
    applicationDisplayName: '瑶光知识库',
    env: 'test',
    namespace: 'ziwei-test',
    businessCode: 'knowledge',
    businessName: '知识治理域',
    entityCode: 'wiki',
    entityName: 'Wiki',
    interfaceGroupId: '402',
    interfaceGroupCode: 'wiki-admin',
    interfaceGroupName: 'WikiController',
    sourceType: 'OPENAPI31',
    protocol: 'HTTP',
    operationKey: 'yaoguang-admin:http:GET:/api/v1/wiki/spaces',
    methodIdentity: 'GET /api/v1/wiki/spaces',
    externalAccessible: true,
    lifecycleStatus: 'ACTIVE',
    revision: 2,
  },
]

const LocationEcho = () => {
  const location = useLocation()
  return <div data-testid="location-search">{location.search}</div>
}

describe('CatalogPage tree and query parameter helpers', () => {
  it('keeps only the selected source group and its operation branch', () => {
    const tree = toTree(catalog, '', 'OPENAPI31')

    expect(tree).toHaveLength(1)
    expect(tree[0]?.children).toHaveLength(1)
    expect(tree[0]?.children?.[0]?.children).toHaveLength(1)
    expect(tree[0]?.children?.[0]?.children?.[0]?.key).toBe('g:group-http')
  })

  it('supports searching while retaining the complete hierarchy for matches', () => {
    const tree = toTree(catalog, 'lookup', 'ALL')

    expect(tree[0]?.children?.[0]?.children?.[0]?.key).toBe('g:group-rpc')
    expect(tree[0]?.children?.[0]?.children?.[0]?.children?.[0]?.key).toBe('o:operation-rpc')
  })

  it('groups multiple application trees under application root nodes and encodes repeated applicationIds query params', () => {
    const appMap = new Map(appsFixture.map((item) => [item.id, item]))
    const multiTree = toMultiApplicationTree(
      [
        { ...catalog, applicationId: '101' },
        { ...catalog, applicationId: '102' },
      ],
      appMap,
    )
    expect(multiTree.map((node) => node.key)).toEqual(['a:101', 'a:102'])

    const params = buildCatalogSearchParams({
      applicationIds: ['101', '102', '101'],
      keyword: ' catalog ',
      sourceType: 'OPENAPI31',
      protocol: 'HTTP',
      scope: { bizCode: 'xingyuan' },
      page: 1,
      size: 20,
    })
    expect(params.getAll('applicationIds')).toEqual(['101', '102'])
    expect(params.get('keyword')).toBe('catalog')
    expect(params.get('sourceType')).toBe('OPENAPI31')
    expect(params.get('protocol')).toBe('HTTP')
    expect(params.get('page')).toBeNull()
  })
})

describe('CatalogPage multi-application query params and search/reset buttons', () => {
  beforeEach(() => {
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

  it('loads all applications via query params, commits draft filters only when 查询 is clicked, refetches on repeat 查询, and clears all filters on 重置', async () => {
    vi.spyOn(gatewayApi, 'scopes').mockResolvedValue([])
    vi.spyOn(gatewayApi, 'applications').mockResolvedValue(appsFixture)
    const catalogSpy = vi.spyOn(gatewayApi, 'catalog').mockImplementation(async (query = {}): Promise<Page<CatalogOperationItem>> => ({
      items: operationItemsFixture.filter((item) =>
        (!query.applicationIds?.length || query.applicationIds.includes(item.applicationId))
        && (!query.keyword || item.methodIdentity.toLowerCase().includes(query.keyword.toLowerCase())),
      ),
      page: query.page ?? 1,
      size: query.size ?? 20,
      total: operationItemsFixture.length,
    }))

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/interface-catalog']}>
          <Routes>
            <Route
              path="/interface-catalog"
              element={(
                <>
                  <LocationEcho />
                  <CatalogPage />
                </>
              )}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByText('GET /api/v1/yuheng/admin/catalog')).toBeInTheDocument())
    expect(screen.getByText('玉衡网关管理 (yuheng-admin)')).toBeInTheDocument()
    expect(screen.getByText('瑶光知识库 (yaoguang-admin)')).toBeInTheDocument()
    expect(catalogSpy).toHaveBeenCalledTimes(1)
    expect(catalogSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ applicationIds: [], page: 1, size: 20 }),
      expect.anything(),
    )

    // Typing keyword and selecting multiple applications stays in draft until 查询 is clicked
    const keywordInput = screen.getByLabelText('接口搜索')
    fireEvent.change(keywordInput, { target: { value: 'catalog' } })
    expect(catalogSpy).toHaveBeenCalledTimes(1)

    const appSelect = screen.getByRole('combobox', { name: '应用' })
    fireEvent.mouseDown(appSelect)
    await waitFor(() => expect(screen.getByText(/yuheng-admin.*玉衡网关管理/)).toBeInTheDocument())
    fireEvent.click(screen.getByText(/yuheng-admin.*玉衡网关管理/))
    fireEvent.click(screen.getByText(/yaoguang-admin.*瑶光知识库/))
    expect(catalogSpy).toHaveBeenCalledTimes(1)

    // Clicking 查询 commits both applicationIds and keyword into URL query parameters
    fireEvent.click(screen.getByRole('button', { name: /查\s*询/ }))
    await waitFor(() => expect(catalogSpy).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText('GET /api/v1/wiki/spaces')).not.toBeInTheDocument())
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /查\s*询/ })).not.toHaveClass('ant-btn-loading'),
    )
    expect(catalogSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        applicationIds: ['101', '102'],
        keyword: 'catalog',
        page: 1,
        size: 20,
      }),
      expect.anything(),
    )
    expect(screen.getByTestId('location-search').textContent).toBe(
      '?applicationIds=101&applicationIds=102&keyword=catalog',
    )

    // Clicking 查询 again with unchanged filters explicitly refetches
    fireEvent.click(screen.getByRole('button', { name: /查\s*询/ }))
    await waitFor(() => expect(catalogSpy).toHaveBeenCalledTimes(3))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /查\s*询/ })).not.toHaveClass('ant-btn-loading'),
    )

    // Clicking 重置 clears multi-selected applications, keyword, and URL query parameters
    fireEvent.click(screen.getByRole('button', { name: /重\s*置/ }))
    await waitFor(() => expect(catalogSpy).toHaveBeenCalledTimes(4))
    expect(catalogSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        applicationIds: [],
        keyword: undefined,
        page: 1,
        size: 20,
      }),
      expect.anything(),
    )
    expect(screen.getByTestId('location-search').textContent).toBe('')
  })

  it('exports interface documentation via catalogExportOperations when clicking 导出文档', async () => {
    vi.spyOn(gatewayApi, 'scopes').mockResolvedValue([])
    vi.spyOn(gatewayApi, 'applications').mockResolvedValue(appsFixture)
    vi.spyOn(gatewayApi, 'catalog').mockResolvedValue({
      items: operationItemsFixture,
      page: 1,
      size: 20,
      total: operationItemsFixture.length,
    })
    const exportSpy = vi.spyOn(gatewayApi, 'catalogExportOperations').mockResolvedValue([
      {
        item: operationItemsFixture[0]!,
        providerServiceIdentity: { serviceName: 'yuheng-admin:8080' },
        definition: {
          id: 'def-501',
          operationId: '501',
          definitionVersion: 1,
          definitionSha256: 'sha',
          summary: '查询接口目录',
          tags: [],
          requestSchema: {},
          responseSchema: {},
          errorSchema: [],
          attributes: { httpMethod: 'GET', path: '/api/v1/yuheng/admin/catalog' },
          externalAccessible: true,
          createdAt: '2026-12-15T08:00:00Z',
          createdBy: 'system',
        },
      },
    ])
    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:yuheng-doc')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/interface-catalog?applicationIds=101&keyword=catalog']}>
          <Routes>
            <Route path="/interface-catalog" element={<CatalogPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByText('GET /api/v1/yuheng/admin/catalog')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /导出文档/ }))
    await waitFor(() => expect(screen.getByText('导出 Markdown (.md)')).toBeInTheDocument())
    fireEvent.click(screen.getByText('导出 Markdown (.md)'))

    await waitFor(() => expect(exportSpy).toHaveBeenCalledTimes(1))
    expect(exportSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        applicationIds: ['101'],
        keyword: 'catalog',
      }),
    )
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
  })
})
