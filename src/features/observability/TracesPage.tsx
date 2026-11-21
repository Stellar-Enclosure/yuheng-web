import { WorkspaceList, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Form, Input, Select, Table, Typography } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { gatewayApi } from '../../api/gatewayApi'
import type { Scope, TraceSummary } from '../../api/types'
import { EmptyBlock, LoadingBlock, QueryFailure } from '../../components/QueryState'
import { StatusTag } from '../../components/StatusTag'
import { GatewayScopeFilter } from '../../components/GatewayScopeFilter'
import {
  hasRequiredScopeFields,
  readScopeSearchParams,
  writeScopeSearchParams,
} from '../../hooks/scopeSearchParams'
export const TracesPage = () => {
  const { embedded, active } = useEmbeddedWorkbench()
  const [searchParams, setSearchParams] = useSearchParams()
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  const scope = readScopeSearchParams(searchParams, ['env', 'namespace'])
  const requestScope = hasRequiredScopeFields(scope, ['env', 'namespace'])
    ? scope as Pick<Scope, 'env' | 'namespace'>
    : undefined
  const search = useMemo(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('env')
    next.delete('namespace')
    return next
  }, [searchParams])
  useEffect(() => {
    const listener = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', listener)
    return () => document.removeEventListener('visibilitychange', listener)
  }, [])
  const query = useQuery({
    queryKey: ['traces', requestScope, search.toString()],
    queryFn: ({ signal }) => gatewayApi.traces(requestScope!, search, signal),
    enabled: Boolean(requestScope),
    retry: false,
    refetchInterval: requestScope && visible && active ? 5_000 : false,
    refetchIntervalInBackground: false,
  })
  const updateScope = (value: Partial<Scope>) => {
    const next = writeScopeSearchParams(searchParams, value, ['env', 'namespace'])
    next.set('page', '1')
    setSearchParams(next)
  }
  const submit = (values: Record<string, unknown>) => {
    const next = new URLSearchParams(searchParams)
    ;['traceId', 'protocol', 'statusCategory'].forEach((key) => {
      const value = values[key]
      if (value === undefined || value === '') next.delete(key)
      else next.set(key, String(value))
    })
    next.set('page', '1')
    setSearchParams(next)
  }

  return (
    <section style={{ width: '100%' }}>
      {!embedded && <Typography.Title level={2}>调用观测</Typography.Title>}
      <WorkspaceList
        ariaLabel="调用观测"
        filters={(
          <>
            <GatewayScopeFilter
              fields={['env', 'namespace']}
              value={scope}
              required
              onChange={updateScope}
            />
            <Form
              layout="inline"
              initialValues={Object.fromEntries(search)}
              onFinish={submit}
            >
              <Form.Item name="traceId" label="Trace ID"><Input allowClear /></Form.Item>
              <Form.Item name="protocol" label="Protocol">
                <Select allowClear style={{ width: 130 }} options={['HTTP', 'RPC', 'MCP'].map((value) => ({ value }))} />
              </Form.Item>
              <Form.Item name="statusCategory" label="状态">
                <Select allowClear style={{ width: 150 }} options={['SUCCESS', 'CLIENT_ERROR', 'SERVER_ERROR', 'TIMEOUT'].map((value) => ({ value }))} />
              </Form.Item>
              <Form.Item><button type="submit" className="ant-btn ant-btn-primary">查询</button></Form.Item>
            </Form>
          </>
        )}
        pageState={{ loading: false, error: undefined, empty: false }}
        table={!requestScope ? <EmptyBlock description="请选择 Env 和 Namespace 查询范围" /> : (
          query.isLoading && !query.data ? <LoadingBlock /> : query.error && !query.data ? <QueryFailure error={query.error} retry={() => void query.refetch()} /> : (
            <>
              {query.error && query.data && (
                <Alert
                  className="section-row"
                  type="warning"
                  showIcon
                  title="刷新失败，当前显示最近一次成功结果"
                  action={<Button onClick={() => void query.refetch()}>重试</Button>}
                />
              )}
              <Table<TraceSummary>
                className="section-row"
                rowKey={record => record.eventId ?? record.traceId}
                dataSource={query.data?.items ?? []}
                locale={{emptyText: '当前查询范围没有调用摘要'}}
                pagination={false}
                scroll={{ x: 1280 }}
                columns={[
                  { title: 'Trace ID', dataIndex: 'traceId', render: (value) => <Typography.Text copyable>{value}</Typography.Text> },
                  { title: '开始时间', dataIndex: 'startedAt' },
                  { title: '耗时(ms)', dataIndex: 'durationMs' },
                  { title: 'Protocol', dataIndex: 'protocol' },
                  { title: 'Operation', dataIndex: 'operationKey' },
                  { title: '状态', dataIndex: 'statusCategory', render: (value) => <StatusTag status={value} /> },
                  { title: '记录的中间组件', dataIndex: 'engineInstanceId', render: value => value || '未记录中间组件' },
                  { title: '目标服务', dataIndex: 'providerService', render: value => value || '未知' },
                ]}
              />
            </>
          )
        )}
        pagination={requestScope && query.data ? {
          mode: 'page',
          current: query.data.page,
          pageSize: query.data.size,
          total: query.data.total,
          showSizeChanger: false,
          onChange: (nextPage) => {
            const next = new URLSearchParams(searchParams)
            next.set('page', String(nextPage))
            setSearchParams(next)
          },
        } : undefined}
        footer={(
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
            可用同一个 Trace ID 关联 Cilium、目标服务与 MCP 适配器的观测。列表显示管理接口已记录的调用摘要。
          </Typography.Paragraph>
        )}
      />
    </section>
  )
}
