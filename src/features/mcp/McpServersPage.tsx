import { WorkspaceList, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Select, Space, Table, Typography } from 'antd'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { gatewayApi, tianshuCatalogReadScope } from '../../api/gatewayApi'
import type { McpSiServerPin, TianshuMcpResource } from '../../api/types'
import { useTianshuCatalogGrant } from '../../auth/AuthContext'
import { tianshuConsoleLink } from '../../auth/authTransport'
import { GatewayScopeFilter } from '../../components/GatewayScopeFilter'
import { LoadingBlock, QueryFailure } from '../../components/QueryState'
import { readScopeSearchParams, writeScopeSearchParams } from '../../hooks/scopeSearchParams'
import { mappingFromPolicy } from './mcpValidation'

export const McpServersPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = readScopeSearchParams(searchParams, ['env', 'namespace'])
  const selectedGroupId = searchParams.get('group')
  const [pagination, setPagination] = useState<{ groupId: string; page: number }>()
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
    queryKey: ['draft', groupId], enabled: Boolean(group),
    queryFn: ({ signal }) => gatewayApi.draft(groupId, signal),
  })
  const catalog = useQuery({
    queryKey: ['tianshu-mcp-catalog', actor?.issuer, actor?.tenantId, actor?.subject, authorization.epoch, groupId, page],
    enabled: canReadCatalog && Boolean(group),
    queryFn: ({ signal }) => gatewayApi.tianshuMcpCatalog(actor!, group!, page, signal),
  })

  if (groups.isLoading) return <LoadingBlock />
  if (groups.error) return <QueryFailure error={groups.error} retry={() => void groups.refetch()} />

  const pins = new Map<string, McpSiServerPin>()
  for (const policy of draft.data?.policies ?? []) {
    const pin = mappingFromPolicy(policy)?.siServer
    if (pin && pin.envCode === group?.env && pin.namespaceCode === group?.namespace) {
      pins.set(`${pin.resourceId}:${pin.versionId}:${pin.digestSha256}`, pin)
    }
  }
  const workbench = (id: string) => `/mcp/servers/${encodeURIComponent(groupId)}/${id}`
  const consoleLink = tianshuConsoleLink()
  return (
    <section style={{ width: '100%' }}>
      {!embedded && (
        <Space className="page-title" align="center" wrap>
          <Typography.Title level={2}>MCP Servers</Typography.Title>
        </Space>
      )}
      <WorkspaceList
        ariaLabel="MCP Servers"
        filters={(
          <Space align="center" wrap>
            <Select aria-label="Yuheng Group" value={group?.id} placeholder="选择 Yuheng Group" style={{ minWidth: 240 }}
              options={availableGroups.map(item => ({value: item.id, label: `${item.displayName} (${item.gatewayGroupCode})`}))}
              onChange={(id) => setSearchParams(new URLSearchParams({...Object.fromEntries(searchParams), group: id}))} />
            <GatewayScopeFilter fields={['env', 'namespace']} value={filters} onChange={(value) => {
              const next = writeScopeSearchParams(searchParams, value, ['env', 'namespace'])
              next.delete('group')
              setSearchParams(next)
            }} />
          </Space>
        )}
        toolbar={consoleLink ? <a href={consoleLink} target="_blank" rel="noreferrer">打开天枢 SI 目录</a> : undefined}
        pageState={{ loading: false, error: undefined, empty: false }}
        table={!group ? <Typography.Text type="secondary">当前作用域尚未配置 Yuheng Group。</Typography.Text> : (
          <Space direction="vertical" className="full-width" size="middle">
            <Card title="玉衡草稿中已固定的 SI 版本">
              {draft.error ? <QueryFailure error={draft.error} retry={() => void draft.refetch()} /> :
                <Table<McpSiServerPin> rowKey={pin => `${pin.resourceId}:${pin.versionId}:${pin.digestSha256}`}
                  loading={draft.isLoading} dataSource={[...pins.values()]} columns={[
                    {title: '资源', dataIndex: 'resourceKey'}, {title: '所属业务', dataIndex: 'bizCode'},
                    {title: '所有者应用', dataIndex: 'ownerAppCode'}, {title: '固定版本', dataIndex: 'versionNo'},
                    {title: '版本摘要', dataIndex: 'digestSha256'},
                    {title: '操作', render: (_, pin) => <Link to={workbench(pin.resourceId)}>工作台</Link>},
                  ]} />}
            </Card>
            <Card title="天枢 MCP 目录">
              {!canReadCatalog ? <Space direction="vertical">
                <Typography.Text type="secondary">{authorization.configured ? '授权后可选择天枢已发布的 MCP 版本。' : '当前部署未配置天枢目录访问。'}</Typography.Text>
                {authorization.configured && !authorization.embedded && <Button loading={authorization.pending} onClick={() => void authorization.authorize()}>授权天枢目录</Button>}
                {authorization.error && <Alert type="warning" title={authorization.error} />}
                {authorization.error && authorization.standalone && <a href={authorization.standalone} target="_blank" rel="noreferrer">打开独立玉衡入口</a>}
              </Space> : catalog.error ? <QueryFailure error={catalog.error} retry={() => void catalog.refetch()} /> :
                <Table<TianshuMcpResource> rowKey="id" loading={catalog.isLoading} dataSource={catalog.data?.records ?? []}
                  pagination={{current: page, pageSize: 20, total: catalog.data?.page.total, showSizeChanger: false,
                    onChange: next => setPagination({groupId, page: next})}}
                  columns={[
                    {title: '资源', dataIndex: 'displayName'}, {title: '资源键', dataIndex: 'resourceKey'},
                    {title: '所有者应用', dataIndex: 'appCode'}, {title: '天枢当前版本', dataIndex: 'currentVersionNo'},
                    {title: '操作', render: (_, resource) => <Link to={workbench(resource.id)}>选择版本</Link>},
                  ]} />}
            </Card>
          </Space>
        )}
      />
    </section>
  )
}
