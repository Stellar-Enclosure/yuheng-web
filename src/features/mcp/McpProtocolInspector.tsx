import { useQuery } from '@tanstack/react-query'
import { Button, Descriptions, Space, Typography } from 'antd'
import { useState } from 'react'
import { gatewayApi, tianshuCatalogReadScope } from '../../api/gatewayApi'
import type { McpSiServerPin } from '../../api/types'
import { useTianshuCatalogGrant } from '../../auth/AuthContext'
import { JsonPanel } from '../../components/JsonPanel'
import { QueryFailure } from '../../components/QueryState'

export const McpProtocolInspector = ({ pin }: { pin: McpSiServerPin }) => {
  const grant = useTianshuCatalogGrant()
  const actor = grant.actor
  const [expanded, setExpanded] = useState(false)
  const authorized = Boolean(actor && grant.hasScope(tianshuCatalogReadScope))
  const protocol = useQuery({
    queryKey: ['tianshu-mcp-protocol', actor?.issuer, actor?.tenantId, actor?.subject, grant.epoch,
      pin.resourceId, pin.versionId, pin.digestSha256],
    enabled: expanded && authorized,
    queryFn: ({signal}) => gatewayApi.tianshuMcpProtocol(actor!, pin, signal),
  })
  const details = authorized ? protocol.data : undefined
  return <Space direction="vertical" className="full-width">
    <Descriptions size="small" column={{xs: 1, md: 2}}>
      <Descriptions.Item label="SI 资源 ID">{pin.resourceId}</Descriptions.Item>
      <Descriptions.Item label="固定版本 ID">{pin.versionId}</Descriptions.Item>
      <Descriptions.Item label="所有者应用">{pin.ownerAppCode ?? '—'}</Descriptions.Item>
      <Descriptions.Item label="作用域">{pin.bizCode} / {pin.namespaceCode} / {pin.envCode}</Descriptions.Item>
    </Descriptions>
    {authorized && !details && !protocol.error && <Button loading={protocol.isFetching} onClick={() => setExpanded(true)}>
      查看固定版本的协议示例
    </Button>}
    {authorized && protocol.error && <QueryFailure error={protocol.error} retry={() => void protocol.refetch()} />}
    {details && <>
      <Descriptions size="small" column={{xs: 1, md: 3}}>
        <Descriptions.Item label="传输">{details.transport}</Descriptions.Item>
        <Descriptions.Item label="协议版本">{details.version}</Descriptions.Item>
        <Descriptions.Item label="定义的端点">{details.endpoint ?? '—'}</Descriptions.Item>
      </Descriptions>
      <Typography.Text type="secondary">示例使用天枢固定版本的协议。运行调用由 MCP 执行服务授权。</Typography.Text>
      <JsonPanel title="Initialize 请求示例" value={{jsonrpc: '2.0', id: 1, method: 'initialize', params: {
        protocolVersion: details.version, capabilities: {}, clientInfo: {name: 'yuheng-inspector', version: '1.0.0'},
      }}} />
    </>}
  </Space>
}
