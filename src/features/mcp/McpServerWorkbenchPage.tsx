import { useEmbeddedWorkbench, useWorkbenchLeaveGuard } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Form, Input, Space, Table, Tabs, Typography } from 'antd'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { gatewayApi, tianshuCatalogReadScope } from '../../api/gatewayApi'
import { isDigest, isSiId, type McpApiMapping, type TianshuMcpVersion } from '../../api/types'
import { useCapability } from '../../app/capabilities'
import { useTianshuCatalogGrant } from '../../auth/AuthContext'
import { tianshuConsoleLink, workspaceAuth } from '../../auth/authTransport'
import { LoadingBlock, QueryFailure } from '../../components/QueryState'
import { useWritableFields } from '../../permissions/FieldCatalog'
import { McpProtocolInspector } from './McpProtocolInspector'
import { McpRuntimeStatus } from './McpRuntimeStatus'
import { McpCapabilityPreview } from './McpCapabilityPreview'
import { McpApprovalPanel } from './McpApprovalPanel'
import { McpTasksPanel } from './McpTasksPanel'
import { McpToolsPanel } from './McpToolsPanel'
import { mappingFromPolicy } from './mcpValidation'

type MappingDraft = { policyId: string; enabled: boolean; mapping: McpApiMapping }
type MappingForm = { operationId: string; changeReason: string }

export const McpServerWorkbenchPage = () => {
  const { groupId = '', serverId = '' } = useParams()
  // Scope changes remount the editor and discard any partially selected mapping.
  return <McpServerWorkbench key={`${groupId}:${serverId}`} groupId={groupId} serverId={serverId} />
}

