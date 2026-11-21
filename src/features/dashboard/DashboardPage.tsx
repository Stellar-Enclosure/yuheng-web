import { useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useQuery } from '@tanstack/react-query'
import { Table, Typography } from 'antd'
import { Link, useSearchParams } from 'react-router-dom'
import { gatewayApi } from '../../api/gatewayApi'
import type { GatewayGroup } from '../../api/types'
import { GatewayScopeFilter } from '../../components/GatewayScopeFilter'
import { QueryFailure } from '../../components/QueryState'
import { readScopeSearchParams, writeScopeSearchParams } from '../../hooks/scopeSearchParams'

export const DashboardPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = readScopeSearchParams(searchParams, ['namespace', 'env'])
  const query = useQuery({queryKey: ['yuheng-groups'], queryFn: ({signal}) => gatewayApi.groups(signal)})
  const groups = query.data?.filter(group => (!filter.namespace || group.namespace === filter.namespace)
    && (!filter.env || group.env === filter.env))
  const groupPath = (group: GatewayGroup) => `/yuheng-groups/${encodeURIComponent(group.id)}`
  return <section style={{ width: '100%' }}>
    {!embedded && <Typography.Title level={2}>接入总览</Typography.Title>}
    <GatewayScopeFilter fields={['namespace', 'env']} value={filter}
      onChange={value => setSearchParams(writeScopeSearchParams(searchParams, value, ['namespace', 'env']))} />
    {query.error ? <QueryFailure error={query.error} retry={() => void query.refetch()} /> :
      <Table<GatewayGroup> rowKey="id" loading={query.isLoading} dataSource={groups ?? []} columns={[
        {title: '接入分组', render: (_, group) => <Link to={`${groupPath(group)}/overview`}>{group.displayName}</Link>},
        {title: '环境', dataIndex: 'env'}, {title: '命名空间', dataIndex: 'namespace'},
        {title: '草稿启用状态', render: (_, group) => group.enabled ? '启用' : '停用'},
        {title: '发布', render: (_, group) => <Link to={`${groupPath(group)}/releases`}>查看发布与观测</Link>},
      ]} />}
  </section>
}
