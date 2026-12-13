import { useEmbeddedWorkbench, useWorkbenchLeaveGuard } from '@stellar-enclosure/stellar-enclosure-web-shared'
import {useWritableFields} from '../../permissions/FieldCatalog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Checkbox,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Typography,
  message,
} from 'antd'
import { useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { GatewayApiError } from '../../api/client'
import { gatewayApi } from '../../api/gatewayApi'
import type {
  DraftPolicy,
  DraftRoute,
} from '../../api/types'
import { JsonPanel } from '../../components/JsonPanel'
import { LoadingBlock, QueryFailure } from '../../components/QueryState'
import { useCapability } from '../../app/capabilities'
import { mappingFromPolicy } from '../mcp/mcpValidation'
import { validatePublicationMatch, validatePublicRoute } from './routeValidation'
import {
  ciliumMethods, ciliumRouteDescription, historicalRouteFields, readRouteForm, writeCanonicalRoute, type RouteFormValues,
} from './routeTransport'

const applicationPolicyTypes = ['AUTHENTICATION', 'SECURITY']
const overrideTitles = new Map([
  ['CLOSED_OVERRIDE', '当前 URL 保持关闭'],
  ['WITHDRAWN_OVERRIDE', '当前 URL 已终态撤回'],
])

const json = (value: string): Record<string, unknown> => {
  const parsed = JSON.parse(value) as unknown
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    throw new Error('内容必须是 JSON Object')
  }
  return parsed as Record<string, unknown>
}

type PolicyEditorValues = {
  policyId: string
  policyType: string
  policyScope: string
  enabled: boolean
  changeReason: string
  approvedContent: string
}

type RouteEditorValues = RouteFormValues & {
  routeId: string
  operationId: string
  enabled: boolean
  changeReason: string
}

type RouteSaveRequest = {
  editorSession: number
  values: RouteEditorValues
  expectedRevision: number
  yamlManaged: boolean
}

type RouteOperationState = {
  operationId: string
  protocol?: string
  externalAccessible?: boolean
  loading: boolean
  error?: string
}

export const DraftPage = () => {
  const { groupId = '' } = useParams()
  const location = useLocation()
  const variant = location.pathname.endsWith('/policies') ? 'policies' : 'routes'
  return <DraftPageInner key={`${groupId}:${variant}`} groupId={groupId} variant={variant} />
}