function McpServerWorkbench({ groupId, serverId }: { groupId: string; serverId: string }) {
  const { embedded, activeTabKey } = useEmbeddedWorkbench()
  const auth = useTianshuCatalogGrant()
  const actor = auth.actor
  const canRead = Boolean(actor && auth.hasScope(tianshuCatalogReadScope))
  const canWriteMapping = useCapability('yuheng.button.McpServerWorkbenchPage.canWriteMapping')
  const canWriteMappingFields = useWritableFields('GatewayDraftPolicyRequestDTO')
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [selectedVersion, selectVersion] = useState<TianshuMcpVersion>()
  const groups = useQuery({
    queryKey: ['yuheng-groups'], queryFn: ({ signal }) => gatewayApi.groups(signal),
  })
  const group = groups.data?.find(value => value.id === groupId && isSiId(serverId))
  const draft = useQuery({
    queryKey: ['draft', group?.id], enabled: Boolean(group), queryFn: ({ signal }) => gatewayApi.draft(group!.id, signal),
  })
  const scopeKey = [actor?.issuer, actor?.tenantId, actor?.subject, auth.epoch, group?.id, serverId]
  const resource = useQuery({
    queryKey: ['tianshu-mcp-resource', ...scopeKey], enabled: canRead && Boolean(group),
    queryFn: ({ signal }) => gatewayApi.tianshuMcpResource(actor!, group!, serverId, signal),
  })
  const versions = useQuery({
    queryKey: ['tianshu-mcp-versions', ...scopeKey, page], enabled: canRead && Boolean(resource.data),
    queryFn: ({ signal }) => gatewayApi.tianshuMcpVersions(actor!, resource.data!, page, signal),
  })
  const mappings: MappingDraft[] = []
  for (const policy of draft.data?.policies ?? []) {
    const mapping = mappingFromPolicy(policy)
    if (mapping?.siServer.resourceId === serverId && mapping.siServer.envCode === group?.env
      && mapping.siServer.namespaceCode === group.namespace) {
      mappings.push({ policyId: policy.policyId, enabled: policy.enabled, mapping })
    }
  }
  const selection = selectedVersion && versions.data?.records.find(version => version.id === selectedVersion.id
    && version.digestSha256 === selectedVersion.digestSha256)
  const canSave = Boolean(group && resource.data && selection && draft.data?.status === 'EDITABLE' && canRead
    && canWriteMapping && canWriteMappingFields)
  const saveMapping = useMutation({
    mutationFn: async ({operationId, changeReason}: MappingForm) => {
      const target = resource.data
      const revision = draft.data?.revision
      if (!canSave || !group || !target || !selection || revision === undefined || !isSiId(operationId)) {
        throw new Error('请重新选择 SI 版本与 API Operation')
      }
      const authority = workspaceAuth.tianshu.context.capture()
      const current = await gatewayApi.operation(operationId, authority.signal)
      authority.assertCurrent()
      if (!workspaceAuth.tianshu.hasScope(tianshuCatalogReadScope)) throw new Error('请重新授权天枢目录')
      const {operation} = current
      const definition = current.definitions.find(item => item.id === operation.currentDefinitionId && item.operationId === operationId)
      const exposure = definition?.attributes.mcpExposure as Record<string, unknown> | undefined
      if (operation.id !== operationId || !['HTTP', 'RPC'].includes(operation.protocol)
        || !['ACTIVE', 'DEPRECATED'].includes(operation.lifecycleStatus) || !['OPENAPI31', 'RPC_DESCRIPTOR'].includes(operation.sourceType)
        || !definition || !isDigest(definition.definitionSha256) || exposure?.registerMcp !== true
        || exposure.mcpServerCode !== target.resourceKey || (operation.protocol === 'HTTP' && definition.attributes.streaming === true)) {
        throw new Error('当前 Operation 未登记为此 SI Server 的可映射 API')
      }
      // The backend validates the registered current operation again and checks the original draft revision.
      const existing = mappings.find(item => item.mapping.sourceOperation.operationId === operationId)
      const sourceOperation = {operationId, operationKey: operation.operationKey, definitionDigest: definition.definitionSha256}
      const siServer = {resourceId: target.id, versionId: selection.id, versionNo: selection.versionNo, digestSha256: selection.digestSha256,
        bizCode: target.bizCode, namespaceCode: target.namespaceCode, envCode: target.envCode, ownerAppCode: target.appCode || undefined, resourceKey: target.resourceKey}
      await gatewayApi.savePolicy(group.id, existing?.policyId ?? crypto.randomUUID(), {
        policyType: 'MCP_API_MAPPING', policyScope: 'OPERATION', enabled: existing?.enabled ?? true, changeReason: changeReason.trim(),
        content: {siServer, sourceOperation, additionalPermissions: existing?.mapping.additionalPermissions ?? [],
          minimumRiskLevel: existing?.mapping.minimumRiskLevel, disabled: existing?.mapping.disabled ?? false},
      }, revision)
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({queryKey: ['draft', groupId]}),
      queryClient.invalidateQueries({queryKey: ['mcp-managed-tools', groupId]}),
      queryClient.invalidateQueries({queryKey: ['draft-diff', groupId]}),
    ]),
  })

  const workbenchTabKey = activeTabKey ?? JSON.stringify(['yuheng', 'yuheng.page.mcp.servers.serverId', groupId, serverId])
  useWorkbenchLeaveGuard(workbenchTabKey, {
    dirty: Boolean(selection || saveMapping.error),
    pendingMutation: saveMapping.isPending,
  })

  if (groups.isLoading || draft.isLoading) return <LoadingBlock />
  if (groups.error) return <QueryFailure error={groups.error} retry={() => void groups.refetch()} />
  if (!group) return <Alert type="warning" title="请从 MCP 目录选择玉衡分组与 SI 资源。" />
  if (draft.error) return <QueryFailure error={draft.error} retry={() => void draft.refetch()} />

  const pinned = mappings[0]?.mapping.siServer
  const target = canRead ? resource.data : undefined
  const resourceKey = pinned?.resourceKey ?? target?.resourceKey
  const link = tianshuConsoleLink(serverId)
  return (
    <section style={{ width: '100%', flex: '1 1 0%', minHeight: 0, overflowY: 'auto' }}>
      <Space className="page-title" align="center" wrap>
        <Link to={`/mcp/servers?${new URLSearchParams({group: group.id})}`}>返回 MCP 目录</Link>
        {!embedded && <Typography.Title level={2}>{target?.displayName ?? resourceKey ?? serverId}</Typography.Title>}
        {embedded && <Typography.Text strong>{target?.displayName ?? resourceKey ?? serverId}</Typography.Text>}
        {link && <a href={link} target="_blank" rel="noreferrer">在天枢查看定义</a>}
      </Space>
      <Space direction="vertical" className="full-width" size="large">
        <Card title="当前草稿的 API-to-tool 映射">
          {pinned && <McpProtocolInspector key={pinned.versionId} pin={pinned} />}
          <Table<MappingDraft> rowKey="policyId" dataSource={mappings} pagination={false} columns={[
            { title: 'Operation', render: (_, item) => item.mapping.sourceOperation.operationKey },
            { title: '定义摘要', render: (_, item) => item.mapping.sourceOperation.definitionDigest },
            { title: '固定版本', render: (_, item) => item.mapping.siServer.versionNo },
            { title: 'SI 版本摘要', render: (_, item) => item.mapping.siServer.digestSha256 },
            { title: '接入意图', render: (_, item) => item.enabled && !item.mapping.disabled ? '启用' : '禁用' },
          ]} />
        </Card>
        <Card title="天枢已发布版本">
          {!canRead ? <Space direction="vertical">
            <Typography.Text type="secondary">查看天枢版本需要独立目录授权。</Typography.Text>
            {auth.configured && !auth.embedded && <Button onClick={() => void auth.authorize()} loading={auth.pending}>授权天枢目录</Button>}
            {auth.error && <Alert type="warning" title={auth.error} />}
            {auth.error && auth.standalone && <a href={auth.standalone} target="_blank" rel="noreferrer">打开独立玉衡入口</a>}
          </Space> : resource.error || versions.error ? <QueryFailure error={resource.error ?? versions.error} /> :
            <Table<TianshuMcpVersion> rowKey="id" loading={resource.isLoading || versions.isLoading} dataSource={versions.data?.records ?? []}
              pagination={{current: page, pageSize: 20, total: versions.data?.page.total, showSizeChanger: false,
                onChange: next => { selectVersion(undefined); setPage(next) }}}
              columns={[
                {title: '版本', dataIndex: 'versionNo'}, {title: '摘要', dataIndex: 'digestSha256'}, {title: '发布时间（UTC）', dataIndex: 'publishedTime'},
                {title: '与草稿的关系', render: (_, version) => mappings.some(item => item.mapping.siServer.versionId === version.id
                  && item.mapping.siServer.digestSha256 === version.digestSha256) ? '已固定' : '未固定'},
                {title: '操作', render: (_, version) => canWriteMapping && canWriteMappingFields &&
                  <Button onClick={() => {saveMapping.reset(); selectVersion(version)}}>选择此版本</Button>},
              ]} />}
          {canSave && <Form<MappingForm> key={selection?.id} layout="vertical" onFinish={values => saveMapping.mutate(values)}>
            <Typography.Paragraph>固定版本 {selection?.versionNo}，摘要 <Typography.Text code>{selection?.digestSha256}</Typography.Text></Typography.Paragraph>
            <Form.Item name="operationId" label="API Operation ID" rules={[{required: true}, {pattern: /^[1-9][0-9]{0,18}$/}]}>
              <Input placeholder="从接口目录获取已登记的 Operation ID" />
            </Form.Item>
            <Form.Item name="changeReason" label="变更原因" rules={[{required: true, whitespace: true}]}><Input /></Form.Item>
            {saveMapping.error && <Alert type="error" title={saveMapping.error.message} />}
            {saveMapping.isSuccess && <Alert type="success" title="映射草稿已保存" />}
            <Button type="primary" htmlType="submit" loading={saveMapping.isPending}>保存映射草稿</Button>
          </Form>}
        </Card>
        <McpRuntimeStatus />
        {pinned && <McpCapabilityPreview key={draft.data?.revision} gatewayGroupId={group.id} />}
        {resourceKey && <Tabs items={[
          ...(pinned && draft.data ? [{key: 'tools', label: 'API-to-tool', children: <McpToolsPanel serverId={serverId}
            gatewayGroupId={group.id} draftRevision={draft.data.revision} writable={draft.data.status === 'EDITABLE'} />}] : []),
          {key: 'tasks', label: 'Tasks', children: <McpTasksPanel serverCode={resourceKey} />},
          {key: 'approvals', label: 'Approvals', children: <McpApprovalPanel serverCode={resourceKey} />},
        ]} />}
      </Space>
    </section>
  )
}
