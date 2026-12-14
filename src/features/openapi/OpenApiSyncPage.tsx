import { ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useQuery } from '@tanstack/react-query'
import { Button, Descriptions, Drawer, Input, Select, Space, Tag, Typography } from 'antd'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { gatewayApi } from '../../api/gatewayApi'
import type { GatewayOpenApiSyncState, Scope } from '../../api/types'
import { useGatewayScopeFilterItems } from '../../components/GatewayScopeFilter'
import { useGlobalAlertSync } from '../../components/GlobalAlertCenter'
import { EmptyBlock, LoadingBlock, QueryFailure } from '../../components/QueryState'
import { readScopeSearchParams, writeScopeSearchParams } from '../../hooks/scopeSearchParams'
import { JsonPanel } from '../../components/JsonPanel'

const failedStates = new Set(['INVALID', 'INCONSISTENT_BUILD', 'INGEST_FAILED', 'FETCH_FAILED'])

const syncStatusOptions = [
  'VALID',
  'DISCOVERED',
  'FETCHING',
  'VALIDATING',
  'INGESTING',
  'STALE',
  'INVALID',
  'INCONSISTENT_BUILD',
  'INGEST_FAILED',
  'FETCH_FAILED',
].map((status) => ({ value: status, label: status }))

const sourceTypeOptions = [
  { value: 'OPENAPI31', label: 'OPENAPI31' },
  { value: 'RPC_DESCRIPTOR', label: 'RPC_DESCRIPTOR' },
  { value: 'MANUAL', label: 'MANUAL' },
]

const statusColor = (status: string): string => {
  if (status === 'VALID') return 'success'
  if (failedStates.has(status)) return 'error'
  if (['FETCHING', 'VALIDATING', 'INGESTING'].includes(status)) return 'processing'
  return 'default'
}

