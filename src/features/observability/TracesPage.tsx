import { ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useQuery } from '@tanstack/react-query'
import { Button, Input, Select, Space, Typography } from 'antd'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { gatewayApi } from '../../api/gatewayApi'
import type { Scope, TraceSummary } from '../../api/types'
import { StatusTag } from '../../components/StatusTag'
import { useGatewayScopeFilterItems } from '../../components/GatewayScopeFilter'
import { useGlobalAlertSync } from '../../components/GlobalAlertCenter'
import {
  hasRequiredScopeFields,
  readScopeSearchParams,
  writeScopeSearchParams,
} from '../../hooks/scopeSearchParams'

const protocolOptions = ['HTTP', 'RPC', 'MCP'].map((value) => ({ value, label: value }))
const statusCategoryOptions = ['SUCCESS', 'CLIENT_ERROR', 'SERVER_ERROR', 'TIMEOUT'].map((value) => ({
  value,
  label: value,
}))

export const TracesPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const [searchParams, setSearchParams] = useSearchParams()
  const scope = readScopeSearchParams(searchParams, ['env', 'namespace'])
  const requestScope = hasRequiredScopeFields(scope, ['env', 'namespace'])
    ? scope as Pick<Scope, 'env' | 'namespace'>
    : undefined

  const [draftTraceId, setDraftTraceId] = useState(() => searchParams.get('traceId') ?? '')
  const [draftProtocol, setDraftProtocol] = useState<string | undefined>(
    () => searchParams.get('protocol') ?? undefined,
  )
  const [draftStatusCategory, setDraftStatusCategory] = useState<string | undefined>(
    () => searchParams.get('statusCategory') ?? undefined,
  )

  const search = useMemo(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('env')
    next.delete('namespace')
    return next
  }, [searchParams])

  const query = useQuery({
    queryKey: ['traces', requestScope, search.toString()],
    queryFn: ({ signal }) => gatewayApi.traces(requestScope!, search, signal),
    enabled: Boolean(requestScope),
    retry: false,
  })

  const updateScope = (value: Partial<Scope>) => {
    const next = writeScopeSearchParams(searchParams, value, ['env', 'namespace'])
    next.set('page', '1')
    setSearchParams(next)
  }

  const scopeFilter = useGatewayScopeFilterItems({
    fields: ['env', 'namespace'],
    value: scope,
    required: true,
    onChange: updateScope,
  })

  const refreshStaleAlert = useGlobalAlertSync(
    'traces-refresh-stale-warning',
    requestScope && query.error && query.data
      ? {
          type: 'warning',
          title: '刷新失败，当前显示最近一次成功结果',
          retryLabel: '重试',
          onRetry: () => void query.refetch(),
        }
      : null,
  )

  const applySearch = () => {
    const next = new URLSearchParams(searchParams)
    const entries: Record<string, string | undefined> = {
      traceId: draftTraceId.trim() || undefined,
      protocol: draftProtocol || undefined,
      statusCategory: draftStatusCategory || undefined,
    }
    Object.entries(entries).forEach(([key, value]) => {
      if (!value) next.delete(key)
      else next.set(key, value)
    })
    next.set('page', '1')
    setSearchParams(next)
  }

  const resetSearch = () => {
    setDraftTraceId('')
    setDraftProtocol(undefined)
    setDraftStatusCategory(undefined)
    const next = writeScopeSearchParams(searchParams, {}, ['env', 'namespace'])
    ;['traceId', 'protocol', 'statusCategory', 'page', 'size'].forEach((key) => {
      next.delete(key)
    })
    setSearchParams(next)
  }

  const currentPage = query.data?.page ?? Math.max(1, Number(searchParams.get('page') || 1))
  const currentSize = query.data?.size ?? Math.max(1, Number(searchParams.get('size') || 20))
  const total = query.data?.total ?? 0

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
          调用观测
        </Typography.Title>
      )}
      {scopeFilter.errorAlert}
      {refreshStaleAlert}
      <WorkspaceList
        ariaLabel="调用观测"
        preserveTableOnEmpty
        search={{
          onSearch: applySearch,
          onReset: resetSearch,
          loading: query.isFetching,
          hiddenActiveCount: draftStatusCategory ? 1 : 0,
          items: [
            ...scopeFilter.items,
            <Input
              key="traceId"
              allowClear
              aria-label="Trace ID"
              placeholder="Trace ID"
              value={draftTraceId}
              onChange={(event) => setDraftTraceId(event.target.value)}
            />,
            <Select
              key="protocol"
              allowClear
              style={{ width: '100%' }}
              aria-label="Protocol"
              placeholder="Protocol"
              value={draftProtocol}
              onChange={(value) => setDraftProtocol(value)}
              options={protocolOptions}
            />,
            <Select
              key="statusCategory"
              allowClear
              style={{ width: '100%' }}
              aria-label="状态"
              placeholder="状态分类"
              value={draftStatusCategory}
              onChange={(value) => setDraftStatusCategory(value)}
              options={statusCategoryOptions}
            />,
          ],
        }}
        actions={(
          <Space wrap>
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              aria-label="刷新调用观测"
              disabled={!requestScope}
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              刷新
            </Button>
          </Space>
        )}
        pageState={{
          loading: Boolean(requestScope) && query.isLoading && !query.data,
          error: requestScope && query.error && !query.data ? query.error : null,
          empty: false,
          onRetry: () => void query.refetch(),
        }}
        pagination={{
          mode: 'page',
          current: currentPage,
          pageSize: currentSize,
          total,
          showSizeChanger: Boolean(requestScope),
          pageSizeOptions: [10, 20, 50],
          onChange: (nextPage, nextSize) => {
            if (!requestScope) return
            const next = new URLSearchParams(searchParams)
            if (nextSize !== currentSize) {
              next.set('size', String(nextSize))
              next.set('page', '1')
            } else {
              next.set('page', String(nextPage))
            }
            setSearchParams(next)
          },
        }}
        footer={(
          <Space size="middle" wrap>
            <span>共 <strong>{total.toLocaleString('zh-CN')}</strong> 条</span>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              可用同一个 Trace ID 关联 Cilium、目标服务与 MCP 适配器的观测。列表显示管理接口已记录的调用摘要。
            </Typography.Text>
          </Space>
        )}
        table={(
          <WorkspaceTable<TraceSummary>
            rowKey={record => record.eventId ?? record.traceId}
            loading={Boolean(requestScope) && query.isLoading && !query.data}
            dataSource={requestScope ? (query.data?.items ?? []) : []}
            locale={{ emptyText: !requestScope ? '请选择 Env 和 Namespace 查询范围' : '当前查询范围没有调用摘要' }}
            columns={[
              {
                title: 'Trace ID',
                dataIndex: 'traceId',
                fieldType: 'text',
                width: 240,
                mono: true,
                render: (value: string) => <Typography.Text copyable>{value}</Typography.Text>,
              },
              { title: '开始时间', dataIndex: 'startedAt', fieldType: 'datetime', width: 185, mono: true },
              { title: '耗时(ms)', dataIndex: 'durationMs', fieldType: 'number', align: 'right', width: 105, mono: true },
              {
                title: 'Protocol',
                dataIndex: 'protocol',
                fieldType: 'enum',
                width: 110,
                filterOptions: protocolOptions,
              },
              { title: 'Operation', dataIndex: 'operationKey', fieldType: 'text', width: 240, mono: true },
              {
                title: '状态',
                dataIndex: 'statusCategory',
                fieldType: 'enum',
                width: 130,
                filterOptions: statusCategoryOptions,
                render: (value: string) => <StatusTag status={value} />,
              },
              {
                title: '记录的中间组件',
                dataIndex: 'engineInstanceId',
                fieldType: 'text',
                width: 220,
                mono: true,
                render: (value?: string | null) => value || '未记录中间组件',
              },
              {
                title: '目标服务',
                dataIndex: 'providerService',
                fieldType: 'text',
                width: 200,
                mono: true,
                render: (value?: string | null) => value || '未知',
              },
            ]}
          />
        )}
      />
    </section>
  )
}
