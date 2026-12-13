import { ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useQuery } from '@tanstack/react-query'
import { Button, Drawer, Input, Select, Space, Typography } from 'antd'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { gatewayApi } from '../../api/gatewayApi'
import type { AuditEntry, Scope } from '../../api/types'
import { QueryFailure } from '../../components/QueryState'
import { StatusTag } from '../../components/StatusTag'
import { useGatewayScopeFilterItems } from '../../components/GatewayScopeFilter'
import {
  hasRequiredScopeFields,
  readScopeSearchParams,
  writeScopeSearchParams,
} from '../../hooks/scopeSearchParams'
import { useCapability } from '../../app/capabilities'
import { JsonPanel } from '../../components/JsonPanel'
import { sanitizeForDisplay } from '../observability/sanitize'

export const AuditPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const [searchParams, setSearchParams] = useSearchParams()
  const scope = readScopeSearchParams(searchParams, ['env', 'namespace'])
  const requestScope = hasRequiredScopeFields(scope, ['env', 'namespace'])
    ? scope as Pick<Scope, 'env' | 'namespace'>
    : undefined
  const canRead = useCapability('yuheng.button.AuditPage.canRead')
  const [selected, setSelected] = useState<AuditEntry>()

  const [draftActorId, setDraftActorId] = useState(() => searchParams.get('actorId') ?? '')
  const [draftResourceId, setDraftResourceId] = useState(() => searchParams.get('resourceId') ?? '')
  const [draftTraceId, setDraftTraceId] = useState(() => searchParams.get('traceId') ?? '')
  const [draftSuccessful, setDraftSuccessful] = useState<string | undefined>(
    () => searchParams.get('successful') ?? undefined,
  )

  const search = useMemo(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('env')
    next.delete('namespace')
    return next
  }, [searchParams])

  const query = useQuery({
    queryKey: ['audit', requestScope, search.toString()],
    queryFn: ({ signal }) => gatewayApi.audits(requestScope!, search, signal),
    enabled: canRead && Boolean(requestScope),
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

  if (!canRead) return <QueryFailure error={new Error('没有审计读取能力')} />

  const applySearch = () => {
    const next = new URLSearchParams(searchParams)
    const entries: Record<string, string | undefined> = {
      actorId: draftActorId.trim() || undefined,
      resourceId: draftResourceId.trim() || undefined,
      traceId: draftTraceId.trim() || undefined,
      successful: draftSuccessful || undefined,
    }
    Object.entries(entries).forEach(([key, value]) => {
      if (!value) next.delete(key)
      else next.set(key, value)
    })
    next.set('page', '1')
    setSearchParams(next)
  }

  const resetSearch = () => {
    setDraftActorId('')
    setDraftResourceId('')
    setDraftTraceId('')
    setDraftSuccessful(undefined)
    const next = writeScopeSearchParams(searchParams, {}, ['env', 'namespace'])
    ;['actorId', 'resourceId', 'traceId', 'successful', 'page', 'size'].forEach((key) => {
      next.delete(key)
    })
    setSearchParams(next)
  }

  const currentPage = query.data?.page ?? Math.max(1, Number(searchParams.get('page') || 1))
  const currentSize = query.data?.size ?? Math.max(1, Number(searchParams.get('size') || 20))
  const total = query.data?.total ?? 0
  const hiddenActiveCount = (draftTraceId.trim() ? 1 : 0) + (draftSuccessful ? 1 : 0)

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
          审计日志
        </Typography.Title>
      )}
      {scopeFilter.errorAlert}
      <WorkspaceList
        ariaLabel="审计日志"
        preserveTableOnEmpty
        search={{
          onSearch: applySearch,
          onReset: resetSearch,
          loading: query.isFetching,
          hiddenActiveCount,
          items: [
            ...scopeFilter.items,
            <Input
              key="actorId"
              allowClear
              aria-label="Actor"
              placeholder="Actor"
              value={draftActorId}
              onChange={(event) => setDraftActorId(event.target.value)}
            />,
            <Input
              key="resourceId"
              allowClear
              aria-label="Resource ID"
              placeholder="Resource ID"
              value={draftResourceId}
              onChange={(event) => setDraftResourceId(event.target.value)}
            />,
            <Input
              key="traceId"
              allowClear
              aria-label="Trace ID"
              placeholder="Trace ID"
              value={draftTraceId}
              onChange={(event) => setDraftTraceId(event.target.value)}
            />,
            <Select
              key="successful"
              allowClear
              style={{ width: '100%' }}
              aria-label="结果"
              placeholder="执行结果"
              value={draftSuccessful}
              onChange={(value) => setDraftSuccessful(value)}
              options={[
                { value: 'true', label: '成功' },
                { value: 'false', label: '失败' },
              ]}
            />,
          ],
        }}
        actions={(
          <Space wrap>
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              disabled={!requestScope}
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              刷新
            </Button>
          </Space>
        )}
        pageState={{
          loading: Boolean(requestScope) && query.isLoading,
          error: requestScope ? (query.error ?? null) : null,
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
        table={(
          <WorkspaceTable<AuditEntry>
            rowKey="id"
            loading={Boolean(requestScope) && query.isLoading}
            locale={{ emptyText: !requestScope ? '请选择 Env 和 Namespace 查询范围' : '暂无审计记录' }}
            dataSource={requestScope ? (query.data?.items ?? []) : []}
            onRow={(row) => ({ onClick: () => setSelected(row) })}
            columns={[
              { title: '时间', dataIndex: 'occurredAt', fieldType: 'datetime', width: 185, mono: true },
              { title: 'Actor', dataIndex: 'actorId', fieldType: 'text', width: 150, mono: true },
              { title: 'Action', dataIndex: 'action', fieldType: 'text', width: 180, mono: true },
              {
                title: 'Resource',
                key: 'resource',
                fieldType: 'text',
                width: 220,
                mono: true,
                filterValue: (row) => `${row.resourceType} / ${row.resourceId}`,
                sortValue: (row) => `${row.resourceType}/${row.resourceId}`,
                render: (_, row) => `${row.resourceType} / ${row.resourceId}`,
              },
              { title: 'Release', dataIndex: 'releaseId', fieldType: 'text', width: 150, mono: true },
              { title: 'Trace', dataIndex: 'traceId', fieldType: 'text', width: 180, mono: true },
              {
                title: '结果',
                dataIndex: 'successful',
                fieldType: 'enum',
                width: 100,
                filterOptions: [
                  { value: true, label: 'SUCCESS' },
                  { value: false, label: 'FAILED' },
                ],
                render: (_, row) => <StatusTag status={row.successful ? 'SUCCESS' : 'FAILED'} />,
              },
              { title: '错误码', dataIndex: 'errorCode', fieldType: 'text', width: 160, mono: true },
              {
                title: '操作',
                key: 'actions',
                isAction: true,
                width: 90,
                render: (_, row) => (
                  <Button
                    size="small"
                    type="link"
                    onClick={(event) => {
                      event.stopPropagation()
                      setSelected(row)
                    }}
                  >
                    详情
                  </Button>
                ),
              },
            ]}
          />
        )}
      />
      <Drawer title="审计详情" width={680} open={Boolean(selected)} onClose={() => setSelected(undefined)}>
        {selected && (
          <>
            <Typography.Paragraph>Revision：{selected.draftRevision ?? '-'}</Typography.Paragraph>
            <JsonPanel title="Before Summary" value={sanitizeForDisplay(selected.beforeSummary)} />
            <JsonPanel title="After Summary" value={sanitizeForDisplay(selected.afterSummary)} />
          </>
        )}
      </Drawer>
    </section>
  )
}
