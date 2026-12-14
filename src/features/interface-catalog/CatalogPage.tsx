import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useWritableFields } from '../../permissions/FieldCatalog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button,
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
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { DataNode } from 'antd/es/tree'
import { gatewayApi } from '../../api/gatewayApi'
import type { CatalogTree, GatewayOpenApiSourceType } from '../../api/types'
import { EmptyBlock, LoadingBlock, QueryFailure } from '../../components/QueryState'
import { useGatewayScopeFilterItems } from '../../components/GatewayScopeFilter'
import { readScopeSearchParams, writeScopeSearchParams } from '../../hooks/scopeSearchParams'
import { useCapability } from '../../app/capabilities'

type HierarchyFormValues = {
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

type CatalogOperationRow = {
  id: string
  businessDomain: string
  entityDomain: string
  interfaceGroup: string
  sourceType: string
  protocol: string
  operationKey: string
  methodIdentity: string
  externalAccessible: boolean
  lifecycleStatus: string
  revision: number
}

const sourceOptions: Array<{ value: 'ALL' | GatewayOpenApiSourceType; label: string }> = [
  { value: 'ALL', label: '全部来源' },
  { value: 'MANUAL', label: 'MANUAL' },
  { value: 'RPC_DESCRIPTOR', label: 'RPC_DESCRIPTOR' },
  { value: 'OPENAPI31', label: 'OPENAPI31' },
]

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

const flattenCatalogOperations = (
  catalog: CatalogTree,
  search: string,
  sourceType: 'ALL' | GatewayOpenApiSourceType,
): CatalogOperationRow[] => {
  const keyword = search.trim().toLowerCase()
  const rows: CatalogOperationRow[] = []
  for (const business of catalog.businessDomains) {
    const businessDomain = `${business.displayName} (${business.code})`
    for (const entity of business.entityDomains) {
      const entityDomain = `${entity.displayName} (${entity.code})`
      for (const group of entity.interfaceGroups) {
        if (sourceType !== 'ALL' && group.sourceType !== sourceType) continue
        for (const operation of group.operations) {
          if (keyword && !`${business.code} ${business.displayName} ${entity.code} ${entity.displayName} ${group.code} ${group.displayName} ${operation.operationKey} ${operation.methodIdentity}`.toLowerCase().includes(keyword)) {
            continue
          }
          rows.push({
            id: operation.id,
            businessDomain,
            entityDomain,
            interfaceGroup: group.displayName,
            sourceType: group.sourceType,
            protocol: operation.protocol,
            operationKey: operation.operationKey,
            methodIdentity: operation.methodIdentity,
            externalAccessible: operation.externalAccessible,
            lifecycleStatus: operation.lifecycleStatus,
            revision: operation.revision,
          })
        }
      }
    }
  }
  return rows
}

export const CatalogPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const { applicationId: routeApplicationId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = readScopeSearchParams(searchParams, ['bizCode', 'namespace', 'env', 'appCode'])
  const [applicationId, setApplicationId] = useState<string>()
  const [draftSearch, setDraftSearch] = useState('')
  const [search, setSearch] = useState('')
  const [sourceType, setSourceType] = useState<'ALL' | GatewayOpenApiSourceType>('ALL')
  const [viewMode, setViewMode] = useState<'table' | 'tree'>('table')
  const [pageNo, setPageNo] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [hierarchyOpen, setHierarchyOpen] = useState(false)
  const [operationOpen, setOperationOpen] = useState(false)
  const [hierarchyForm] = Form.useForm<HierarchyFormValues>()
  const [operationForm] = Form.useForm<OperationFormValues>()
  const queryClient = useQueryClient()
  const canWriteFieldsWritable = useWritableFields('GatewayManualInterfaceGroupRequestDTO', 'GatewayManualOperationRequestDTO')
  const canWrite = useCapability('yuheng.button.CatalogPage.canWrite') && canWriteFieldsWritable

  const applications = useQuery({
    queryKey: ['applications', filters],
    queryFn: ({ signal }) => gatewayApi.applications(filters, signal),
  })
  const selected = routeApplicationId
    ?? (applicationId && applications.data?.some((item) => item.id === applicationId)
      ? applicationId
      : undefined)
    ?? applications.data?.[0]?.id
  const catalog = useQuery({
    queryKey: ['catalog', selected],
    queryFn: ({ signal }) => gatewayApi.catalog(selected!, signal),
    enabled: Boolean(selected),
  })

  const scopeFilter = useGatewayScopeFilterItems({
    fields: ['bizCode', 'namespace', 'env', 'appCode'],
    value: filters,
    onChange: (value) => {
      setPageNo(1)
      setSearchParams(
        writeScopeSearchParams(searchParams, value, ['bizCode', 'namespace', 'env', 'appCode']),
      )
    },
  })

  const tree = useMemo(
    () => (catalog.data ? toTree(catalog.data, search, sourceType) : []),
    [catalog.data, search, sourceType],
  )
  const flatRows = useMemo(
    () => (catalog.data ? flattenCatalogOperations(catalog.data, search, sourceType) : []),
    [catalog.data, search, sourceType],
  )
  const pagedRows = useMemo(() => {
    const start = (pageNo - 1) * pageSize
    return flatRows.slice(start, start + pageSize)
  }, [flatRows, pageNo, pageSize])

  const groups = useMemo(
    () => catalog.data?.businessDomains.flatMap((business) =>
      business.entityDomains.flatMap((entity) =>
        entity.interfaceGroups.map((group) => ({
          value: group.id,
          label: `${business.code} / ${entity.code} / ${group.code}`,
        })),
      ),
    ) ?? [],
    [catalog.data],
  )

  const createHierarchy = useMutation({
    mutationFn: (values: HierarchyFormValues) =>
      gatewayApi.createManualInterfaceGroup(selected!, values),
    onSuccess: async () => {
      setHierarchyOpen(false)
      hierarchyForm.resetFields()
      await queryClient.invalidateQueries({ queryKey: ['catalog', selected] })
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
      await queryClient.invalidateQueries({ queryKey: ['catalog', selected] })
      void message.success('Operation 已创建')
    },
  })

  const hiddenActiveCount = (filters.namespace ? 1 : 0) + (filters.env ? 1 : 0) + (filters.appCode ? 1 : 0)

  const applySearch = () => {
    setSearch(draftSearch.trim())
    setPageNo(1)
  }

  const resetSearch = () => {
    setDraftSearch('')
    setSearch('')
    setSourceType('ALL')
    setPageNo(1)
    setSearchParams(
      writeScopeSearchParams(searchParams, {}, ['bizCode', 'namespace', 'env', 'appCode']),
    )
  }

  const onPageChange = (nextPage: number, nextSize: number) => {
    if (nextSize !== pageSize) {
      setPageSize(nextSize)
      setPageNo(1)
    } else {
      setPageNo(nextPage)
    }
  }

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
          loading: applications.isFetching || catalog.isFetching,
          hiddenActiveCount,
          items: [
            <Select
              key="application"
              aria-label="应用"
              style={{ width: '100%' }}
              value={selected}
              placeholder="选择应用"
              options={(applications.data ?? []).map((application) => ({
                value: application.id,
                label: `${application.bizCode} / ${application.applicationCode} / ${application.env} / ${application.namespace} · ${application.displayName}`,
              }))}
              onChange={(value) => {
                setApplicationId(value)
                setPageNo(1)
              }}
            />,
            <Input
              key="keyword"
              aria-label="接口搜索"
              allowClear
              placeholder="名称 / Code / Method / Path / RPC Method"
              value={draftSearch}
              onChange={(event) => {
                const value = event.target.value
                setDraftSearch(value)
                setSearch(value)
                setPageNo(1)
              }}
            />,
            <Select
              key="source"
              aria-label="来源过滤"
              style={{ width: '100%' }}
              value={sourceType}
              options={sourceOptions}
              onChange={(value: 'ALL' | GatewayOpenApiSourceType) => {
                setSourceType(value)
                setPageNo(1)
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
                disabled={!canWrite || groups.length === 0}
                onClick={() => setOperationOpen(true)}
              >
                新建 Operation
              </Button>
              <Button
                icon={<PlusOutlined aria-hidden="true" />}
                disabled={!canWrite || !selected}
                onClick={() => setHierarchyOpen(true)}
              >
                新建业务域 / 实体域 / 接口组
              </Button>
              <Button
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={applications.isFetching || catalog.isFetching}
                onClick={() => {
                  void applications.refetch()
                  if (selected) void catalog.refetch()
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
          loading: applications.isLoading,
          error: applications.error ?? catalog.error ?? null,
          empty: false,
          onRetry: () => {
            void applications.refetch()
            if (selected) void catalog.refetch()
          },
        }}
        pagination={{
          mode: 'page',
          current: pageNo,
          pageSize,
          total: flatRows.length,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50],
          onChange: onPageChange,
        }}
        table={viewMode === 'table' ? (
          <WorkspaceTable<CatalogOperationRow>
            rowKey="id"
            loading={catalog.isLoading}
            locale={{ emptyText: '当前作用域没有接口定义' }}
            dataSource={pagedRows}
            columns={[
              { title: '业务域', dataIndex: 'businessDomain', fieldType: 'text', width: 170 },
              { title: '实体域', dataIndex: 'entityDomain', fieldType: 'text', width: 170 },
              { title: '接口组', dataIndex: 'interfaceGroup', fieldType: 'text', width: 160 },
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
            {catalog.isLoading ? <LoadingBlock /> : catalog.error ? (
              <QueryFailure error={catalog.error} retry={() => void catalog.refetch()} />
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
            <Select options={groups} showSearch optionFilterProp="label" />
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