export const OpenApiSyncPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const [searchParams, setSearchParams] = useSearchParams()
  const [snapshotId, setSnapshotId] = useState<string | null>(null)
  const [draftKeyword, setDraftKeyword] = useState('')
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [pageNo, setPageNo] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const scope = readScopeSearchParams(searchParams, ['bizCode', 'namespace', 'env', 'appCode'])
  const states = useQuery({
    queryKey: ['openapi-sync-page', scope],
    queryFn: ({ signal }) => gatewayApi.openapiSyncStates(scope, signal),
  })
  const document = useQuery({
    queryKey: ['openapi-snapshot-document', snapshotId],
    queryFn: ({ signal }) => gatewayApi.openapiSnapshotDocument(snapshotId!, signal),
    enabled: snapshotId !== null,
  })

  const updateScope = (value: Partial<Scope>) => {
    setPageNo(1)
    setSearchParams(writeScopeSearchParams(searchParams, value, ['bizCode', 'namespace', 'env', 'appCode']))
  }

  const scopeFilter = useGatewayScopeFilterItems({
    fields: ['bizCode', 'namespace', 'env', 'appCode'],
    value: scope,
    onChange: updateScope,
  })

  const hasFailedStates = Boolean(states.data?.some((state) => failedStates.has(state.status)))
  const failedStatesAlert = useGlobalAlertSync(
    'openapi-sync-failed-records',
    hasFailedStates
      ? {
          type: 'warning',
          title: '存在同步失败记录',
          description: '请结合错误码、构建号和快照状态处理，不要将未完成的 Group 发布为聚合 Definition Set。',
        }
      : null,
  )

  const filteredStates = useMemo(() => {
    const list = states.data ?? []
    const needle = keyword.trim().toLowerCase()
    return list.filter((item) =>
      (!statusFilter || item.status === statusFilter)
        && (!needle || `${item.applicationId} ${item.buildId} ${item.artifactVersion} ${item.openapiGroup} ${item.lastErrorCode ?? ''}`.toLowerCase().includes(needle)),
    )
  }, [keyword, states.data, statusFilter])

  const pagedStates = useMemo(() => {
    const start = (pageNo - 1) * pageSize
    return filteredStates.slice(start, start + pageSize)
  }, [filteredStates, pageNo, pageSize])

  const hiddenActiveCount = (draftKeyword.trim() ? 1 : 0) + (statusFilter ? 1 : 0)

  const applySearch = () => {
    setKeyword(draftKeyword.trim())
    setPageNo(1)
  }

  const resetSearch = () => {
    setDraftKeyword('')
    setKeyword('')
    setStatusFilter(undefined)
    setPageNo(1)
    setSearchParams(writeScopeSearchParams(searchParams, {}, ['bizCode', 'namespace', 'env', 'appCode']))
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
        <Space direction="vertical" size={4} style={{ flex: '0 0 auto', marginBottom: 8 }}>
          <Typography.Title level={4} style={{ marginTop: 0, marginBottom: 0 }}>OpenAPI 同步</Typography.Title>
          <Typography.Text type="secondary">
            查看各应用构建、OpenAPI Group 与快照的一致性；状态异常时保留最后一次错误和重试时间，文档仅通过受控快照接口查看。
          </Typography.Text>
        </Space>
      )}
      {scopeFilter.errorAlert}
      {failedStatesAlert}
      <WorkspaceList
        ariaLabel="OpenAPI 同步"
        preserveTableOnEmpty
        search={{
          onSearch: applySearch,
          onReset: resetSearch,
          loading: states.isFetching,
          hiddenActiveCount,
          items: [
            ...scopeFilter.items,
            <Input
              key="keyword"
              allowClear
              aria-label="搜索同步记录"
              placeholder="Application / Build / Group / 错误码"
              value={draftKeyword}
              onChange={(event) => {
                const value = event.target.value
                setDraftKeyword(value)
                if (!value) {
                  setKeyword('')
                  setPageNo(1)
                }
              }}
            />,
            <Select
              key="status"
              allowClear
              style={{ width: '100%' }}
              aria-label="同步状态过滤"
              placeholder="同步状态"
              value={statusFilter}
              onChange={(value) => {
                setStatusFilter(value)
                setPageNo(1)
              }}
              options={syncStatusOptions}
            />,
          ],
        }}
        actions={(
          <Space wrap>
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              loading={states.isFetching}
              onClick={() => void states.refetch()}
            >
              刷新
            </Button>
          </Space>
        )}
        pageState={{
          loading: states.isLoading,
          error: states.error ?? null,
          empty: false,
          onRetry: () => void states.refetch(),
        }}
        pagination={{
          mode: 'page',
          current: pageNo,
          pageSize,
          total: filteredStates.length,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50],
          onChange: onPageChange,
        }}
        table={(
          <WorkspaceTable<GatewayOpenApiSyncState>
            rowKey="id"
            loading={states.isLoading}
            locale={{ emptyText: '当前 Scope 没有 OpenAPI 同步记录' }}
            dataSource={pagedStates}
            columns={[
              { title: 'Application', dataIndex: 'applicationId', fieldType: 'text', width: 160, mono: true },
              { title: 'Build', dataIndex: 'buildId', fieldType: 'text', width: 140, mono: true },
              { title: 'Artifact', dataIndex: 'artifactVersion', fieldType: 'text', width: 120, mono: true },
              { title: 'OpenAPI Group', dataIndex: 'openapiGroup', fieldType: 'text', width: 150 },
              {
                title: 'Source',
                dataIndex: 'sourceType',
                fieldType: 'enum',
                width: 140,
                filterOptions: sourceTypeOptions,
              },
              {
                title: '状态',
                dataIndex: 'status',
                fieldType: 'enum',
                width: 150,
                filterOptions: syncStatusOptions,
                render: (value: string) => <Tag color={statusColor(value)} style={{ margin: 0 }}>{value}</Tag>,
              },
              {
                title: 'Operations',
                dataIndex: 'operationCount',
                fieldType: 'number',
                align: 'right',
                width: 110,
                mono: true,
                render: (value: number | null) => value ?? '—',
              },
              {
                title: 'Schemas',
                dataIndex: 'schemaCount',
                fieldType: 'number',
                align: 'right',
                width: 100,
                mono: true,
                render: (value: number | null) => value ?? '—',
              },
              {
                title: '最后成功',
                dataIndex: 'lastSuccessAt',
                fieldType: 'datetime',
                width: 185,
                mono: true,
                render: (value: string | null) => value ?? '—',
              },
              {
                title: '下次重试',
                dataIndex: 'nextRetryAt',
                fieldType: 'datetime',
                width: 185,
                mono: true,
                render: (value: string | null) => value ?? '—',
              },
              {
                title: '最近错误',
                dataIndex: 'lastErrorCode',
                fieldType: 'text',
                width: 180,
                mono: true,
                render: (_value: unknown, state: GatewayOpenApiSyncState) => state.lastErrorCode
                  ? <Typography.Text title={state.lastErrorMessage ?? undefined}>{state.lastErrorCode}</Typography.Text>
                  : '—',
              },
              {
                title: '操作',
                key: 'actions',
                isAction: true,
                width: 110,
                render: (_value: unknown, state: GatewayOpenApiSyncState) => state.snapshotId
                  ? <Button size="small" type="link" onClick={() => setSnapshotId(state.snapshotId)}>查看文档</Button>
                  : <Typography.Text type="secondary">未生成</Typography.Text>,
              },
            ]}
          />
        )}
      />
      <Drawer
        title={document.data ? `OpenAPI 快照 · ${document.data.snapshotId}` : 'OpenAPI 快照文档'}
        open={snapshotId !== null}
        onClose={() => setSnapshotId(null)}
        size="large"
      >
        {document.isLoading ? <LoadingBlock />
          : document.error ? <QueryFailure error={document.error} retry={() => void document.refetch()} />
            : document.data ? (
              <Space direction="vertical" className="full-width">
                <Descriptions bordered column={2} size="small">
                  <Descriptions.Item label="Application">{document.data.applicationId}</Descriptions.Item>
                  <Descriptions.Item label="Build">{document.data.buildId}</Descriptions.Item>
                  <Descriptions.Item label="OpenAPI 版本">{document.data.openapiVersion}</Descriptions.Item>
                  <Descriptions.Item label="文档 SHA-256">{document.data.documentSha256}</Descriptions.Item>
                  <Descriptions.Item label="Canonical SHA-256">{document.data.canonicalSha256}</Descriptions.Item>
                  <Descriptions.Item label="校验时间">{document.data.validatedAt}</Descriptions.Item>
                </Descriptions>
                <JsonPanel title="OpenAPI Document" value={document.data.document} />
              </Space>
            ) : <EmptyBlock description="快照文档不存在" />}
      </Drawer>
    </section>
  )
}
