import { DownloadOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useWritableFields } from '../../permissions/FieldCatalog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Dropdown,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Tree,
  Typography,
  message,
} from 'antd'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { DataNode } from 'antd/es/tree'
import { gatewayApi } from '../../api/gatewayApi'
import type {
  Application,
  CatalogOperationItem,
  CatalogQueryParams,
  CatalogTree,
  GatewayOpenApiSourceType,
  Scope,
} from '../../api/types'
import { EmptyBlock, LoadingBlock, QueryFailure } from '../../components/QueryState'
import { useGatewayScopeFilterItems } from '../../components/GatewayScopeFilter'
import { readScopeSearchParams } from '../../hooks/scopeSearchParams'
import { useCapability } from '../../app/capabilities'
import { exportCatalogDocumentFile, type CatalogDocFormat } from './catalogDocExport'

type HierarchyFormValues = {
  applicationId: string
  businessCode: string
  businessName: string
  entityCode: string
  entityName: string
  interfaceGroupCode: string
  interfaceGroupName: string
  className?: string
  description?: string
}

type OperationFormValues = {
  interfaceGroupId: string
  protocol: 'HTTP' | 'RPC'
  httpMethod?: string
  path?: string
  serviceName?: string
  fullMethodName?: string
  providerServiceName: string
  group?: string
  version?: string
  transport?: string
  summary?: string
  externalAccessible: boolean
}

type SourceFilterValue = 'ALL' | GatewayOpenApiSourceType
type ProtocolFilterValue = 'ALL' | 'HTTP' | 'RPC'

type CommittedCatalogQuery = {
  applicationIds: string[]
  keyword: string
  sourceType: SourceFilterValue
  protocol: ProtocolFilterValue
  scope: Partial<Scope>
  page: number
  size: number
  filterSignature: string
}

type CatalogFilterDraft = {
  baseSignature: string
  applicationIds: string[]
  keyword: string
  sourceType: SourceFilterValue
  protocol: ProtocolFilterValue
  scope: Partial<Scope>
}

const sourceOptions: Array<{ value: SourceFilterValue; label: string }> = [
  { value: 'ALL', label: '全部来源' },
  { value: 'MANUAL', label: 'MANUAL' },
  { value: 'RPC_DESCRIPTOR', label: 'RPC_DESCRIPTOR' },
  { value: 'OPENAPI31', label: 'OPENAPI31' },
]

const protocolOptions: Array<{ value: ProtocolFilterValue; label: string }> = [
  { value: 'ALL', label: '全部协议' },
  { value: 'HTTP', label: 'HTTP' },
  { value: 'RPC', label: 'RPC' },
]

const validSources = new Set<string>(['MANUAL', 'RPC_DESCRIPTOR', 'OPENAPI31'])
const validProtocols = new Set<string>(['HTTP', 'RPC'])

const parseApplicationIds = (
  searchParams: URLSearchParams,
  fallbackRouteApplicationId?: string,
): string[] => {
  const seen = new Set<string>()
  for (const raw of searchParams.getAll('applicationIds')) {
    for (const part of raw.split(',')) {
      const trimmed = part.trim()
      if (trimmed) seen.add(trimmed)
    }
  }
  if (seen.size === 0 && fallbackRouteApplicationId?.trim()) {
    seen.add(fallbackRouteApplicationId.trim())
  }
  return [...seen]
}

const parseCommittedQuery = (
  searchParams: URLSearchParams,
  routeApplicationId?: string,
): CommittedCatalogQuery => {
  const applicationIds = parseApplicationIds(searchParams, routeApplicationId)
  const keyword = searchParams.get('keyword')?.trim() ?? ''
  const rawSource = searchParams.get('sourceType')?.trim().toUpperCase() ?? ''
  const sourceType: SourceFilterValue = validSources.has(rawSource)
    ? (rawSource as GatewayOpenApiSourceType)
    : 'ALL'
  const rawProtocol = searchParams.get('protocol')?.trim().toUpperCase() ?? ''
  const protocol: ProtocolFilterValue = validProtocols.has(rawProtocol)
    ? (rawProtocol as 'HTTP' | 'RPC')
    : 'ALL'
  const scope = readScopeSearchParams(searchParams, ['bizCode', 'namespace', 'env', 'appCode'])
  const parsedPage = Number.parseInt(searchParams.get('page') ?? '1', 10)
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1
  const parsedSize = Number.parseInt(searchParams.get('size') ?? '20', 10)
  const size = Number.isFinite(parsedSize) && parsedSize > 0 ? Math.min(parsedSize, 200) : 20
  const filterSignature = JSON.stringify([
    applicationIds,
    keyword,
    sourceType,
    protocol,
    scope.bizCode ?? '',
    scope.namespace ?? '',
    scope.env ?? '',
    scope.appCode ?? '',
  ])
  return {
    applicationIds,
    keyword,
    sourceType,
    protocol,
    scope,
    page,
    size,
    filterSignature,
  }
}

