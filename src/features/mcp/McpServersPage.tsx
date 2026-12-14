import { ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Input, Select, Space, Typography } from 'antd'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { gatewayApi, tianshuCatalogReadScope } from '../../api/gatewayApi'
import type { McpSiServerPin, TianshuMcpResource } from '../../api/types'
import { useTianshuCatalogGrant } from '../../auth/AuthContext'
import { tianshuConsoleLink } from '../../auth/authTransport'
import { useGatewayScopeFilterItems } from '../../components/GatewayScopeFilter'
import { QueryFailure } from '../../components/QueryState'
import { readScopeSearchParams, writeScopeSearchParams } from '../../hooks/scopeSearchParams'
import { mappingFromPolicy } from './mcpValidation'

export const McpServersPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = readScopeSearchParams(searchParams, ['env', 'namespace'])
  const selectedGroupId = searchParams.get('group')
  const [pagination, setPagination] = useState<{ groupId: string; page: number }>()
  const [pinPageNo, setPinPageNo] = useState(1)
  const [pinPageSize, setPinPageSize] = useState(10)
  const [draftKeyword, setDraftKeyword] = useState('')
  const [keyword, setKeyword] = useState('')

  const authorization = useTianshuCatalogGrant()
  const actor = authorization.actor
  const canReadCatalog = Boolean(actor && authorization.hasScope(tianshuCatalogReadScope))

  const groups = useQuery({
    queryKey: ['yuheng-groups'],
    queryFn: ({ signal }) => gatewayApi.groups(signal),
  })
  const availableGroups = (groups.data ?? []).filter(group =>
    (!filters.env || group.env === filters.env) && (!filters.namespace || group.namespace === filters.namespace))
  const group = availableGroups.find(candidate => candidate.id === selectedGroupId) ?? availableGroups[0]
  const groupId = group?.id ?? ''
  const page = pagination?.groupId === groupId ? pagination.page : 1

  const draft = useQuery({
    queryKey: ['draft', groupId],
    enabled: Boolean(group),
    queryFn: ({ signal }) => gatewayApi.draft(groupId, signal),
  })
  const catalog = useQuery({
    queryKey: ['tianshu-mcp-catalog', actor?.issuer, actor?.tenantId, actor?.subject, authorization.epoch, groupId, page],
    enabled: canReadCatalog && Boolean(group),
    queryFn: ({ signal }) => gatewayApi.tianshuMcpCatalog(actor!, group!, page, signal),
  })

  const scopeFilter = useGatewayScopeFilterItems({
    fields: ['env', 'namespace'],
    value: filters,
    onChange: (value) => {
      const next = writeScopeSearchParams(searchParams, value, ['env', 'namespace'])
      next.delete('group')
      setPinPageNo(1)
      setSearchParams(next)
    },
  })

  const needle = keyword.trim().toLowerCase()
  const pins = new Map<string, McpSiServerPin>()
  for (const policy of draft.data?.policies ?? []) {
    const pin = mappingFromPolicy(policy)?.siServer
    if (pin && pin.envCode === group?.env && pin.namespaceCode === group?.namespace) {
      pins.set(`${pin.resourceId}:${pin.versionId}:${pin.digestSha256}`, pin)
    }
  }
  const pinnedList = needle
    ? [...pins.values()].filter((pin) =>
        `${pin.resourceKey} ${pin.bizCode} ${pin.ownerAppCode ?? ''} ${pin.versionNo}`.toLowerCase().includes(needle),
      )
    : [...pins.values()]

  const pagedPins = pinnedList.slice((pinPageNo - 1) * pinPageSize, pinPageNo * pinPageSize)

  const catalogRecords = useMemo(() => {
    const list = catalog.data?.records ?? []
    const searchNeedle = keyword.trim().toLowerCase()
    if (!searchNeedle) return list
    return list.filter((item) =>
      `${item.displayName} ${item.resourceKey} ${item.appCode ?? ''}`.toLowerCase().includes(searchNeedle),
    )
  }, [catalog.data, keyword])

  if (groups.error) return <QueryFailure error={groups.error} retry={() => void groups.refetch()} />

  const workbench = (id: string) => `/mcp/servers/${encodeURIComponent(groupId)}/${id}`
  const consoleLink = tianshuConsoleLink()

  const applySearch = () => {
    setKeyword(draftKeyword.trim())
    setPinPageNo(1)
  }

  const resetSearch = () => {
    setDraftKeyword('')
    setKeyword('')
    setPinPageNo(1)
    const next = writeScopeSearchParams(searchParams, {}, ['env', 'namespace'])
    next.delete('group')
    setSearchParams(next)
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
        gap: 10,
      }}
    >
      {!embedded && (
        <Typography.Title level={4} style={{ marginTop: 0, marginBottom: 0, flex: '0 0 auto' }}>
          MCP Servers
        </Typography.Title>
      )}
      {scopeFilter.errorAlert}
      <div style={{ flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <WorkspaceList
          ariaLabel="MCP Servers"
          preserveTableOnEmpty
          search={{
            onSearch: applySearch,
            onReset: resetSearch,
            loading: groups.isFetching || draft.isFetching,
            items: [
              <Select
                key="group"
                aria-label="Yuheng Group"
                value={group?.id}
                placeholder="选择 Yuheng Group"
                style={{ width: '100%' }}
                options={availableGroups.map(item => ({
                  value: item.id,
                  label: `${item.displayName} (${item.gatewayGroupCode})`,
                }))}
                onChange={(id) => {
                  setPinPageNo(1)
                  setSearchParams(new URLSearchParams({ ...Object.fromEntries(searchParams), group: id }))
                }}
              />,
              ...scopeFilter.items,
              <Input
                key="keyword"
                allowClear
                aria-label="搜索 MCP 资源"
                placeholder="搜索资源键 / 名称 / 应用"
                value={draftKeyword}
                onChange={(event) => {
                  const value = event.target.value
                  setDraftKeyword(value)
                  if (!value) {
                    setKeyword('')
                    setPinPageNo(1)
                  }
                }}
              />,
            ],
          }}
          actions={(
            <Space wrap>
              <Typography.Text strong>玉衡草稿中已固定的 SI 版本</Typography.Text>
              <Button
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={groups.isFetching || draft.isFetching}
                onClick={() => {
                  void groups.refetch()
                  if (group) void draft.refetch()
                }}
              >
                刷新
              </Button>
              {consoleLink && (
                <Button type="link" href={consoleLink} target="_blank" rel="noreferrer">
                  打开天枢 SI 目录
                </Button>
              )}
            </Space>
          )}
          pageState={{
            loading: groups.isLoading,
            error: draft.error ?? null,
            empty: false,
            onRetry: () => void draft.refetch(),
          }}
          pagination={{
            mode: 'page',
            current: pinPageNo,
            pageSize: pinPageSize,
            total: pinnedList.length,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50],
            onChange: (nextPage, nextSize) => {
              if (nextSize !== pinPageSize) {
                setPinPageSize(nextSize)
                setPinPageNo(1)
              } else {
                setPinPageNo(nextPage)
              }
            },
          }}
          table={(
            <WorkspaceTable<McpSiServerPin>
              rowKey={pin => `${pin.resourceId}:${pin.versionId}:${pin.digestSha256}`}
              loading={draft.isLoading}
              locale={{ emptyText: !group ? '当前作用域尚未配置 Yuheng Group。' : '当前草稿尚未固定 SI 版本' }}
              dataSource={group ? pagedPins : []}
              columns={[
                { title: '资源', dataIndex: 'resourceKey', fieldType: 'text', width: 180, strong: true },
                { title: '所属业务', dataIndex: 'bizCode', fieldType: 'text', width: 130, mono: true },
                { title: '所有者应用', dataIndex: 'ownerAppCode', fieldType: 'text', width: 150, mono: true },
                { title: '固定版本', dataIndex: 'versionNo', fieldType: 'text', width: 110, mono: true },
                { title: '版本摘要', dataIndex: 'digestSha256', fieldType: 'text', width: 280, mono: true },
                {
                  title: '操作',
                  key: 'actions',
                  isAction: true,
                  width: 100,
                  render: (_, pin) => <Link to={workbench(pin.resourceId)}>工作台</Link>,
                },
              ]}
            />
          )}
        />
      </div>
      {group && (
        <div style={{ flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <WorkspaceList
            ariaLabel="天枢 MCP 目录"
            preserveTableOnEmpty
            actions={(
              <Space wrap>
                <Typography.Text strong>天枢 MCP 目录</Typography.Text>
                {canReadCatalog && (
                  <Button
                    icon={<ReloadOutlined aria-hidden="true" />}
                    loading={catalog.isFetching}
                    onClick={() => void catalog.refetch()}
                  >
                    刷新目录
                  </Button>
                )}
                {!canReadCatalog && authorization.configured && !authorization.embedded && (
                  <Button loading={authorization.pending} onClick={() => void authorization.authorize()}>
                    授权天枢目录
                  </Button>
                )}
              </Space>
            )}
            pageState={{
              loading: false,
              error: canReadCatalog ? (catalog.error ?? null) : null,
              empty: false,
              onRetry: () => void catalog.refetch(),
            }}
            pagination={{
              mode: 'page',
              current: page,
              pageSize: 20,
              total: canReadCatalog ? (catalog.data?.page.total ?? 0) : 0,
              showSizeChanger: false,
              onChange: (next) => setPagination({ groupId, page: next }),
            }}
            table={!canReadCatalog ? (
              <Alert
                type={authorization.error ? 'warning' : 'info'}
                showIcon
                style={{ margin: 12 }}
                title={authorization.error ?? (authorization.configured ? '授权后可选择天枢已发布的 MCP 版本。' : '当前部署未配置天枢目录访问。')}
                action={
                  authorization.error && authorization.standalone ? (
                    <Button size="small" type="link" href={authorization.standalone} target="_blank" rel="noreferrer">
                      打开独立玉衡入口
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <WorkspaceTable<TianshuMcpResource>
                rowKey="id"
                loading={catalog.isLoading}
                locale={{ emptyText: '天枢目录暂无已发布的 MCP 资源' }}
                dataSource={catalogRecords}
                columns={[
                  { title: '资源', dataIndex: 'displayName', fieldType: 'text', width: 200, strong: true },
                  { title: '资源键', dataIndex: 'resourceKey', fieldType: 'text', width: 180, mono: true },
                  { title: '所有者应用', dataIndex: 'appCode', fieldType: 'text', width: 150, mono: true },
                  { title: '天枢当前版本', dataIndex: 'currentVersionNo', fieldType: 'text', width: 130, mono: true },
                  {
                    title: '操作',
                    key: 'actions',
                    isAction: true,
                    width: 110,
                    render: (_, resource) => <Link to={workbench(resource.id)}>选择版本</Link>,
                  },
                ]}
              />
            )}
          />
        </div>
      )}
    </section>
  )
}