const DraftPageInner = ({
  groupId,
  variant,
}: {
  groupId: string
  variant: 'routes' | 'policies'
}) => {
  const { embedded, activeTabKey } = useEmbeddedWorkbench()
  const queryClient = useQueryClient()
  const canWriteFieldsWritable = useWritableFields('GatewayDraftMutationRequestDTO', 'GatewayDraftRouteRequestDTO', 'GatewayDraftPolicyRequestDTO')
  const canEditDraft = useCapability('yuheng.button.DraftPage.canWrite') && canWriteFieldsWritable
  const [routeForm] = Form.useForm<RouteEditorValues>()
  const [policyForm] = Form.useForm<PolicyEditorValues>()
  const [routeOpen, setRouteOpen] = useState(false)
  const [policyOpen, setPolicyOpen] = useState(false)
  const [routeOperation, setRouteOperation] = useState<RouteOperationState>()
  const [validatingRoute, setValidatingRoute] = useState(false)
  const [activeEditorSession, setActiveEditorSession] = useState(0)
  const [legacyFields, setLegacyFields] = useState<string[]>([])
  const [editingRouteId, setEditingRouteId] = useState<string>()
  const [localConflict, setLocalConflict] = useState<GatewayApiError>()
  const operationRequest = useRef(0)
  const routeValidationRequest = useRef(0)
  const editorSession = useRef(0)
  const routeBaseline = useRef<{ revision: number; yamlManaged: boolean } | null>(null)
  const policyRevision = useRef<number>(0)
  const draft = useQuery({
    queryKey: ['draft', groupId],
    queryFn: ({ signal }) => gatewayApi.draft(groupId, signal),
    enabled: Boolean(groupId),
  })
  const diff = useQuery({
    queryKey: ['draft-diff', groupId],
    queryFn: ({ signal }) => gatewayApi.draftDiff(groupId, signal),
    enabled: Boolean(groupId),
  })
  const canWrite = canEditDraft && draft.data?.status === 'EDITABLE'
  const saveRoute = useMutation({
    mutationFn: ({ values, expectedRevision, yamlManaged }: RouteSaveRequest) =>
      gatewayApi.saveRoute(
        groupId,
        values.routeId,
        {
          operationId: values.operationId,
          content: writeCanonicalRoute(values, yamlManaged),
          enabled: values.enabled,
          changeReason: values.changeReason,
        },
        expectedRevision,
      ),
    onSuccess: async (_, request) => {
      if (request.editorSession === editorSession.current) {
        closeRoute()
        setLocalConflict(undefined)
      }
      await queryClient.invalidateQueries({ queryKey: ['draft', groupId] })
      await queryClient.invalidateQueries({ queryKey: ['draft-diff', groupId] })
      void message.success('Route 已保存')
    },
    onError: (error, request) => {
      if (error instanceof GatewayApiError && error.status === 409) {
        if (request.editorSession === editorSession.current) {
          setLocalConflict(error)
        }
        return
      }
      void message.error('Route 保存失败，请检查表单和服务端校验结果')
    },
  })
  const savePolicy = useMutation({
    mutationFn: (values: PolicyEditorValues) =>
      gatewayApi.savePolicy(
        groupId,
        values.policyId,
        {
          policyType: values.policyType,
          policyScope: values.policyScope,
          content: json(values.approvedContent),
          enabled: values.enabled,
          changeReason: values.changeReason,
        },
        policyRevision.current,
      ),
    onSuccess: async () => {
      setPolicyOpen(false)
      setLocalConflict(undefined)
      await queryClient.invalidateQueries({ queryKey: ['draft', groupId] })
      await queryClient.invalidateQueries({ queryKey: ['draft-diff', groupId] })
      void message.success('Policy 已保存')
    },
    onError: (error) => {
      if (error instanceof GatewayApiError && error.status === 409) {
        setLocalConflict(error)
      }
    },
  })
  const deleteRoute = useMutation({
    mutationFn: (route: DraftRoute) =>
      gatewayApi.deleteRoute(
        groupId,
        route.routeId,
        draft.data!.revision,
        'Delete route from Yuheng Admin Web',
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['draft', groupId] })
      await queryClient.invalidateQueries({ queryKey: ['draft-diff', groupId] })
      void message.success('Route 已删除')
    },
  })
  const deletePolicy = useMutation({
    mutationFn: (policy: DraftPolicy) =>
      gatewayApi.deletePolicy(
        groupId,
        policy.policyId,
        draft.data!.revision,
        'Delete policy from Yuheng Admin Web',
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['draft', groupId] })
      await queryClient.invalidateQueries({ queryKey: ['draft-diff', groupId] })
      void message.success('Policy 已删除')
    },
  })

  const loadRouteOperation = async (rawOperationId: string) => {
    const operationId = rawOperationId.trim()
    const request = ++operationRequest.current
    if (!operationId) {
      setRouteOperation(undefined)
      return
    }
    setRouteOperation({ operationId, loading: true })
    try {
      const detail = await gatewayApi.operation(operationId)
      if (request !== operationRequest.current) return
      setRouteOperation({
        operationId,
        protocol: detail.operation.protocol.toUpperCase(),
        externalAccessible: detail.operation.externalAccessible,
        loading: false,
      })
    } catch {
      if (request !== operationRequest.current) return
      setRouteOperation({
        operationId,
        loading: false,
        error: '无法从服务端读取 Operation 协议，请确认 Operation ID。',
      })
    }
  }

  const advanceEditorSession = () => {
    const nextSession = editorSession.current + 1
    editorSession.current = nextSession
    setActiveEditorSession(nextSession)
  }

  const openNewRoute = () => {
    advanceEditorSession()
    operationRequest.current += 1
    routeValidationRequest.current += 1
    setValidatingRoute(false)
    routeBaseline.current = {revision: draft.data!.revision, yamlManaged: false}
    setLegacyFields([])
    setEditingRouteId(undefined)
    setRouteOperation(undefined)
    routeForm.resetFields()
    routeForm.setFieldsValue({
      httpMethod: 'GET',
      pathMatchType: 'EXACT',
      enabled: true,
    })
    setRouteOpen(true)
  }

  const openExistingRoute = (route: DraftRoute) => {
    advanceEditorSession()
    routeValidationRequest.current += 1
    setValidatingRoute(false)
    const values = readRouteForm(route.routeContent)
    routeBaseline.current = {revision: draft.data!.revision, yamlManaged: route.routeContent.yuhengRouteSource === 'YAML'}
    setLegacyFields(historicalRouteFields(route.routeContent))
    setEditingRouteId(route.routeId)
    routeForm.resetFields()
    routeForm.setFieldsValue({
      ...values,
      routeId: route.routeId,
      operationId: route.operationId,
      enabled: route.enabled,
      changeReason: 'Edit route from Yuheng Admin Web',
    })
    setRouteOpen(true)
    void loadRouteOperation(route.operationId)
  }

  const closeRoute = () => {
    advanceEditorSession()
    operationRequest.current += 1
    routeValidationRequest.current += 1
    setValidatingRoute(false)
    setRouteOpen(false)
    routeBaseline.current = null
    setRouteOperation(undefined)
  }

  const submitRoute = async (values: RouteEditorValues) => {
    const baseline = routeBaseline.current
    if (!canWrite || !baseline || (legacyFields.length > 0 && !values.confirmMigration)) return
    const currentEditorSession = editorSession.current
    const operationId = values.operationId.trim()
    const request = ++operationRequest.current
    const validationRequest = ++routeValidationRequest.current
    const isCurrentValidation = () => (
      request === operationRequest.current
      && validationRequest === routeValidationRequest.current
      && currentEditorSession === editorSession.current
      && routeForm.getFieldValue('operationId')?.trim() === operationId
    )
    setValidatingRoute(true)
    setLocalConflict(undefined)
    try {
      const detail = await gatewayApi.operation(operationId)
      if (!isCurrentValidation()) return
      const operationProtocol = detail.operation.protocol.toUpperCase()
      setRouteOperation({
        operationId,
        protocol: operationProtocol,
        externalAccessible: detail.operation.externalAccessible,
        loading: false,
      })
      const candidate: RouteEditorValues = {
        ...values,
        operationId,
        operationProtocol,
      }
      const issues = validatePublicationMatch(candidate)
      const accessIssue = validatePublicRoute(detail.operation.externalAccessible)
      if (accessIssue) issues.push({path: 'operationId', code: 'EXTERNAL_ACCESS_DENIED', message: accessIssue})
      if (issues.length) {
        routeForm.setFields(issues.map((issue) => ({
          name: issue.path,
          errors: [issue.message],
        })))
        return
      }
      saveRoute.mutate({
        editorSession: currentEditorSession,
        values: candidate,
        expectedRevision: baseline.revision,
        yamlManaged: baseline.yamlManaged,
      })
    } catch {
      if (!isCurrentValidation()) return
      setRouteOperation({
        operationId,
        loading: false,
        error: '无法从服务端读取 Operation 协议，请确认 Operation ID。',
      })
      void message.error('无法读取 Operation，Route 未保存')
    } finally {
      if (isCurrentValidation()) {
        setValidatingRoute(false)
      }
    }
  }

  const active = variant
  const draftPageId = variant === 'policies'
    ? 'yuheng.page.yuheng.groups.groupId.draft.policies'
    : 'yuheng.page.yuheng.groups.groupId.draft.routes'
  const draftTabKey = activeTabKey ?? JSON.stringify(['yuheng', draftPageId, groupId])
  useWorkbenchLeaveGuard(draftTabKey, {
    dirty: routeOpen || policyOpen || Boolean(localConflict),
    pendingMutation:
      saveRoute.isPending || savePolicy.isPending || deleteRoute.isPending || deletePolicy.isPending,
  })
  const watchedRoute = Form.useWatch([], routeForm) as Partial<RouteEditorValues> | undefined
  const currentOperationId = watchedRoute?.operationId?.trim()
  const currentOperation = routeOperation?.operationId === currentOperationId
    ? routeOperation
    : undefined
  const operationReady = Boolean(
    currentOperation?.protocol === 'HTTP' && currentOperation.externalAccessible && !currentOperation.loading && !currentOperation.error,
  )
  const currentEditorSaving = Boolean(
    saveRoute.isPending
    && saveRoute.variables?.editorSession === activeEditorSession,
  )
  const routeFormDisabled = !canWrite || validatingRoute || currentEditorSaving
  const issues = diff.data?.revision === draft.data?.revision ? diff.data?.exposureIssues ?? [] : []
  const openPolicy = (row?: DraftPolicy) => {
    if (!canWrite || (row && !applicationPolicyTypes.includes(row.policyType))) return
    policyRevision.current = draft.data!.revision
    policyForm.resetFields()
    if (row) policyForm.setFieldsValue({policyId: row.policyId, policyType: row.policyType, policyScope: row.policyScope,
      approvedContent: JSON.stringify(row.policyContent, null, 2), enabled: row.enabled, changeReason: 'Edit application policy'})
    setPolicyOpen(true)
  }

  if (draft.isLoading) return <LoadingBlock />
  if (draft.error || !draft.data) return <QueryFailure error={draft.error} />
  return (
    <section style={{ width: '100%', flex: '1 1 0%', minHeight: 0, overflowY: 'auto' }}>
      {!embedded && <Typography.Title level={2}>Draft 工作区</Typography.Title>}
      <Space direction="vertical" className="full-width">
        <Alert
          type="info"
          showIcon
          title={`当前 Revision：${draft.data.revision}。保存会校验打开表单时的版本。`}
        />
        {localConflict && (
          <Alert
            type="error"
            showIcon
            title="Draft 已被其他操作者修改"
            description={`服务端 Revision：${localConflict.currentRevision ?? '未知'}。本地表单仍保留，请比较后手工处理。`}
          />
        )}
        <Tabs
          activeKey={active}
          items={[
            {
              key: 'routes',
              label: 'Routes',
              children: (
                <Card
                  extra={<Button type="primary" disabled={!canWrite} onClick={openNewRoute}>新增 Route</Button>}
                >
                  <Table<DraftRoute>
                    rowKey="routeId"
                    dataSource={draft.data.routes}
                    scroll={{ x: 900 }}
                    columns={[
                      { title: 'Route ID', dataIndex: 'routeId' },
                      { title: 'Operation ID', dataIndex: 'operationId' },
                      { title: 'Host / Method / Path', render: (_, row) => {
                        const match = readRouteForm(row.routeContent)
                        return [match.host, match.httpMethod, match.pathPattern].filter(Boolean).join(' ')
                      } },
                      { title: '草稿配置', render: (_, row) => historicalRouteFields(row.routeContent).length
                        ? '历史配置' : row.enabled ? '草稿启用' : '草稿禁用' },
                      { title: '发布校验', render: (_, row) => {
                        const path = `routes.${row.routeId}`
                        const results = issues.filter(issue => issue.path === path || issue.path?.startsWith(path + '.'))
                        return results.length ? <Space direction="vertical">{results.map(issue => <Typography.Text
                          key={`${issue.path}:${issue.code}`} type={overrideTitles.has(issue.code) ? 'warning' : 'secondary'}>
                          {overrideTitles.get(issue.code) ?? `${issue.code} · ${issue.message}`}
                        </Typography.Text>)}</Space> : '—'
                      } },
                      {
                        title: '操作',
                        render: (_, row) => (
                          <Space>
                            <Button
                              disabled={!canWrite}
                              onClick={() => openExistingRoute(row)}
                            >
                              编辑
                            </Button>
                            <Popconfirm
                              title="确认删除 Route？"
                              description="删除会产生新的 Draft Revision。"
                              onConfirm={() => deleteRoute.mutate(row)}
                            >
                              <Button danger disabled={!canWrite}>删除</Button>
                            </Popconfirm>
                          </Space>
                        ),
                      },
                    ]}
                  />
                </Card>
              ),
            },
            {
              key: 'policies',
              label: 'Policies',
              children: (
                <Card
                  extra={<Button type="primary" disabled={!canWrite} onClick={() => openPolicy()}>新增应用策略</Button>}
                >
                  <Table<DraftPolicy>
                    rowKey="policyId"
                    dataSource={draft.data.policies}
                    columns={[
                      { title: 'Policy ID', dataIndex: 'policyId' },
                      { title: '类型', dataIndex: 'policyType' },
                      { title: '作用域', dataIndex: 'policyScope' },
                      { title: '状态', render: (_, row) => row.enabled ? '草稿启用' : '草稿禁用' },
                      { title: '固定引用', render: (_, row) => {
                        const mapping = mappingFromPolicy(row)
                        if (!mapping) return row.policyType === 'MCP_API_MAPPING' ? '映射引用无法验证' : '—'
                        const { sourceOperation, siServer } = mapping
                        return <Space direction="vertical" size={2}>
                          <Typography.Text code>{sourceOperation.operationKey} · {sourceOperation.operationId}</Typography.Text>
                          <Typography.Text copyable>{sourceOperation.definitionDigest}</Typography.Text>
                          <Link to={`/mcp/servers/${encodeURIComponent(groupId)}/${siServer.resourceId}`}>
                            {siServer.resourceKey} · v{siServer.versionNo} · {siServer.versionId}
                          </Link>
                          <Typography.Text copyable>{siServer.digestSha256}</Typography.Text>
                        </Space>
                      } },
                      {
                        title: '操作',
                        render: (_, row) => row.policyType === 'MCP_API_MAPPING' ? '由 MCP 工作台管理' : (
                          <Space>
                            {applicationPolicyTypes.includes(row.policyType)
                              ? <Button disabled={!canWrite} onClick={() => openPolicy(row)}>编辑</Button>
                              : <Typography.Text>历史配置</Typography.Text>}
                            <Popconfirm
                              title="确认删除 Policy？"
                              description="删除会影响引用该策略的路由。"
                              onConfirm={() => deletePolicy.mutate(row)}
                            >
                              <Button danger disabled={!canWrite}>删除</Button>
                            </Popconfirm>
                          </Space>
                        ),
                      },
                    ]}
                  />
                </Card>
              ),
            },
          ]}
        />
        {diff.data && <JsonPanel title="与基线 Diff" value={diff.data} />}
      </Space>
      <Modal
        title="Route Transport"
        open={routeOpen}
        onCancel={closeRoute}
        onOk={() => routeForm.submit()}
        confirmLoading={routeFormDisabled}
        okButtonProps={{ disabled: !canWrite || !operationReady || (legacyFields.length > 0 && !watchedRoute?.confirmMigration) }}
        destroyOnHidden
        width={760}
        styles={{ body: { maxHeight: '72vh', overflowY: 'auto' } }}
      >
        <Form
          form={routeForm}
          disabled={routeFormDisabled}
          layout="vertical"
          initialValues={{
            enabled: true,
            httpMethod: 'GET',
            pathMatchType: 'EXACT',
          }}
          onFinish={values => {if (canWrite) submitRoute(values)}}
        >
          <Form.Item name="routeId" label="Route ID" rules={[{ required: true }]}><Input readOnly={editingRouteId !== undefined} /></Form.Item>
          <Form.Item
            name="operationId"
            label="Operation ID"
            rules={[{ required: true, message: 'Operation ID 不能为空' }]}
          >
            <Input
              onChange={(event) => {
                if (routeOperation?.operationId !== event.target.value.trim()) {
                  operationRequest.current += 1
                  routeValidationRequest.current += 1
                  setValidatingRoute(false)
                  setRouteOperation(undefined)
                }
              }}
              onBlur={(event) => {
                const operationId = event.target.value.trim()
                const operationLoaded = routeOperation?.operationId === operationId
                  && Boolean(routeOperation.protocol || routeOperation.loading)
                if (validatingRoute || operationLoaded) return
                void loadRouteOperation(operationId)
              }}
            />
          </Form.Item>
          {currentOperation?.loading && (
            <Alert type="info" showIcon title="正在从服务端读取 Operation Protocol…" />
          )}
          {currentOperation?.error && (
            <Alert type="error" showIcon title={currentOperation.error} />
          )}
          {currentOperation?.protocol && (
            <Alert
              type={currentOperation.protocol === 'HTTP' ? 'success' : 'info'}
              showIcon
              title={`Operation Protocol：${currentOperation.protocol === 'RPC' ? 'RPC / gRPC' : 'HTTP'}`}
              description={currentOperation.protocol === 'RPC'
                ? '协议来自服务端 Operation；外部 RPC 需登记独立的 HTTP/JSON 适配接口。'
                : `协议来自服务端 Operation；外部访问：${currentOperation.externalAccessible ? '允许' : '不允许'}`}
            />
          )}
          {!currentOperation && currentOperationId && (
            <Alert type="info" showIcon title="移出 Operation ID 输入框后读取服务端协议。" />
          )}
          <Form.Item
            name="host"
            label="Host"
            rules={[{required: true, message: 'Host 不能为空'}]}
          >
            <Input placeholder="api.example.com" />
          </Form.Item>
          <Form.Item
            name="httpMethod"
            label="HTTP Method"
            rules={[{ required: true, message: 'HTTP Method 不能为空' }]}
          >
            <Select
              options={ciliumMethods.map(value => ({value, label: value === '*' ? '任意方法（须审批）' : value}))}
            />
          </Form.Item>
          <Form.Item
            name="pathPattern"
            label="Path Pattern"
            rules={[
              { required: true, message: 'Path Pattern 不能为空' },
              { pattern: /^\//, message: 'Path Pattern 必须以 / 开头' },
            ]}
          >
            <Input placeholder="/v1/orders" />
          </Form.Item>
          <Form.Item name="pathMatchType" label="路径匹配" rules={[{required: true}]}>
            <Select options={[{value: 'EXACT', label: '精确匹配'}, {value: 'PATH_PREFIX', label: '已审批的路径前缀'}]} />
          </Form.Item>
          <Alert type="info" showIcon title={ciliumRouteDescription}
            description="Gateway 与后端 Service 由平台审批绑定。通配域名、任意方法和路径前缀需要明确批准。" />
          {legacyFields.length > 0 && <>
            <Alert type="warning" showIcon title="历史配置需要确认迁移"
              description={`待替换字段：${legacyFields.join('、')}。请核对新的匹配和公网访问意图。`} />
            <Form.Item name="confirmMigration" valuePropName="checked">
              <Checkbox>确认按当前字段重新登记为 Cilium 公网接入草稿</Checkbox>
            </Form.Item>
          </>}
          <Form.Item name="enabled" label="启用" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="changeReason" label="变更原因" rules={[{ required: true }]}><Input /></Form.Item>
        </Form>
      </Modal>
      <Modal
        title="Policy"
        open={policyOpen}
        onCancel={() => setPolicyOpen(false)}
        onOk={() => policyForm.submit()}
        confirmLoading={savePolicy.isPending}
        destroyOnHidden
      >
        <Form disabled={!canWrite}
          form={policyForm}
          layout="vertical"
          initialValues={{
            enabled: true,
            policyScope: 'ROUTE',
            approvedContent: '{}',
          }}
          onFinish={values => {if (canWrite && applicationPolicyTypes.includes(values.policyType)) savePolicy.mutate(values)}}
        >
          <Form.Item name="policyId" label="Policy ID" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="policyType" label="能力" rules={[{ required: true }]}>
            <Select options={applicationPolicyTypes.map((value) => ({ value }))} />
          </Form.Item>
          <Form.Item name="policyScope" label="作用域" rules={[{ required: true }]}><Select options={['GLOBAL', 'GROUP', 'ROUTE', 'OPERATION'].map((value) => ({ value }))} /></Form.Item>
          <Alert type="info" title="发布时会校验应用侧批准的策略引用及内容摘要。" />
          {savePolicy.error && <QueryFailure error={savePolicy.error} />}
          <Form.Item name="approvedContent" label="已批准的应用策略 JSON" rules={[{validator: async (_, value: string) => { json(value) }}]}>
            <Input.TextArea rows={4} />
          </Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="changeReason" label="变更原因" rules={[{ required: true }]}><Input /></Form.Item>
        </Form>
      </Modal>
    </section>
  )
}
