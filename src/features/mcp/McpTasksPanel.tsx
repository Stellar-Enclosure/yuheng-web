import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {Alert, Button, Input, Space, Table, Tag} from 'antd'
import {useEffect, useState} from 'react'
import {mcpRuntimeApi, mcpTaskCancelScope, mcpTaskReadScope} from '../../api/mcpRuntimeApi'
import type {McpTask} from '../../api/types'
import {useMcpRuntimeGrant} from '../../auth/AuthContext'
import {QueryFailure} from '../../components/QueryState'

export const McpTasksPanel = ({serverCode}: {readonly serverCode: string}) => {
  const runtime = useMcpRuntimeGrant()
  const canRead = runtime.hasScope(mcpTaskReadScope)
  if (!canRead || !runtime.actor) return <Alert type="info" title="查看任务需要 MCP 执行资源授权" description={runtime.error}
    action={!runtime.embedded && <Button loading={runtime.pending} onClick={() => void runtime.authorize()}>授权任务管理</Button>} />
  return <AuthorizedTasks key={runtime.epoch} serverCode={serverCode} actor={runtime.actor}
    epoch={runtime.epoch} canCancel={runtime.hasScope(mcpTaskCancelScope)} />
}

function AuthorizedTasks({serverCode, actor, epoch, canCancel}: {
  readonly serverCode: string
  readonly actor: Parameters<typeof mcpRuntimeApi.tasks>[0]
  readonly epoch: number
  readonly canCancel: boolean
}) {
  const queryClient = useQueryClient()
  const [clientId, setClientId] = useState('')
  const [filter, setFilter] = useState<string>()
  const queryKey = ['mcp-runtime-tasks', actor.issuer, actor.tenantId, actor.subject, epoch, serverCode, filter]
  useEffect(() => () => {
    queryClient.removeQueries({queryKey: ['mcp-runtime-tasks', actor.issuer, actor.tenantId, actor.subject, epoch, serverCode]})
  }, [actor.issuer, actor.subject, actor.tenantId, epoch, queryClient, serverCode])
  const tasks = useQuery({
    queryKey,
    queryFn: ({signal}) => mcpRuntimeApi.tasks(actor, filter || undefined, signal),
    enabled: filter !== undefined,
    retry: false,
  })
  const cancel = useMutation({
    mutationFn: (task: McpTask) => mcpRuntimeApi.cancelTask(actor, task.id, task.revision),
    onSuccess: async () => {await queryClient.invalidateQueries({queryKey})},
    retry: false,
  })
  return <section>
    <Alert type="info" title="Egon 运行任务扩展" description="任务策略随天枢 SI 版本发布。此处查看当前租户的任务，并提交取消请求。" />
    <Space wrap style={{marginBlock: 16}}>
      <Input aria-label="Client ID" placeholder="Client ID（可选）" value={clientId} onChange={event => setClientId(event.target.value)} />
      <Button loading={tasks.isFetching} onClick={() => {
        const requestedClient = clientId.trim()
        if (requestedClient === filter) void tasks.refetch()
        else setFilter(requestedClient)
      }}>查询</Button>
    </Space>
    {(tasks.error || cancel.error) && <QueryFailure error={tasks.error ?? cancel.error} />}
    <Table<McpTask> rowKey="id" loading={tasks.isFetching}
      dataSource={(tasks.data ?? []).filter(task => task.serverCode === serverCode)}
      columns={[
        {title: 'Task ID', dataIndex: 'id'},
        {title: '工具', dataIndex: 'toolName'},
        {title: '客户端', dataIndex: 'clientId'},
        {title: '状态', render: (_, task) => <Tag>{task.state}</Tag>},
        {title: '执行期限（UTC）', dataIndex: 'executionDeadline'},
        {title: '操作', render: (_, task) => <Button danger loading={cancel.isPending}
          disabled={!canCancel || !['WORKING', 'INPUT_REQUIRED'].includes(task.state)}
          onClick={() => cancel.mutate(task)}>取消任务</Button>},
      ]}
    />
  </section>
}
