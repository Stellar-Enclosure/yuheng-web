import { useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useQuery } from '@tanstack/react-query'
import { Alert, Card, Descriptions, Space, Typography } from 'antd'
import { Link, useParams } from 'react-router-dom'
import { gatewayApi } from '../../api/gatewayApi'
import { LoadingBlock, QueryFailure } from '../../components/QueryState'
import { hasNativeRelease, releaseOutcome } from '../releases/releaseState'

export const GatewayGroupDetailPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const { groupId = '' } = useParams()
  const base = `/yuheng-groups/${encodeURIComponent(groupId)}`
  const group = useQuery({
    queryKey: ['yuheng-group', groupId], enabled: Boolean(groupId),
    queryFn: ({signal}) => gatewayApi.group(groupId, signal),
  })
  const releases = useQuery({
    queryKey: ['releases', groupId], enabled: Boolean(groupId && group.data),
    queryFn: ({signal}) => gatewayApi.releases(groupId, signal),
  })
  if (group.isLoading) return <LoadingBlock />
  if (group.error || !group.data) return <QueryFailure error={group.error} retry={() => void group.refetch()} />

  const latest = releases.data?.find(hasNativeRelease)
  const outcome = latest ? releaseOutcome(latest) : 'HISTORICAL'
  const observation = !latest ? '当前集群观测未知'
    : latest.structuredDiff.exposureCount === 0 ? '该发布没有 URL 投影'
    : outcome === 'SUCCESS' ? '发布目标已取得对应集群证据'
    : outcome === 'DANGER' ? '发布未收敛，请查看状态与原因'
    : '尚待当前集群证据'
  return <section style={{ width: '100%', flex: '1 1 0%', minHeight: 0, overflowY: 'auto' }}>
    {!embedded && <Typography.Title level={2}>{group.data.displayName}</Typography.Title>}
    <Space direction="vertical" size="large" className="full-width">
      <Card title="分组配置">
        <Descriptions column={2}>
          <Descriptions.Item label="名称">{group.data.displayName}</Descriptions.Item>
          <Descriptions.Item label="Code">{group.data.gatewayGroupCode}</Descriptions.Item>
          <Descriptions.Item label="作用域">{group.data.env} / {group.data.namespace}</Descriptions.Item>
          <Descriptions.Item label="草稿启用状态">{group.data.enabled ? '启用草稿' : '停用草稿'}</Descriptions.Item>
          <Descriptions.Item label="分组版本">{group.data.revision}</Descriptions.Item>
        </Descriptions>
        <Space wrap>
          <Link to={`${base}/draft/routes`}>路由草稿</Link>
          <Link to={`${base}/draft/policies`}>策略草稿</Link>
          <Link to={`/mcp/servers?${new URLSearchParams({group: groupId})}`}>MCP 资源引用</Link>
        </Space>
      </Card>
      <Card title="接入发布">
        <Space direction="vertical" className="full-width">
          {releases.error ? <QueryFailure error={releases.error} retry={() => void releases.refetch()} />
            : releases.isLoading ? <LoadingBlock /> : <>
              {latest && <Link to={`${base}/releases/${encodeURIComponent(latest.id)}`}>Release {latest.id}</Link>}
              <Alert type={outcome === 'DANGER' ? 'warning' : 'info'} title={observation} />
            </>}
          <Link to={`${base}/releases`}>发布历史</Link>
        </Space>
      </Card>
    </Space>
  </section>
}