const toDraft = (committed: CommittedCatalogQuery): CatalogFilterDraft => ({
  baseSignature: committed.filterSignature,
  applicationIds: committed.applicationIds,
  keyword: committed.keyword,
  sourceType: committed.sourceType,
  protocol: committed.protocol,
  scope: { ...committed.scope },
})

export const buildCatalogSearchParams = (input: {
  applicationIds: readonly string[]
  keyword: string
  sourceType: SourceFilterValue
  protocol: ProtocolFilterValue
  scope: Partial<Scope>
  page: number
  size: number
}): URLSearchParams => {
  const next = new URLSearchParams()
  const cleanIds = [...new Set(input.applicationIds.map((id) => id.trim()).filter(Boolean))]
  for (const id of cleanIds) {
    next.append('applicationIds', id)
  }
  const bizCode = input.scope.bizCode?.trim()
  const namespace = input.scope.namespace?.trim()
  const env = input.scope.env?.trim()
  const appCode = cleanIds.length === 0 ? input.scope.appCode?.trim() : undefined
  if (bizCode) next.set('bizCode', bizCode)
  if (namespace) next.set('namespace', namespace)
  if (env) next.set('env', env)
  if (appCode) next.set('appCode', appCode)
  const trimmedKeyword = input.keyword.trim()
  if (trimmedKeyword) next.set('keyword', trimmedKeyword)
  if (input.sourceType !== 'ALL') next.set('sourceType', input.sourceType)
  if (input.protocol !== 'ALL') next.set('protocol', input.protocol)
  if (input.page > 1) next.set('page', String(input.page))
  if (input.size !== 20) next.set('size', String(input.size))
  return next
}

export const toTree = (
  catalog: CatalogTree,
  search: string,
  sourceType: 'ALL' | GatewayOpenApiSourceType,
): DataNode[] => {
  const keyword = search.toLowerCase()
  return catalog.businessDomains.flatMap((business) => {
    const entities = business.entityDomains.flatMap((entity) => {
      const groups = entity.interfaceGroups.flatMap((group) => {
        if (sourceType !== 'ALL' && group.sourceType !== sourceType) return []
        const operations = group.operations
          .filter((operation) =>
            `${operation.operationKey} ${operation.methodIdentity}`.toLowerCase().includes(keyword),
          )
          .map((operation) => ({
            key: `o:${operation.id}`,
            title: <Link to={`/operations/${operation.id}`}>{operation.methodIdentity}</Link>,
          }))
        if (!operations.length && (keyword || sourceType !== 'ALL')) return []
        return [{
          key: `g:${group.id}`,
          title: (
            <Space>
              {group.displayName}
              <Tag>{group.sourceType}</Tag>
            </Space>
          ),
          children: operations,
        }]
      })
      return groups.length ? [{
        key: `e:${entity.id}`,
        title: `${entity.displayName} (${entity.code})`,
        children: groups,
      }] : []
    })
    return entities.length ? [{
      key: `b:${business.id}`,
      title: `${business.displayName} (${business.code})`,
      children: entities,
    }] : []
  })
}

export const toMultiApplicationTree = (
  trees: readonly CatalogTree[],
  applicationsById: ReadonlyMap<string, Application>,
  search = '',
  sourceType: 'ALL' | GatewayOpenApiSourceType = 'ALL',
): DataNode[] => {
  const nonEmpty = trees
    .map((catalog) => ({
      catalog,
      children: toTree(catalog, search, sourceType),
    }))
    .filter((entry) => entry.children.length > 0)
  if (nonEmpty.length === 1 && trees.length === 1) {
    return nonEmpty[0]!.children
  }
  return nonEmpty.map(({ catalog, children }) => {
    const app = applicationsById.get(catalog.applicationId)
    const title = app
      ? `${app.displayName} (${app.bizCode} / ${app.applicationCode} / ${app.env} / ${app.namespace})`
      : `Application ${catalog.applicationId}`
    return {
      key: `a:${catalog.applicationId}`,
      title,
      children,
    }
  })
}

