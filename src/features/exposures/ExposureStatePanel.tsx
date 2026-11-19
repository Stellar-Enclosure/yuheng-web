import {useQuery, useQueryClient} from '@tanstack/react-query'
import {Alert, Button, Card, Descriptions, Input, Modal, Space, Tag, Typography} from 'antd'
import {useRef, useState} from 'react'
import {GatewayApiError} from '../../api/client'
import {exposureApi, type ExposureCommand, type ExposureRead, type ExposureState} from '../../api/exposureApi'
import {createLogicalTrace, newIdempotencyKey} from '../../api/trace'

interface ExposureStateProps {
  readonly exposureId: string
  readonly canRead: boolean
  readonly canWrite: boolean
  readonly canReopen: boolean
}

const actionLabels = {OPEN: '重新开放', CLOSED: '关闭入口', WITHDRAWN: '终态撤回'} satisfies Record<ExposureState, string>

export const ExposureStatePanel = ({canRead, ...props}: ExposureStateProps) =>
  canRead ? <AuthorizedExposureStatePanel key={props.exposureId} {...props} /> : null

function AuthorizedExposureStatePanel({exposureId, canWrite, canReopen}: Omit<ExposureStateProps, 'canRead'>) {
  const queryClient = useQueryClient()
  const queryKey = ['yuheng-exposure-control', exposureId]
  const [pollAfter, setPollAfter] = useState(2)
  const read = useQuery({
    queryKey,
    queryFn: ({signal}) => exposureApi.get(exposureId, signal),
    retry: false,
    refetchInterval: query => {
      const status = query.state.data?.view.reconcileStatus
      if (query.state.error instanceof GatewayApiError && query.state.error.status === 429) {
        return Math.min(2_147_483_647, Math.max(2, query.state.error.retryAfterSeconds ?? 2) * 1000)
      }
      return status === 'PENDING' || status === 'RECONCILING' ? Math.min(2_147_483_647, pollAfter * 1000) : false
    },
  })
  const [target, setTarget] = useState<{state: ExposureState; etag: string}>()
  const [reason, setReason] = useState('')
  const [notice, setNotice] = useState<{type: 'info' | 'warning' | 'error'; text: string}>()
  const [retry, setRetry] = useState<{command: ExposureCommand; notBefore: number}>()
  const [submitting, setSubmitting] = useState(false)
  const active = useRef(false)

  const current = read.data
  const view = current?.view
  const controls = canWrite && !!view && !view.terminal && !read.isError
  const maySubmit = (state: ExposureState) => controls && (state !== 'OPEN' || canReopen)
  const submit = async (command: ExposureCommand) => {
    if (active.current || !maySubmit(command.state)) return
    active.current = true
    setSubmitting(true)
    setNotice(undefined)
    try {
      const result = await exposureApi.replace(exposureId, command)
      setPollAfter(Math.max(2, result.retryAfter ?? 2))
      queryClient.setQueryData<ExposureRead>(queryKey, previous => previous?.etag === command.etag
        ? {view: result.view, etag: result.etag} : previous)
      setTarget(undefined)
      setRetry(undefined)
      setReason('')
      setNotice({type: 'info', text: result.status === 202 ? '变更已受理，等待数据面收敛' : '已读取受理结果'})
    } catch (error) {
      const status = error instanceof GatewayApiError ? error.status : undefined
      if (status === 412 || status === 428) {
        setRetry(undefined)
        setTarget(undefined)
        const refreshed = await read.refetch()
        setNotice({type: 'warning', text: refreshed.isSuccess ? '状态已变化，已重新读取，请确认后再提交' : '状态已变化，请重新读取后再提交'})
      } else if (status === 0 || status === 429 || (status !== undefined && status >= 500)) {
        const delay = error instanceof GatewayApiError ? error.retryAfterSeconds ?? 0 : 0
        setRetry({command, notBefore: Date.now() + delay * 1000})
        setTarget(undefined)
        setNotice({type: 'warning', text: status === 429 ? '请求受限，请在等待后重试同一命令' : '尚未确认变更结果，可重试同一命令'})
      } else if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setRetry(undefined)
        setTarget(undefined)
        setNotice({type: 'error', text: status === 403 ? '没有权限执行此操作' : 'URL 状态变更失败，请重新读取'})
      }
    } finally {
      active.current = false
      setSubmitting(false)
    }
  }
  const confirm = () => {
    if (!target || !current?.etag || !reason.trim()) return
    try {
      const command = {state: target.state, changeReason: reason, etag: target.etag,
        idempotencyKey: newIdempotencyKey(), trace: createLogicalTrace()}
      void submit(command)
    } catch {
      setNotice({type: 'error', text: '无法创建安全的命令标识'})
    }
  }

  if (read.isPending) return <Card size="small" title="URL 状态">正在读取 URL 状态</Card>
  if (read.isError || !view) {
    const status = read.error instanceof GatewayApiError ? read.error.status : undefined
    const title = status === 403 ? '没有权限查看此 URL' : status === 404 ? '未找到此 URL' : '当前无法读取 URL 状态'
    return <Alert type="warning" title={title} action={status === 403 || status === 404
      ? undefined : <Button onClick={() => void read.refetch()}>重新读取</Button>} />
  }
  const converged = view.reconcileStatus === 'SYNCED' && view.observedGeneration === view.desiredGeneration
    && view.observedState === view.desiredState
  const observedAt = view.conditions.reduce<string | undefined>((latest, condition) =>
    latest === undefined || condition.lastTransitionTime > latest ? condition.lastTransitionTime : latest, undefined)

  return <Card size="small" title="URL 状态"
    extra={<Button loading={read.isFetching} onClick={() => void read.refetch()}>重新读取</Button>}>
    <Space orientation="vertical" style={{width: '100%'}}>
      {notice && <Alert type={notice.type} title={notice.text} />}
      <Descriptions size="small" column={2}>
        <Descriptions.Item label="URL">{view.url}</Descriptions.Item>
        <Descriptions.Item label="方法">{view.method}</Descriptions.Item>
        <Descriptions.Item label="期望状态">{view.desiredState}</Descriptions.Item>
        <Descriptions.Item label="实际观测">{view.observedState}</Descriptions.Item>
        <Descriptions.Item label="期望世代">{view.desiredGeneration}</Descriptions.Item>
        <Descriptions.Item label="观测世代">{view.observedGeneration}</Descriptions.Item>
        <Descriptions.Item label="收敛状态"><Tag color={converged ? 'green' : 'orange'}>{view.reconcileStatus}</Tag></Descriptions.Item>
        <Descriptions.Item label="最后观测条件时间">{observedAt ?? '暂无条件证据'}</Descriptions.Item>
        <Descriptions.Item label="最后更新">{view.updatedAt}</Descriptions.Item>
        <Descriptions.Item label="最近错误">{view.lastErrorCode ?? '—'}</Descriptions.Item>
        {view.kubernetesRoute && <Descriptions.Item label="HTTPRoute" span={2}>
          {view.kubernetesRoute.namespace}/{view.kubernetesRoute.name} · {view.kubernetesRoute.attached ? '已挂接' : '未挂接'}
        </Descriptions.Item>}
      </Descriptions>
      {view.conditions.map((condition, index) => <Typography.Paragraph key={condition.type + '-' + index}>
        {condition.type} · {condition.status} · {condition.reason} · {condition.message}
      </Typography.Paragraph>)}
      <Typography.Text type="secondary">存量长连接需独立排空</Typography.Text>
      {view.terminal && <Alert type="warning" title="已记录终态撤回，当前发布不能重新开放" />}
      {controls && !current.etag && <Alert type="warning" title="缺少当前版本 ETag，请重新读取后操作" />}
      {controls && current.etag && !retry && <Space wrap>
        {(['CLOSED', 'OPEN', 'WITHDRAWN'] as const).filter(state => state !== view.desiredState && maySubmit(state)).map(state =>
          <Button key={state} disabled={submitting} danger={state === 'WITHDRAWN'} onClick={() => {
            if (current.etag) {
              setTarget({state, etag: current.etag})
              setReason('')
            }
          }}>{actionLabels[state]}</Button>)}
      </Space>}
      {retry && maySubmit(retry.command.state) && <Button loading={submitting} onClick={() => {
        if (Date.now() >= retry.notBefore) void submit(retry.command)
        else setNotice({type: 'warning', text: '尚在限流等待时间内，请稍后重试'})
      }}>重试同一命令</Button>}
    </Space>
    <Modal open={!!target && maySubmit(target.state)} title={target ? actionLabels[target.state] : undefined}
      okText="提交变更" cancelText="取消" onOk={confirm} onCancel={() => setTarget(undefined)}
      confirmLoading={submitting} okButtonProps={{disabled: !reason.trim() || !current.etag}}>
      {target?.state === 'WITHDRAWN' && <Alert type="warning" title="确认后永久禁止此 URL 入口重新挂接" />}
      <Input.TextArea aria-label="变更原因" placeholder="填写审计所需的变更原因" maxLength={1024} value={reason}
        onChange={event => setReason(event.target.value)} />
    </Modal>
  </Card>
}
