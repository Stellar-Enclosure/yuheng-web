import {Alert, Button, Form, Input, InputNumber, Space, Typography} from 'antd'
import {useEffect, useRef, useState} from 'react'
import {mcpApprovalScope, mcpRuntimeApi} from '../../api/mcpRuntimeApi'
import type {McpApproval} from '../../api/types'
import {useMcpRuntimeGrant} from '../../auth/AuthContext'
import {QueryFailure} from '../../components/QueryState'
import {parseJsonObject} from './mcpValidation'

type ApprovalForm = {
  toolName: string
  arguments: string
  ttlSeconds: number
}

export const McpApprovalPanel = ({serverCode}: {readonly serverCode: string}) => {
  const runtime = useMcpRuntimeGrant()
  const canApprove = runtime.hasScope(mcpApprovalScope)
  if (!canApprove || !runtime.actor) return <Alert type="info" title="签发 Approval 需要 MCP 执行资源授权" description={runtime.error}
    action={!runtime.embedded && <Button loading={runtime.pending} onClick={() => void runtime.authorize()}>授权审批</Button>} />
  return <AuthorizedApproval key={runtime.epoch} serverCode={serverCode} actor={runtime.actor} />
}

function AuthorizedApproval({serverCode, actor}: {
  readonly serverCode: string
  readonly actor: Parameters<typeof mcpRuntimeApi.issueApproval>[0]
}) {
  const [approval, setApproval] = useState<McpApproval>()
  const [error, setError] = useState<unknown>()
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)
  useEffect(() => {
    if (!approval) return
    const expiration = Date.parse(approval.expiresAt)
    const timer = setTimeout(() => setApproval(undefined), Math.min(300_000, Math.max(0, expiration - Date.now())))
    return () => clearTimeout(timer)
  }, [approval])
  const issue = async (values: ApprovalForm) => {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setApproval(undefined)
    setError(undefined)
    try {
      const result = await mcpRuntimeApi.issueApproval(actor, {
        serverCode, toolName: values.toolName, arguments: parseJsonObject(values.arguments, 'Tool Arguments'),
        ttlSeconds: values.ttlSeconds,
      })
      if (Date.parse(result.expiresAt) > Date.now()) setApproval(result)
    } catch (failure) {
      setError(failure)
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return <section>
    <Alert type="info" title="Approval Token 绑定当前用户、租户、客户端、工具及参数摘要，最长有效 300 秒。" />
    <Form<ApprovalForm> layout="vertical" initialValues={{arguments: '{}', ttlSeconds: 120}}
      onFinish={values => void issue(values)}>
      <Form.Item name="toolName" label="高风险工具" rules={[{required: true}]}>
        <Input />
      </Form.Item>
      <Form.Item name="arguments" label="工具参数 JSON" rules={[{required: true}]}>
        <Input.TextArea rows={8} />
      </Form.Item>
      <Form.Item name="ttlSeconds" label="TTL（秒）" rules={[{required: true}]}>
        <InputNumber min={1} max={300} />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={pending}>签发 Approval</Button>
    </Form>
    {error != null && <QueryFailure error={error} />}
    {approval && <Alert type="success" title="Approval Token"
      description={<Space orientation="vertical">
        <Typography.Text copyable={{text: approval.approvalToken}} code>{approval.approvalToken}</Typography.Text>
        <Typography.Text>过期时间（UTC） {approval.expiresAt}</Typography.Text>
        <Button onClick={() => setApproval(undefined)}>隐藏 Token</Button>
      </Space>} />}
  </section>
}
