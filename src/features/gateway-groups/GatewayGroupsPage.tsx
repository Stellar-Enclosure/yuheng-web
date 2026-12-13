import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useWritableFields } from '../../permissions/FieldCatalog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Form, Input, Modal, Popconfirm, Select, Space, Typography, message } from 'antd'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { gatewayApi } from '../../api/gatewayApi'
import type { GatewayGroup } from '../../api/types'
import { useCapability } from '../../app/capabilities'
import { StatusTag } from '../../components/StatusTag'
import { useGatewayScopeFilterItems } from '../../components/GatewayScopeFilter'
import { useGatewayScopeBindings } from '../../hooks/useGatewayScopeBindings'
import { readScopeSearchParams, writeScopeSearchParams } from '../../hooks/scopeSearchParams'

type GatewayGroupFormValues = {
  gatewayGroupCode?: string
  bindingId?: string
  env?: string
  namespace?: string
  displayName: string
  description?: string
}

export const GatewayGroupsPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const bindings = useGatewayScopeBindings()
  const canWriteFieldsWritable = useWritableFields('GatewayGroupCreateRequestDTO', 'GatewayGroupUpdateRequestDTO')
  const canWrite = useCapability('yuheng.button.GatewayGroupsPage.canWrite') && canWriteFieldsWritable
  const [form] = Form.useForm<GatewayGroupFormValues>()
  const [editing, setEditing] = useState<GatewayGroup>()
  const [draftKeyword, setDraftKeyword] = useState('')
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'DISABLED' | undefined>()
  const [pageNo, setPageNo] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const filters = readScopeSearchParams(searchParams, ['env', 'namespace'])
  const query = useQuery({
    queryKey: ['yuheng-groups'],
    queryFn: ({ signal }) => gatewayApi.groups(signal),
  })

  const scopeFilter = useGatewayScopeFilterItems({
    fields: ['env', 'namespace'],
    value: filters,
    onChange: (value) => {
      setPageNo(1)
      setSearchParams(writeScopeSearchParams(searchParams, value, ['env', 'namespace']))
    },
  })

  const groups = useMemo(() => {
    const needle = keyword.trim().toLowerCase()
    return (query.data ?? []).filter((group) =>
      (!filters.env || group.env === filters.env)
        && (!filters.namespace || group.namespace === filters.namespace)
        && (!statusFilter || (statusFilter === 'ACTIVE' ? group.enabled : !group.enabled))
        && (!needle || `${group.gatewayGroupCode} ${group.displayName} ${group.namespace} ${group.env}`.toLowerCase().includes(needle)),
    )
  }, [filters.env, filters.namespace, keyword, query.data, statusFilter])

  const pagedGroups = useMemo(() => {
    const start = (pageNo - 1) * pageSize
    return groups.slice(start, start + pageSize)
  }, [groups, pageNo, pageSize])

  const save = useMutation({
    mutationFn: (values: GatewayGroupFormValues) => editing?.id
      ? gatewayApi.updateGroup(editing.id, {
          displayName: values.displayName,
          description: values.description,
          expectedRevision: editing.revision,
        })
      : (() => {
          const binding = bindings.data?.find((item) => item.bindingId === values.bindingId)
          return gatewayApi.createGroup({
            gatewayGroupCode: values.gatewayGroupCode ?? '',
            displayName: values.displayName,
            description: values.description,
            env: binding?.env ?? values.env ?? '',
            namespace: binding?.namespace ?? values.namespace ?? '',
          })
        })(),
    onSuccess: async () => {
      setEditing(undefined)
      form.resetFields()
      await queryClient.invalidateQueries({ queryKey: ['yuheng-groups'] })
      void message.success('Yuheng Group 已保存')
    },
  })
  const toggle = useMutation({
    mutationFn: (group: GatewayGroup) =>
      gatewayApi.setGroupEnabled(group.id, !group.enabled),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['yuheng-groups'] })
      void message.success('Yuheng Group 状态已更新')
    },
  })

  const applySearch = () => {
    setKeyword(draftKeyword.trim())
    setPageNo(1)
  }

  const resetSearch = () => {
    setDraftKeyword('')
    setKeyword('')
    setStatusFilter(undefined)
    setPageNo(1)
    setSearchParams(writeScopeSearchParams(searchParams, {}, ['env', 'namespace']))
  }

  const onPageChange = (nextPage: number, nextSize: number) => {
    if (nextSize !== pageSize) {
      setPageSize(nextSize)
      setPageNo(1)
    } else {
      setPageNo(nextPage)
    }
  }

  return (
    <section
      style={{
        flex: '1 1 0%',
        width: '100%',
        height: '100%',
        minHeight: 0,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {!embedded && (
        <Typography.Title level={4} style={{ marginTop: 0, marginBottom: 12, flex: '0 0 auto' }}>
          Yuheng Group
        </Typography.Title>
      )}
      {scopeFilter.errorAlert}
      <WorkspaceList
        ariaLabel="Yuheng Group"
        preserveTableOnEmpty
        search={{
          onSearch: applySearch,
          onReset: resetSearch,
          loading: query.isFetching,
          items: [
            ...scopeFilter.items,
            <Input
              key="keyword"
              allowClear
              placeholder="搜索 Code / 名称"
              aria-label="搜索分组"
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
              key="status"
              allowClear
              style={{ width: '100%' }}
              placeholder="状态"
              aria-label="分组状态"
              value={statusFilter}
              onChange={(value) => {
                setStatusFilter(value)
                setPageNo(1)
              }}
              options={[
                { value: 'ACTIVE', label: 'ACTIVE' },
                { value: 'DISABLED', label: 'DISABLED' },
              ]}
            />,
          ],
        }}
        actions={(
          <Space wrap>
            <Button
              type="primary"
              icon={<PlusOutlined aria-hidden="true" />}
              disabled={!canWrite}
              onClick={() => {
                setEditing({} as GatewayGroup)
                form.resetFields()
              }}
            >
              新建 Yuheng Group
            </Button>
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              刷新
            </Button>
          </Space>
        )}
        pageState={{
          loading: query.isLoading,
          error: query.error ?? null,
          empty: false,
          onRetry: () => void query.refetch(),
        }}
        pagination={{
          mode: 'page',
          current: pageNo,
          pageSize,
          total: groups.length,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50],
          onChange: onPageChange,
        }}
        table={(
          <WorkspaceTable<GatewayGroup>
            rowKey="id"
            loading={query.isLoading}
            locale={{ emptyText: '暂无 Yuheng Group' }}
            dataSource={pagedGroups}
            columns={[
              { title: 'Code', dataIndex: 'gatewayGroupCode', fieldType: 'text', width: 160, mono: true },
              { title: '名称', dataIndex: 'displayName', fieldType: 'text', width: 180, strong: true },
              { title: 'Env', dataIndex: 'env', fieldType: 'enum', width: 110 },
              { title: 'Namespace', dataIndex: 'namespace', fieldType: 'text', width: 140 },
              {
                title: '状态',
                dataIndex: 'enabled',
                fieldType: 'enum',
                width: 110,
                filterOptions: [
                  { value: true, label: 'ACTIVE' },
                  { value: false, label: 'DISABLED' },
                ],
                render: (_, record) => <StatusTag status={record.enabled ? 'ACTIVE' : 'DISABLED'} />,
              },
              { title: 'Revision', dataIndex: 'revision', fieldType: 'number', align: 'right', width: 100, mono: true },
              {
                title: '操作',
                key: 'actions',
                isAction: true,
                width: 190,
                render: (_, record) => (
                  <>
                    <Button size="small" type="link" onClick={() => navigate(`/yuheng-groups/${record.id}/overview`)}>
                      查看
                    </Button>
                    <Button
                      size="small"
                      type="link"
                      disabled={!canWrite}
                      onClick={() => {
                        setEditing(record)
                        form.setFieldsValue(record)
                      }}
                    >
                      编辑
                    </Button>
                    <Popconfirm
                      title={record.enabled ? '确认停用 Yuheng Group？' : '确认启用 Yuheng Group？'}
                      description={record.enabled ? '停用会阻止后续路由发布，请确认影响范围。' : undefined}
                      onConfirm={() => toggle.mutate(record)}
                    >
                      <Button size="small" type="link" danger={record.enabled} disabled={!canWrite}>
                        {record.enabled ? '停用' : '启用'}
                      </Button>
                    </Popconfirm>
                  </>
                ),
              },
            ]}
          />
        )}
      />
      <Modal
        title={editing?.id ? '编辑 Yuheng Group' : '新建 Yuheng Group'}
        open={Boolean(editing)}
        onCancel={() => setEditing(undefined)}
        onOk={() => form.submit()}
        confirmLoading={save.isPending}
        destroyOnHidden
      >
        <Form disabled={!canWrite} form={form} layout="vertical" onFinish={(values) => { if (canWrite) { save.mutate(values) } }}>
          {!editing?.id && (
            <Form.Item name="gatewayGroupCode" label="Group Code" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
          )}
          {!editing?.id && (
            <Form.Item name="bindingId" label="Scope Binding" rules={[{ required: true }]}>
              <Select
                placeholder="选择 Yuheng Group Scope"
                options={(bindings.data ?? []).map((binding) => ({
                  value: binding.bindingId,
                  label: `${binding.env} / ${binding.namespace} (${binding.appCode})`,
                }))}
              />
            </Form.Item>
          )}
          <Form.Item name="displayName" label="名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="description" label="描述"><Input.TextArea /></Form.Item>
        </Form>
      </Modal>
    </section>
  )
}
