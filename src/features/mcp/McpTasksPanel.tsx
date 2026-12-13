import { ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Input, Space, Tag } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { mcpRuntimeApi, mcpTaskCancelScope, mcpTaskReadScope } from '../../api/mcpRuntimeApi'
import type { McpTask } from '../../api/types'
import { useMcpRuntimeGrant } from '../../auth/AuthContext'
import { QueryFailure } from '../../components/QueryState'

const taskStateOptions = ['WORKING', 'INPUT_REQUIRED', 'COMPLETED', 'FAILED', 'CANCELLED'].map((state) => ({
  value: state,
  label: state,
}))

export const McpTasksPanel = ({ serverCode }: { readonly serverCode: string }) => {
  const runtime = useMcpRuntimeGrant()
  const canRead = runtime.hasScope(mcpTaskReadScope)
  if (!canRead || !runtime.actor) {
    return (
      <Alert
        type="info"
        title="查看任务需要 MCP 执行资源授权"
        description={runtime.error}
        action={!runtime.embedded && (
          <Button loading={runtime.pending} onClick={() => void runtime.authorize()}>
            授权任务管理
          </Button>
        )}
      />
    )
  }
  return (
    <AuthorizedTasks
      key={runtime.epoch}
      serverCode={serverCode}
      actor={runtime.actor}
      epoch={runtime.epoch}
      canCancel={runtime.hasScope(mcpTaskCancelScope)}
    />
  )
}

function AuthorizedTasks({ serverCode, actor, epoch, canCancel }: {
  readonly serverCode: string
  readonly actor: Parameters<typeof mcpRuntimeApi.tasks>[0]
  readonly epoch: number
  readonly canCancel: boolean
}) {
  const queryClient = useQueryClient()
  const [clientId, setClientId] = useState('')
  const [filter, setFilter] = useState<string>()
  const [pageNo, setPageNo] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const queryKey = ['mcp-runtime-tasks', actor.issuer, actor.tenantId, actor.subject, epoch, serverCode, filter]

  useEffect(() => () => {
    queryClient.removeQueries({ queryKey: ['mcp-runtime-tasks', actor.issuer, actor.tenantId, actor.subject, epoch, serverCode] })
  }, [actor.issuer, actor.subject, actor.tenantId, epoch, queryClient, serverCode])

  const tasks = useQuery({
    queryKey,
    queryFn: ({ signal }) => mcpRuntimeApi.tasks(actor, filter || undefined, signal),
    enabled: filter !== undefined,
    retry: false,
  })
  const cancel = useMutation({
    mutationFn: (task: McpTask) => mcpRuntimeApi.cancelTask(actor, task.id, task.revision),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey }) },
    retry: false,
  })

  const filteredTasks = useMemo(
    () => (tasks.data ?? []).filter(task => task.serverCode === serverCode),
    [serverCode, tasks.data],
  )
  const pagedTasks = useMemo(() => {
    const start = (pageNo - 1) * pageSize
    return filteredTasks.slice(start, start + pageSize)
  }, [filteredTasks, pageNo, pageSize])

  const handleSearch = () => {
    const requestedClient = clientId.trim()
    setPageNo(1)
    if (requestedClient === filter) void tasks.refetch()
    else setFilter(requestedClient)
  }

  const handleReset = () => {
    setClientId('')
    setPageNo(1)
    if (filter !== undefined) {
      if (filter === '') void tasks.refetch()
      else setFilter('')
    }
  }

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 420 }}>
      <Alert
        type="info"
        showIcon
        style={{ flex: '0 0 auto' }}
        title="Egon 运行任务扩展"
        description="任务策略随天枢 SI 版本发布。此处查看当前租户的任务，并提交取消请求。"
      />
      {(tasks.error || cancel.error) && <QueryFailure error={tasks.error ?? cancel.error} />}
      <div style={{ flex: '1 1 0%', minHeight: 360, display: 'flex', flexDirection: 'column' }}>
        <WorkspaceList
          ariaLabel="MCP 运行任务"
          preserveTableOnEmpty
          search={{
            onSearch: handleSearch,
            onReset: handleReset,
            loading: tasks.isFetching,
            items: [
              <Input
                key="clientId"
                allowClear
                aria-label="Client ID"
                placeholder="Client ID（可选）"
                value={clientId}
                onChange={event => setClientId(event.target.value)}
              />,
            ],
          }}
          actions={(
            <Space wrap>
              <Button
                icon={<ReloadOutlined aria-hidden="true" />}
                disabled={filter === undefined}
                loading={tasks.isFetching}
                onClick={() => void tasks.refetch()}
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
            total: filteredTasks.length,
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
            <WorkspaceTable<McpTask>
              rowKey="id"
              loading={tasks.isFetching}
              locale={{ emptyText: filter === undefined ? '点击查询获取当前租户的运行任务' : '暂无运行任务' }}
              dataSource={pagedTasks}
              columns={[
                { title: 'Task ID', dataIndex: 'id', fieldType: 'text', width: 180, mono: true },
                { title: '工具', dataIndex: 'toolName', fieldType: 'text', width: 180, strong: true },
                { title: '客户端', dataIndex: 'clientId', fieldType: 'text', width: 150, mono: true },
                {
                  title: '状态',
                  dataIndex: 'state',
                  fieldType: 'enum',
                  width: 140,
                  filterOptions: taskStateOptions,
                  render: (_, task) => <Tag style={{ margin: 0 }}>{task.state}</Tag>,
                },
                { title: '执行期限（UTC）', dataIndex: 'executionDeadline', fieldType: 'datetime', width: 185, mono: true },
                {
                  title: '操作',
                  key: 'actions',
                  isAction: true,
                  width: 110,
                  render: (_, task) => (
                    <Button
                      size="small"
                      type="link"
                      danger
                      loading={cancel.isPending}
                      disabled={!canCancel || !['WORKING', 'INPUT_REQUIRED'].includes(task.state)}
                      onClick={() => cancel.mutate(task)}
                    >
                      取消任务
                    </Button>
                  ),
                },
              ]}
            />
          )}
        />
      </div>
    </section>
  )
}
