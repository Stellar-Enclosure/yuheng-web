import { ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useWritableFields } from '../../permissions/FieldCatalog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Descriptions,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd'
import { useMemo, useState } from 'react'
import { gatewayApi } from '../../api/gatewayApi'
import type { McpManagedTool, McpToolRiskLevel } from '../../api/types'
import { useCapability } from '../../app/capabilities'
import { QueryFailure } from '../../components/QueryState'

type OverrideForm = {
  additionalPermissions: string[]
  minimumRiskLevel: McpToolRiskLevel
  disabled: boolean
  changeReason: string
}

const riskLevels: McpToolRiskLevel[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']
const riskOptions = riskLevels.map((level) => ({ value: level, label: level }))
const protocolOptions = [
  { value: 'HTTP', label: 'HTTP' },
  { value: 'RPC', label: 'RPC' },
]
const riskRank = (riskLevel: McpToolRiskLevel): number => riskLevels.indexOf(riskLevel)
const riskColor = (riskLevel: McpToolRiskLevel): string => ({
  LOW: 'green',
  MEDIUM: 'orange',
  HIGH: 'red',
  CRITICAL: 'magenta',
})[riskLevel]

const permissionTags = (permissions: string[]) => permissions.length > 0
  ? <Space wrap={false} size={4}>{permissions.map((permission) => <Tag key={permission} style={{ margin: 0 }}>{permission}</Tag>)}</Space>
  : <Typography.Text type="secondary">无</Typography.Text>

export const McpToolsPanel = ({ serverId, gatewayGroupId, draftRevision, writable = true }: {
  serverId: string
  gatewayGroupId: string
  draftRevision: number
  writable?: boolean
}) => {
  const canWriteFieldsWritable = useWritableFields('McpManagedToolOverrideRequestDTO', 'McpToolMutationRequestDTO')
  const canWrite = useCapability('yuheng.button.McpToolsPanel.canWrite') && canWriteFieldsWritable && writable
  const queryClient = useQueryClient()
  const [messageApi, messageContext] = message.useMessage()
  const [form] = Form.useForm<OverrideForm>()
  const [editing, setEditing] = useState<McpManagedTool>()
  const [schemaTool, setSchemaTool] = useState<McpManagedTool>()
  const [draftKeyword, setDraftKeyword] = useState('')
  const [keyword, setKeyword] = useState('')
  const [protocolFilter, setProtocolFilter] = useState<string | undefined>()
  const [riskFilter, setRiskFilter] = useState<McpToolRiskLevel | undefined>()
  const [enabledFilter, setEnabledFilter] = useState<boolean | undefined>()
  const [pageNo, setPageNo] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const tools = useQuery({
    queryKey: ['mcp-managed-tools', gatewayGroupId, serverId],
    queryFn: ({ signal }) => gatewayApi.mcpManagedTools(gatewayGroupId, serverId, signal),
  })
  const invalidateTools = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['mcp-managed-tools', gatewayGroupId] }),
      queryClient.invalidateQueries({ queryKey: ['draft', gatewayGroupId] }),
      queryClient.invalidateQueries({ queryKey: ['draft-diff', gatewayGroupId] }),
    ])
  }
  const save = useMutation({
    mutationFn: (values: OverrideForm) => {
      if (!canWrite || !editing) throw new Error('当前草稿不可修改')
      const additionalPermissions = [...new Set(values.additionalPermissions ?? [])]
        .filter((permission) => !editing.codePermissions.includes(permission))
        .sort()
      const removedPermission = editing.additionalPermissions.find(
        (permission) => !additionalPermissions.includes(permission),
      )
      if (removedPermission) throw new Error(`Override 只能追加权限，不能移除 ${removedPermission}`)
      const currentMinimumRisk = editing.minimumRiskLevel ?? editing.codeRiskLevel
      if (riskRank(values.minimumRiskLevel) < riskRank(currentMinimumRisk)) {
        throw new Error('Override 只能提高最低风险，不能降低当前最低风险')
      }
      const riskOverride = !editing.minimumRiskLevel && values.minimumRiskLevel === editing.codeRiskLevel
        ? undefined
        : values.minimumRiskLevel
      if (additionalPermissions.length === 0 && !riskOverride && !values.disabled) {
        throw new Error('请至少设置一项严格 Override，或使用“恢复注解默认”')
      }
      return gatewayApi.updateMcpManagedToolOverride(editing.toolId, {
        gatewayGroupId,
        additionalPermissions,
        minimumRiskLevel: riskOverride,
        enabled: values.disabled ? false : undefined,
        expectedRevision: editing.overrideRevision,
        expectedDraftRevision: draftRevision,
        changeReason: values.changeReason,
      })
    },
    onSuccess: async () => {
      setEditing(undefined)
      form.resetFields()
      await invalidateTools()
      void messageApi.success('Managed Tool Override 已保存')
    },
  })
  const reset = useMutation({
    mutationFn: (tool: McpManagedTool) => gatewayApi.deleteMcpManagedToolOverride(tool.toolId, {
      gatewayGroupId,
      expectedRevision: tool.overrideRevision,
      expectedDraftRevision: draftRevision,
      changeReason: 'Restore annotation-defined Managed Tool defaults from Admin Web',
    }),
    onSuccess: async () => {
      await invalidateTools()
      void messageApi.success('Managed Tool 已恢复注解默认')
    },
  })

  const filteredTools = useMemo(() => {
    const list = tools.data ?? []
    const needle = keyword.trim().toLowerCase()
    return list.filter((tool) =>
      (!protocolFilter || tool.operationProtocol === protocolFilter)
        && (!riskFilter || tool.effectiveRiskLevel === riskFilter)
        && (enabledFilter === undefined || tool.enabled === enabledFilter)
        && (!needle || `${tool.name} ${tool.toolId} ${tool.operationKey} ${tool.description ?? ''}`.toLowerCase().includes(needle)),
    )
  }, [enabledFilter, keyword, protocolFilter, riskFilter, tools.data])

  const pagedTools = useMemo(() => {
    const start = (pageNo - 1) * pageSize
    return filteredTools.slice(start, start + pageSize)
  }, [filteredTools, pageNo, pageSize])

  const openOverride = (tool: McpManagedTool) => {
    save.reset()
    setEditing(tool)
    form.setFieldsValue({
      additionalPermissions: tool.additionalPermissions,
      minimumRiskLevel: tool.minimumRiskLevel ?? tool.codeRiskLevel,
      disabled: !tool.enabled,
      changeReason: '',
    })
  }

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 420 }}>
      {messageContext}
      {tools.error && <QueryFailure error={tools.error} retry={() => void tools.refetch()} />}
      {reset.error && <QueryFailure error={reset.error} />}
      <div style={{ flex: '1 1 0%', minHeight: 360, display: 'flex', flexDirection: 'column' }}>
        <WorkspaceList
          ariaLabel="Managed Tools"
          preserveTableOnEmpty
          search={{
            onSearch: () => {
              setKeyword(draftKeyword.trim())
              setPageNo(1)
            },
            onReset: () => {
              setDraftKeyword('')
              setKeyword('')
              setProtocolFilter(undefined)
              setRiskFilter(undefined)
              setEnabledFilter(undefined)
              setPageNo(1)
            },
            loading: tools.isFetching,
            items: [
              <Input
                key="keyword"
                allowClear
                aria-label="Tool 搜索"
                placeholder="Tool 名称 / ID / Operation Key"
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
                key="protocol"
                allowClear
                style={{ width: '100%' }}
                aria-label="协议筛选"
                placeholder="协议"
                value={protocolFilter}
                onChange={(value) => {
                  setProtocolFilter(value)
                  setPageNo(1)
                }}
                options={protocolOptions}
              />,
              <Select
                key="risk"
                allowClear
                style={{ width: '100%' }}
                aria-label="风险等级筛选"
                placeholder="生效风险"
                value={riskFilter}
                onChange={(value) => {
                  setRiskFilter(value)
                  setPageNo(1)
                }}
                options={riskOptions}
              />,
              <Select
                key="enabled"
                allowClear
                style={{ width: '100%' }}
                aria-label="运行状态筛选"
                placeholder="运行状态"
                value={enabledFilter}
                onChange={(value) => {
                  setEnabledFilter(value)
                  setPageNo(1)
                }}
                options={[
                  { value: true, label: 'ENABLED' },
                  { value: false, label: 'DISABLED' },
                ]}
              />,
            ],
          }}
          actions={(
            <Space wrap>
              <Button
                icon={<ReloadOutlined aria-hidden="true" />}
                loading={tools.isFetching}
                onClick={() => void tools.refetch()}
              >
                刷新
              </Button>
            </Space>
          )}
          pageState={{ loading: false, error: null, empty: false }}
          pagination={{
            mode: 'page',
            current: pageNo,
            pageSize,
            total: filteredTools.length,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50],
            onChange: (nextPage, nextSize) => {
              if (nextSize !== pageSize) {
                setPageSize(nextSize)
                setPageNo(1)
              } else {
                setPageNo(nextPage)
              }
            },
          }}
          table={(
            <WorkspaceTable<McpManagedTool>
              rowKey="toolId"
              loading={tools.isLoading}
              locale={{ emptyText: '暂无 Managed Tool' }}
              dataSource={pagedTools}
              columns={[
                {
                  title: 'Tool',
                  dataIndex: 'name',
                  fieldType: 'text',
                  width: 240,
                  fixed: 'left',
                  render: (_, tool) => (
                    <Space size={6} wrap={false}>
                      <Typography.Text strong>{tool.name}</Typography.Text>
                      <Typography.Text code>{tool.toolId}</Typography.Text>
                      <Typography.Text type="secondary">{tool.description || '无描述'}</Typography.Text>
                    </Space>
                  ),
                },
                {
                  title: 'Protocol / Operation',
                  dataIndex: 'operationKey',
                  fieldType: 'text',
                  width: 260,
                  render: (_, tool) => (
                    <Space size={6} wrap={false}>
                      <Tag style={{ margin: 0 }}>{tool.operationProtocol}</Tag>
                      <Typography.Text code>{tool.operationKey}</Typography.Text>
                    </Space>
                  ),
                },
                {
                  title: 'Server',
                  dataIndex: 'serverCode',
                  fieldType: 'text',
                  width: 180,
                  render: (_, tool) => (
                    <Space size={6} wrap={false}>
                      <Typography.Text>{tool.serverCode}</Typography.Text>
                      {tool.serverId !== tool.codeServerId && (
                        <Typography.Text type="secondary">代码默认：{tool.codeServerCode}</Typography.Text>
                      )}
                    </Space>
                  ),
                },
                {
                  title: 'Permissions',
                  key: 'permissions',
                  fieldType: 'text',
                  width: 300,
                  filterValue: (tool) => [...tool.codePermissions, ...tool.effectivePermissions].join(' '),
                  render: (_, tool) => (
                    <Space size={6} wrap={false}>
                      <Typography.Text type="secondary">Code:</Typography.Text>
                      {permissionTags(tool.codePermissions)}
                      <Typography.Text type="secondary">Effective:</Typography.Text>
                      {permissionTags(tool.effectivePermissions)}
                    </Space>
                  ),
                },
                {
                  title: 'Risk',
                  dataIndex: 'effectiveRiskLevel',
                  fieldType: 'enum',
                  width: 220,
                  filterOptions: riskOptions,
                  render: (_, tool) => (
                    <Space size={6} wrap={false}>
                      <span>Code <Tag color={riskColor(tool.codeRiskLevel)} style={{ margin: 0 }}>{tool.codeRiskLevel}</Tag></span>
                      <span>Effective <Tag color={riskColor(tool.effectiveRiskLevel)} style={{ margin: 0 }}>{tool.effectiveRiskLevel}</Tag></span>
                    </Space>
                  ),
                },
                {
                  title: 'Runtime',
                  dataIndex: 'enabled',
                  fieldType: 'enum',
                  width: 180,
                  filterOptions: [
                    { value: true, label: 'ENABLED' },
                    { value: false, label: 'DISABLED' },
                  ],
                  render: (_, tool) => (
                    <Space size={6} wrap={false}>
                      <Tag color={tool.enabled ? 'green' : 'default'} style={{ margin: 0 }}>
                        {tool.enabled ? 'ENABLED' : 'DISABLED'}
                      </Tag>
                      <Typography.Text type="secondary">
                        {tool.idempotent ? 'Idempotent' : 'Non-idempotent'}
                      </Typography.Text>
                    </Space>
                  ),
                },
                {
                  title: '操作',
                  key: 'actions',
                  isAction: true,
                  width: 260,
                  render: (_, tool) => (
                    <>
                      <Button size="small" type="link" onClick={() => setSchemaTool(tool)}>查看 Schema</Button>
                      <Button size="small" type="link" disabled={!canWrite} onClick={() => openOverride(tool)}>严格 Override</Button>
                      <Popconfirm
                        title="恢复注解默认？"
                        description="这会清除该 Tool 的全部 Admin Override。"
                        onConfirm={() => { if (canWrite) reset.mutate(tool) }}
                      >
                        <Button
                          size="small"
                          type="link"
                          disabled={!canWrite || tool.overrideRevision === 0 || !(tool.additionalPermissions.length || tool.minimumRiskLevel || !tool.enabled)}
                        >
                          恢复默认
                        </Button>
                      </Popconfirm>
                    </>
                  ),
                },
              ]}
            />
          )}
        />
      </div>
      <Modal
        title="Managed Tool Schema"
        open={Boolean(schemaTool)}
        width={860}
        footer={null}
        onCancel={() => setSchemaTool(undefined)}
        destroyOnHidden
      >
        {schemaTool && (
          <Tabs
            items={[
              {
                key: 'input',
                label: 'Input Schema',
                children: (
                  <pre style={{ maxHeight: 520, overflow: 'auto' }}>
                    {JSON.stringify(schemaTool.inputSchema, null, 2)}
                  </pre>
                ),
              },
              {
                key: 'output',
                label: 'Output Schema',
                children: (
                  <pre style={{ maxHeight: 520, overflow: 'auto' }}>
                    {JSON.stringify(schemaTool.outputSchema, null, 2)}
                  </pre>
                ),
              },
            ]}
          />
        )}
      </Modal>
      <Modal
        title="Managed Tool 严格 Override"
        open={Boolean(editing)}
        width={680}
        onCancel={() => setEditing(undefined)}
        onOk={() => form.submit()}
        confirmLoading={save.isPending}
        destroyOnHidden
      >
        {save.error && <QueryFailure error={save.error} />}
        {editing && (
          <>
            <Descriptions size="small" column={1} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Tool">{editing.name}</Descriptions.Item>
              <Descriptions.Item label="Operation">{editing.operationKey}</Descriptions.Item>
              <Descriptions.Item label="代码权限">
                {permissionTags(editing.codePermissions)}
              </Descriptions.Item>
              <Descriptions.Item label="代码风险">
                <Tag color={riskColor(editing.codeRiskLevel)}>{editing.codeRiskLevel}</Tag>
              </Descriptions.Item>
            </Descriptions>
            <Form disabled={!canWrite} form={form} layout="vertical" onFinish={(values) => { if (canWrite) { save.mutate(values) } }}>
              <Form.Item name="additionalPermissions" label="追加权限">
                <Select
                  mode="tags"
                  tokenSeparators={[',']}
                  options={editing.additionalPermissions.map((permission) => ({
                    value: permission,
                    label: permission,
                  }))}
                />
              </Form.Item>
              <Form.Item name="minimumRiskLevel" label="最低风险" rules={[{ required: true }]}>
                <Select options={riskLevels
                  .filter((riskLevel) => riskRank(riskLevel) >= riskRank(
                    editing.minimumRiskLevel ?? editing.codeRiskLevel,
                  ))
                  .map((riskLevel) => ({ value: riskLevel, label: riskLevel }))}
                />
              </Form.Item>
              <Form.Item name="disabled" label="禁用 Tool" valuePropName="checked">
                <Switch disabled={!editing.enabled} />
              </Form.Item>
              <Form.Item name="changeReason" label="变更原因" rules={[{ required: true }]}>
                <Input.TextArea />
              </Form.Item>
            </Form>
          </>
        )}
      </Modal>
    </section>
  )
}