export const CatalogPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const navigate = useNavigate()
  const { applicationId: routeApplicationId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const committed = useMemo(
    () => parseCommittedQuery(searchParams, routeApplicationId),
    [searchParams, routeApplicationId],
  )
  const [draft, setDraft] = useState<CatalogFilterDraft>(() => toDraft(committed))
  const effectiveDraft = draft.baseSignature === committed.filterSignature ? draft : toDraft(committed)

  const updateDraft = (patch: Partial<Omit<CatalogFilterDraft, 'baseSignature'>>) => {
    setDraft((previous) => ({
      ...(previous.baseSignature === committed.filterSignature ? previous : toDraft(committed)),
      ...patch,
    }))
  }

  const [viewMode, setViewMode] = useState<'table' | 'tree'>('table')
  const [selectedOperationIds, setSelectedOperationIds] = useState<string[]>([])
  const [exportingFormat, setExportingFormat] = useState<CatalogDocFormat | null>(null)
  const [hierarchyOpen, setHierarchyOpen] = useState(false)
  const [operationOpen, setOperationOpen] = useState(false)
  const [hierarchyForm] = Form.useForm<HierarchyFormValues>()
  const [operationForm] = Form.useForm<OperationFormValues>()
  const queryClient = useQueryClient()
  const canWriteFieldsWritable = useWritableFields('GatewayManualInterfaceGroupRequestDTO', 'GatewayManualOperationRequestDTO')
  const canWrite = useCapability('yuheng.button.CatalogPage.canWrite') && canWriteFieldsWritable

  const applications = useQuery({
    queryKey: ['applications', 'catalog-all'],
    queryFn: ({ signal }) => gatewayApi.applications({}, signal),
  })

  const applicationsById = useMemo(() => {
    const map = new Map<string, Application>()
    for (const app of applications.data ?? []) {
      map.set(app.id, app)
    }
    return map
  }, [applications.data])

  const queryParams = useMemo<CatalogQueryParams>(() => ({
    applicationIds: committed.applicationIds,
    bizCode: committed.scope.bizCode,
    namespace: committed.scope.namespace,
    env: committed.scope.env,
    appCode: committed.applicationIds.length === 0 ? committed.scope.appCode : undefined,
    keyword: committed.keyword || undefined,
    sourceType: committed.sourceType !== 'ALL' ? committed.sourceType : undefined,
    protocol: committed.protocol !== 'ALL' ? committed.protocol : undefined,
    page: committed.page,
    size: committed.size,
  }), [committed])

  const treeQueryParams = useMemo<Omit<CatalogQueryParams, 'page' | 'size'>>(() => ({
    applicationIds: queryParams.applicationIds,
    bizCode: queryParams.bizCode,
    namespace: queryParams.namespace,
    env: queryParams.env,
    appCode: queryParams.appCode,
    keyword: operationOpen ? undefined : queryParams.keyword,
    sourceType: operationOpen ? undefined : queryParams.sourceType,
    protocol: operationOpen ? undefined : queryParams.protocol,
  }), [operationOpen, queryParams])

  const catalog = useQuery({
    queryKey: ['catalog', queryParams],
    queryFn: ({ signal }) => gatewayApi.catalog(queryParams, signal),
  })

  const catalogTrees = useQuery({
    queryKey: ['catalog-trees', treeQueryParams],
    queryFn: ({ signal }) => gatewayApi.catalogTrees(treeQueryParams, signal),
    enabled: viewMode === 'tree' || operationOpen,
  })

  const scopeFilter = useGatewayScopeFilterItems({
    fields: ['bizCode', 'namespace', 'env'],
    value: effectiveDraft.scope,
    onChange: (nextScope) => {
      const matchingApps = (applications.data ?? []).filter((app) =>
        (!nextScope.bizCode || app.bizCode === nextScope.bizCode)
        && (!nextScope.namespace || app.namespace === nextScope.namespace)
        && (!nextScope.env || app.env === nextScope.env),
      )
      const allowedIds = new Set(matchingApps.map((app) => app.id))
      const nextAppIds = applications.data
        ? effectiveDraft.applicationIds.filter((id) => allowedIds.has(id))
        : effectiveDraft.applicationIds
      updateDraft({
        scope: nextScope,
        applicationIds: nextAppIds,
      })
    },
  })

  const applicationOptions = useMemo(() => {
    const allApps = applications.data ?? []
    const selectedSet = new Set(effectiveDraft.applicationIds)
    return allApps
      .filter((app) =>
        selectedSet.has(app.id)
        || ((!effectiveDraft.scope.bizCode || app.bizCode === effectiveDraft.scope.bizCode)
          && (!effectiveDraft.scope.namespace || app.namespace === effectiveDraft.scope.namespace)
          && (!effectiveDraft.scope.env || app.env === effectiveDraft.scope.env)),
      )
      .map((application) => ({
        value: application.id,
        label: `${application.bizCode} / ${application.applicationCode} / ${application.env} / ${application.namespace} · ${application.displayName}`,
      }))
  }, [applications.data, effectiveDraft.applicationIds, effectiveDraft.scope])

  const allApplicationOptions = useMemo(
    () => (applications.data ?? []).map((application) => ({
      value: application.id,
      label: `${application.bizCode} / ${application.applicationCode} / ${application.env} / ${application.namespace} · ${application.displayName}`,
    })),
    [applications.data],
  )

  const tree = useMemo(
    () => (catalogTrees.data ? toMultiApplicationTree(catalogTrees.data, applicationsById) : []),
    [applicationsById, catalogTrees.data],
  )

  const groups = useMemo(() => {
    const trees = catalogTrees.data ?? []
    const multiApp = trees.length > 1
    return trees.flatMap((appTree) => {
      const app = applicationsById.get(appTree.applicationId)
      const prefix = multiApp ? `${app?.applicationCode ?? appTree.applicationId} · ` : ''
      return appTree.businessDomains.flatMap((business) =>
        business.entityDomains.flatMap((entity) =>
          entity.interfaceGroups.map((group) => ({
            value: group.id,
            label: `${prefix}${business.code} / ${entity.code} / ${group.code}`,
          })),
        ),
      )
    })
  }, [applicationsById, catalogTrees.data])

  const createHierarchy = useMutation({
    mutationFn: ({ applicationId, ...hierarchy }: HierarchyFormValues) =>
      gatewayApi.createManualInterfaceGroup(applicationId, hierarchy),
    onSuccess: async () => {
      setHierarchyOpen(false)
      hierarchyForm.resetFields()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['catalog'] }),
        queryClient.invalidateQueries({ queryKey: ['catalog-trees'] }),
      ])
      void message.success('三级目录已创建')
    },
  })

  const createOperation = useMutation({
    mutationFn: (values: OperationFormValues) =>
      gatewayApi.createManualOperation(values.interfaceGroupId, {
        protocol: values.protocol,
        httpMethod: values.protocol === 'HTTP' ? values.httpMethod : undefined,
        path: values.protocol === 'HTTP' ? values.path : undefined,
        serviceName: values.protocol === 'RPC' ? values.serviceName : undefined,
        fullMethodName: values.protocol === 'RPC' ? values.fullMethodName : undefined,
        providerServiceName: values.providerServiceName,
        group: values.group || 'default',
        version: values.version || '1.0.0',
        transport: values.transport,
        externalAccessible: values.externalAccessible,
        definition: {
          summary: values.summary,
          tags: [],
          requestSchema: {},
          responseSchema: {},
          errorSchema: [],
          attributes: {},
          externalAccessible: values.externalAccessible,
        },
      }),
    onSuccess: async () => {
      setOperationOpen(false)
      operationForm.resetFields()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['catalog'] }),
        queryClient.invalidateQueries({ queryKey: ['catalog-trees'] }),
      ])
      void message.success('Operation 已创建')
    },
  })

  const hiddenActiveCount =
    (effectiveDraft.protocol !== 'ALL' ? 1 : 0)
    + (effectiveDraft.scope.bizCode ? 1 : 0)
    + (effectiveDraft.scope.namespace ? 1 : 0)
    + (effectiveDraft.scope.env ? 1 : 0)
    + (effectiveDraft.scope.appCode ? 1 : 0)

  const applySearch = () => {
    setSelectedOperationIds([])
    const trimmedKeyword = effectiveDraft.keyword.trim()
    const nextParams = buildCatalogSearchParams({
      applicationIds: effectiveDraft.applicationIds,
      keyword: trimmedKeyword,
      sourceType: effectiveDraft.sourceType,
      protocol: effectiveDraft.protocol,
      scope: effectiveDraft.scope,
      page: 1,
      size: committed.size,
    })
    const nextEncoded = nextParams.toString()
    if (routeApplicationId && !embedded) {
      navigate({
        pathname: '/interface-catalog',
        search: nextEncoded ? `?${nextEncoded}` : '',
      })
      return
    }
    if (nextEncoded !== searchParams.toString()) {
      setSearchParams(nextParams)
      return
    }
    setDraft(toDraft(committed))
    void catalog.refetch()
    if (viewMode === 'tree' || operationOpen) {
      void catalogTrees.refetch()
    }
  }

  const resetSearch = () => {
    setSelectedOperationIds([])
    const emptyCommitted = parseCommittedQuery(new URLSearchParams())
    setDraft(toDraft(emptyCommitted))
    if (routeApplicationId && !embedded) {
      navigate('/interface-catalog')
      return
    }
    if (searchParams.toString() !== '') {
      setSearchParams(new URLSearchParams())
      return
    }
    void catalog.refetch()
    if (viewMode === 'tree' || operationOpen) {
      void catalogTrees.refetch()
    }
  }

  const onPageChange = (nextPage: number, nextSize: number) => {
    const targetPage = nextSize !== committed.size ? 1 : nextPage
    const nextParams = buildCatalogSearchParams({
      applicationIds: committed.applicationIds,
      keyword: committed.keyword,
      sourceType: committed.sourceType,
      protocol: committed.protocol,
      scope: committed.scope,
      page: targetPage,
      size: nextSize,
    })
    setSearchParams(nextParams)
  }

  const openHierarchyModal = () => {
    const singleSelected =
      effectiveDraft.applicationIds.length === 1
        ? effectiveDraft.applicationIds[0]
        : committed.applicationIds.length === 1
          ? committed.applicationIds[0]
          : undefined
    hierarchyForm.resetFields()
    if (singleSelected) {
      hierarchyForm.setFieldsValue({ applicationId: singleSelected })
    }
    setHierarchyOpen(true)
  }

  const buildFilterSummaryText = (): string => {
    const parts: string[] = []
    if (selectedOperationIds.length > 0) {
      parts.push(`勾选接口 ${selectedOperationIds.length} 项`)
    }
    if (committed.applicationIds.length > 0) {
      const names = committed.applicationIds.map(
        (id) => applicationsById.get(id)?.applicationCode ?? id,
      )
      parts.push(`应用=${names.join(', ')}`)
    }
    if (committed.scope.bizCode) parts.push(`业务域=${committed.scope.bizCode}`)
    if (committed.scope.namespace) parts.push(`命名空间=${committed.scope.namespace}`)
    if (committed.scope.env) parts.push(`环境=${committed.scope.env}`)
    if (committed.scope.appCode) parts.push(`应用编码=${committed.scope.appCode}`)
    if (committed.sourceType !== 'ALL') parts.push(`来源=${committed.sourceType}`)
    if (committed.protocol !== 'ALL') parts.push(`协议=${committed.protocol}`)
    if (committed.keyword) parts.push(`关键字="${committed.keyword}"`)
    return parts.length > 0 ? parts.join(' · ') : '全部应用（无过滤条件）'
  }

  const handleExportDocument = async (format: CatalogDocFormat) => {
    if (exportingFormat) return
    setExportingFormat(format)
    try {
      const entries = await gatewayApi.catalogExportOperations({
        applicationIds: queryParams.applicationIds,
        operationIds: selectedOperationIds.length > 0 ? selectedOperationIds : undefined,
        bizCode: queryParams.bizCode,
        namespace: queryParams.namespace,
        env: queryParams.env,
        appCode: queryParams.appCode,
        keyword: queryParams.keyword,
        sourceType: queryParams.sourceType,
        protocol: queryParams.protocol,
      })
      if (entries.length === 0) {
        void message.warning('当前筛选范围没有可导出的接口定义')
        return
      }
      const result = await exportCatalogDocumentFile(entries, format, {
        filterSummary: buildFilterSummaryText(),
      })
      void message.success(`已导出 ${result.count} 个接口文档（${result.filename}）`)
    } catch (error) {
      void message.error(error instanceof Error ? error.message : '导出接口文档失败')
    } finally {
      setExportingFormat(null)
    }
  }

  const isQueryFetching =
    applications.isFetching
    || catalog.isFetching
    || (viewMode === 'tree' && catalogTrees.isFetching)

  const activeError =
    applications.error
    ?? (viewMode === 'table' ? catalog.error : catalogTrees.error)
    ?? null

  return (
    <section
      style={{
        flex: '1 1 0%',
        width: '100%',
        height: '100%',
        minHeight: 0,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {!embedded && (
        <Typography.Title level={4} style={{ marginTop: 0, marginBottom: 12, flex: '0 0 auto' }}>
          接口目录
        </Typography.Title>
      )}
      {scopeFilter.errorAlert}
      <WorkspaceList
        ariaLabel="接口目录"
        preserveTableOnEmpty
        search={{
          onSearch: applySearch,
          onReset: resetSearch,
          loading: isQueryFetching,
          hiddenActiveCount,
          items: [
            <Select
              key="applications"
              mode="multiple"
              allowClear
              showSearch
              optionFilterProp="label"
              maxTagCount="responsive"
              aria-label="应用"
              style={{ width: '100%' }}
              value={effectiveDraft.applicationIds}
              placeholder="全部应用（可多选）"
              options={applicationOptions}
              onChange={(values: string[]) => {
                updateDraft({ applicationIds: values })
              }}
            />,
            <Input
              key="keyword"
              aria-label="接口搜索"
              allowClear
              placeholder="名称 / Code / Method / Path / RPC Method"
              value={effectiveDraft.keyword}
              onChange={(event) => {
                updateDraft({ keyword: event.target.value })
              }}
              onPressEnter={applySearch}
            />,
            <Select
              key="source"
              aria-label="来源过滤"
              style={{ width: '100%' }}
              value={effectiveDraft.sourceType}
              options={sourceOptions}
              onChange={(value: SourceFilterValue) => {
                updateDraft({ sourceType: value })
              }}
            />,
            <Select
              key="protocol"
              aria-label="协议过滤"
              style={{ width: '100%' }}
              value={effectiveDraft.protocol}
              options={protocolOptions}
              onChange={(value: ProtocolFilterValue) => {
                updateDraft({ protocol: value })
              }}
            />,
            ...scopeFilter.items,
          ],
        }}
        actions={(
          <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
            <Space wrap>
              <Button
                type="primary"
                icon={<PlusOutlined aria-hidden="true" />}
                disabled={!canWrite || (applications.data?.length ?? 0) === 0}
                onClick={() => setOperationOpen(true)}
              >
                新建 Operation
              </Button>
              <Button
                icon={<PlusOutlined aria-hidden="true" />}
                disabled={!canWrite || (applications.data?.length ?? 0) === 0}
                onClick={openHierarchyModal}
              >
                新建业务域 / 实体域 / 接口组
              </Button>
              <Dropdown
                trigger={['click']}
                disabled={Boolean(exportingFormat)}
                menu={{
                  items: [
                    { key: 'markdown', label: '导出 Markdown (.md)' },
                    { key: 'docx', label: '导出 Word (.docx)' },
                    { key: 'pdf', label: '导出 PDF (.pdf)' },
                  ],
                  onClick: ({ key }) => {
                    void handleExportDocument(key as CatalogDocFormat)
                  },
                }}
              >
                <Button
                  icon={<DownloadOutlined aria-hidden="true" />}
                  loading={Boolean(exportingFormat)}
                >
                  {selectedOperationIds.length > 0
                    ? `导出文档 (已选 ${selectedOperationIds.length} 项)`
                    : '导出文档'}
                </Button>
              </Dropdown>
              <Button
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={isQueryFetching}
                onClick={() => {
                  void applications.refetch()
                  void catalog.refetch()
                  if (viewMode === 'tree' || operationOpen) {
                    void catalogTrees.refetch()
                  }
                }}
              >
                刷新
              </Button>
            </Space>
            <Segmented
              size="small"
              value={viewMode}
              onChange={(value) => setViewMode(value as 'table' | 'tree')}
              options={[
                { label: '列表视图', value: 'table' },
                { label: '目录树', value: 'tree' },
              ]}
            />
          </Space>
        )}
        pageState={{
          loading: applications.isLoading && !catalog.data,
          error: activeError,
          empty: false,
          onRetry: () => {
            void applications.refetch()
            void catalog.refetch()
            if (viewMode === 'tree' || operationOpen) {
              void catalogTrees.refetch()
            }
          },
        }}
        pagination={viewMode === 'table' ? {
          mode: 'page',
          current: committed.page,
          pageSize: committed.size,
          total: catalog.data?.total ?? 0,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50],
          onChange: onPageChange,
        } : undefined}
        table={viewMode === 'table' ? (
          <WorkspaceTable<CatalogOperationItem>
            rowKey="id"
            loading={catalog.isLoading}
            locale={{ emptyText: '当前作用域没有接口定义' }}
            dataSource={catalog.data?.items ?? []}
            rowSelection={{
              selectedRowKeys: selectedOperationIds,
              preserveSelectedRowKeys: true,
              onChange: (keys) => {
                setSelectedOperationIds(keys.map(String))
              },
            }}
            columns={[
              {
                title: '应用',
                key: 'application',
                fieldType: 'text',
                width: 210,
                render: (_, row) => `${row.applicationDisplayName} (${row.applicationCode})`,
              },
              {
                title: '业务域',
                key: 'businessDomain',
                fieldType: 'text',
                width: 170,
                render: (_, row) => `${row.businessName} (${row.businessCode})`,
              },
              {
                title: '实体域',
                key: 'entityDomain',
                fieldType: 'text',
                width: 170,
                render: (_, row) => `${row.entityName} (${row.entityCode})`,
              },
              {
                title: '接口组',
                dataIndex: 'interfaceGroupName',
                fieldType: 'text',
                width: 160,
              },
              {
                title: '来源',
                dataIndex: 'sourceType',
                fieldType: 'enum',
                width: 140,
                filterOptions: [
                  { value: 'MANUAL', label: 'MANUAL' },
                  { value: 'RPC_DESCRIPTOR', label: 'RPC_DESCRIPTOR' },
                  { value: 'OPENAPI31', label: 'OPENAPI31' },
                ],
                render: (value: string) => <Tag style={{ margin: 0 }}>{value}</Tag>,
              },
              {
                title: '协议',
                dataIndex: 'protocol',
                fieldType: 'enum',
                width: 90,
                filterOptions: [
                  { value: 'HTTP', label: 'HTTP' },
                  { value: 'RPC', label: 'RPC' },
                ],
                render: (value: string) => <Tag style={{ margin: 0 }}>{value}</Tag>,
              },
              {
                title: '方法标识',
                dataIndex: 'methodIdentity',
                fieldType: 'text',
                width: 240,
                mono: true,
                render: (_, row) => <Link to={`/operations/${row.id}`}>{row.methodIdentity}</Link>,
              },
              { title: 'Operation Key', dataIndex: 'operationKey', fieldType: 'text', width: 220, mono: true },
              {
                title: '外部可见',
                dataIndex: 'externalAccessible',
                fieldType: 'enum',
                width: 105,
                filterOptions: [
                  { value: true, label: '允许' },
                  { value: false, label: '仅内部' },
                ],
                render: (value: boolean) => (
                  <Tag color={value ? 'blue' : 'default'} style={{ margin: 0 }}>
                    {value ? '允许' : '仅内部'}
                  </Tag>
                ),
              },
              { title: '生命周期', dataIndex: 'lifecycleStatus', fieldType: 'enum', width: 110 },
              { title: 'Revision', dataIndex: 'revision', fieldType: 'number', align: 'right', width: 95, mono: true },
              {
                title: '操作',
                key: 'actions',
                isAction: true,
                width: 90,
                render: (_, row) => <Link to={`/operations/${row.id}`}>详情</Link>,
              },
            ]}
          />
        ) : (
          <div style={{ padding: 14, flex: '1 1 0%', minHeight: 0, overflow: 'auto' }}>
            {catalogTrees.isLoading ? <LoadingBlock /> : catalogTrees.error ? (
              <QueryFailure error={catalogTrees.error} retry={() => void catalogTrees.refetch()} />
            ) : tree.length ? (
              <Tree showLine virtual height={560} treeData={tree} defaultExpandAll />
            ) : (
              <EmptyBlock description="当前作用域没有接口定义" />
            )}
          </div>
        )}
      />
      <Modal
        title="新建三级目录"
        open={hierarchyOpen}
        onCancel={() => setHierarchyOpen(false)}
        onOk={() => hierarchyForm.submit()}
        confirmLoading={createHierarchy.isPending}
        destroyOnHidden
      >
        <Form
          disabled={!canWrite}
          form={hierarchyForm}
          layout="vertical"
          onFinish={(values) => { if (canWrite) { createHierarchy.mutate(values) } }}
        >
          <Form.Item name="applicationId" label="所属应用" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="选择所属应用"
              options={allApplicationOptions}
            />
          </Form.Item>
          {[
            ['businessCode', '业务域 Code'],
            ['businessName', '业务域名称'],
            ['entityCode', '实体域 Code'],
            ['entityName', '实体域名称'],
            ['interfaceGroupCode', '接口组 Code'],
            ['interfaceGroupName', '接口组名称'],
          ].map(([name, label]) => (
            <Form.Item key={name} name={name} label={label} rules={[{ required: true }]}>
              <Input />
            </Form.Item>
          ))}
          <Form.Item name="className" label="Controller / Service 类名"><Input /></Form.Item>
          <Form.Item name="description" label="描述"><Input.TextArea /></Form.Item>
        </Form>
      </Modal>
      <Modal
        title="新建 Operation"
        open={operationOpen}
        onCancel={() => setOperationOpen(false)}
        onOk={() => operationForm.submit()}
        confirmLoading={createOperation.isPending}
        destroyOnHidden
      >
        <Form
          disabled={!canWrite}
          form={operationForm}
          layout="vertical"
          initialValues={{
            protocol: 'HTTP',
            httpMethod: 'GET',
            group: 'default',
            version: '1.0.0',
            externalAccessible: false,
          }}
          onFinish={(values) => { if (canWrite) { createOperation.mutate(values) } }}
        >
          <Form.Item name="interfaceGroupId" label="接口组" rules={[{ required: true }]}>
            <Select
              loading={catalogTrees.isFetching}
              options={groups}
              showSearch
              optionFilterProp="label"
            />
          </Form.Item>
          <Form.Item name="protocol" label="协议" rules={[{ required: true }]}>
            <Select options={['HTTP', 'RPC'].map((value) => ({ value }))} />
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(previous, current) => previous.protocol !== current.protocol}>
            {({ getFieldValue }) => getFieldValue('protocol') === 'HTTP' ? (
              <>
                <Form.Item name="httpMethod" label="HTTP Method" rules={[{ required: true }]}>
                  <Select options={['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].map((value) => ({ value }))} />
                </Form.Item>
                <Form.Item name="path" label="Path" rules={[{ required: true }]}><Input /></Form.Item>
              </>
            ) : (
              <>
                <Form.Item name="serviceName" label="RPC Service" rules={[{ required: true }]}><Input /></Form.Item>
                <Form.Item name="fullMethodName" label="Full Method Name" rules={[{ required: true }]}><Input /></Form.Item>
              </>
            )}
          </Form.Item>
          <Form.Item
            name="providerServiceName"
            label="Provider Service"
            extra="填写集群内 HTTP Service 名称（支持 service[:port]，默认 8080）"
            rules={[{ required: true }]}
          >
            <Input placeholder="如 yaoguang-public:80 或 tianshu-admin-http:18080" />
          </Form.Item>
          <Form.Item name="group" label="Group"><Input /></Form.Item>
          <Form.Item name="version" label="Version"><Input /></Form.Item>
          <Form.Item name="transport" label="Transport"><Input /></Form.Item>
          <Form.Item name="summary" label="摘要"><Input /></Form.Item>
          <Form.Item name="externalAccessible" label="允许外部调用" valuePropName="checked"><Switch /></Form.Item>
        </Form>
      </Modal>
    </section>
  )
}
