import { CloudUploadOutlined, ReloadOutlined } from '@ant-design/icons'
import { WorkspaceList, WorkspaceTable, useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import { useWritableFields } from '../../permissions/FieldCatalog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Form, Input, Modal, Select, Space, Steps, Typography, message } from 'antd'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useCapability } from '../../app/capabilities'
import { createLogicalTrace } from '../../api/trace'
import { gatewayApi } from '../../api/gatewayApi'
import type { GatewayRelease } from '../../api/types'
import { JsonPanel } from '../../components/JsonPanel'
import { QueryFailure } from '../../components/QueryState'
import { StatusTag } from '../../components/StatusTag'
import { releaseOutcome } from './releaseState'

const releaseStatusOptions = [
  { value: 'SUCCESS', label: 'SUCCESS' },
  { value: 'PUBLISHING', label: 'PUBLISHING' },
  { value: 'FAILED', label: 'FAILED' },
  { value: 'PENDING', label: 'PENDING' },
]

export const ReleasesPage = () => {
  const { embedded } = useEmbeddedWorkbench()
  const { groupId = '' } = useParams()
  const queryClient = useQueryClient()
  const canPublishFieldsWritable = useWritableFields('GatewayReleaseCreateRequestDTO')
  const canPublish = useCapability('yuheng.button.ReleasesPage.canPublish') && canPublishFieldsWritable
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [trace] = useState(() => createLogicalTrace())
  const [draftKeyword, setDraftKeyword] = useState('')
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [pageNo, setPageNo] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const draft = useQuery({
    queryKey: ['draft', groupId],
    queryFn: ({ signal }) => gatewayApi.draft(groupId, signal),
    enabled: Boolean(groupId),
  })
  const releases = useQuery({
    queryKey: ['releases', groupId],
    queryFn: ({ signal }) => gatewayApi.releases(groupId, signal),
    enabled: Boolean(groupId),
  })
  const validation = useQuery({
    queryKey: ['release-validation', groupId, draft.data?.revision],
    queryFn: () => gatewayApi.validateDraft(groupId, trace),
    enabled: open && draft.data !== undefined,
  })
  const diff = useQuery({
    queryKey: ['draft-diff', groupId],
    queryFn: ({ signal }) => gatewayApi.draftDiff(groupId, signal),
    enabled: open,
  })
  const publish = useMutation({
    mutationFn: () =>
      gatewayApi.publish(groupId, draft.data!.revision, reason, trace),
    onSuccess: async () => {
      setOpen(false)
      setReason('')
      await queryClient.invalidateQueries({ queryKey: ['releases', groupId] })
      void message.success('Release 已受理，等待当前集群观测')
    },
  })

  const filteredReleases = useMemo(() => {
    const list = releases.data ?? []
    const needle = keyword.trim().toLowerCase()
    return list.filter((row) =>
      (!statusFilter || row.status === statusFilter)
        && (!needle || `${row.id} ${row.changeId ?? ''} ${row.changeReason}`.toLowerCase().includes(needle)),
    )
  }, [keyword, releases.data, statusFilter])

  const pagedReleases = useMemo(() => {
    const start = (pageNo - 1) * pageSize
    return filteredReleases.slice(start, start + pageSize)
  }, [filteredReleases, pageNo, pageSize])

  const valid = validation.data?.valid === true

  const applySearch = () => {
    setKeyword(draftKeyword.trim())
    setPageNo(1)
  }

  const resetSearch = () => {
    setDraftKeyword('')
    setKeyword('')
    setStatusFilter(undefined)
    setPageNo(1)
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
          发布工作台
        </Typography.Title>
      )}
      <WorkspaceList
        ariaLabel="发布工作台"
        preserveTableOnEmpty
        search={{
          onSearch: applySearch,
          onReset: resetSearch,
          loading: releases.isFetching,
          items: [
            <Input
              key="keyword"
              allowClear
              aria-label="搜索发布记录"
              placeholder="Release ID / Change ID / 变更原因"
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
              aria-label="发布状态过滤"
              placeholder="发布状态"
              value={statusFilter}
              onChange={(value) => {
                setStatusFilter(value)
                setPageNo(1)
              }}
              options={releaseStatusOptions}
            />,
          ],
        }}
        actions={(
          <Space wrap>
            <Button
              type="primary"
              icon={<CloudUploadOutlined aria-hidden="true" />}
              disabled={!canPublish}
              onClick={() => setOpen(true)}
            >
              校验并发布
            </Button>
            <Button
              icon={<ReloadOutlined aria-hidden="true" />}
              loading={releases.isFetching}
              onClick={() => {
                void draft.refetch()
                void releases.refetch()
              }}
            >
              刷新
            </Button>
          </Space>
        )}
        pageState={{
          loading: draft.isLoading || releases.isLoading,
          error: draft.error ?? releases.error ?? null,
          empty: false,
          onRetry: () => {
            void draft.refetch()
            void releases.refetch()
          },
        }}
        pagination={{
          mode: 'page',
          current: pageNo,
          pageSize,
          total: filteredReleases.length,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50],
          onChange: onPageChange,
        }}
        table={(
          <WorkspaceTable<GatewayRelease>
            rowKey="id"
            loading={releases.isLoading}
            locale={{ emptyText: '暂无发布记录' }}
            dataSource={pagedReleases}
            columns={[
              {
                title: 'Release ID',
                dataIndex: 'id',
                fieldType: 'text',
                width: 210,
                mono: true,
                render: (_, row) => <Link to={`/yuheng-groups/${groupId}/releases/${row.id}`}>{row.id}</Link>,
              },
              {
                title: 'Draft Revision',
                dataIndex: 'draftRevision',
                fieldType: 'number',
                align: 'right',
                width: 130,
                mono: true,
              },
              {
                title: '发布状态',
                dataIndex: 'status',
                fieldType: 'enum',
                width: 150,
                filterOptions: releaseStatusOptions,
                render: (_, row) => {
                  const outcome = releaseOutcome(row)
                  return outcome === 'HISTORICAL' ? '历史发布'
                    : <StatusTag status={row.status === 'SUCCESS' && outcome !== 'SUCCESS' ? 'PUBLISHING' : row.status} partialApplied={row.partialApplied} />
                },
              },
              {
                title: 'URL 观测',
                key: 'exposureOutcomes',
                fieldType: 'text',
                width: 110,
                mono: true,
                filterValue: (row) => (row.exposureOutcomes?.length ?? 0) > 0
                  ? `${row.exposureOutcomes!.filter(exposure => exposure.desiredGeneration === exposure.observedGeneration).length}/${row.exposureOutcomes!.length}`
                  : '—',
                render: (_, row) => (row.exposureOutcomes?.length ?? 0) > 0
                  ? `${row.exposureOutcomes!.filter(exposure => exposure.desiredGeneration === exposure.observedGeneration).length}/${row.exposureOutcomes!.length}`
                  : '—',
              },
              { title: 'Change ID', dataIndex: 'changeId', fieldType: 'text', width: 160, mono: true },
              { title: '变更原因', dataIndex: 'changeReason', fieldType: 'text', width: 220 },
              { title: '创建时间', dataIndex: 'createdAt', fieldType: 'datetime', width: 185, mono: true },
              {
                title: '操作',
                key: 'actions',
                isAction: true,
                width: 90,
                render: (_, row) => <Link to={`/yuheng-groups/${groupId}/releases/${row.id}`}>详情</Link>,
              },
            ]}
          />
        )}
      />
      <Modal
        title="发布确认"
        open={open}
        width={760}
        onCancel={() => setOpen(false)}
        onOk={() => { if (canPublish) publish.mutate() }}
        okButtonProps={{ disabled: !canPublish || !valid || !reason.trim() }}
        confirmLoading={publish.isPending}
      >
        <Steps
          current={validation.isLoading || diff.isLoading ? 0 : valid ? 2 : 1}
          items={[{ title: '完整校验' }, { title: '查看错误/警告' }, { title: '确认 Diff' }]}
        />
        {validation.error && <QueryFailure error={validation.error} />}
        {validation.data && (
          <Card title={validation.data.valid ? '校验通过' : '校验未通过'} className="section-row">
            {validation.data.errors.map((issue) => <Alert key={`${issue.path}:${issue.code}`} type="error" showIcon title={`${issue.path} · ${issue.code}`} description={issue.message} />)}
            {validation.data.warnings.map((issue) => <Alert key={`${issue.path}:${issue.code}`} type="warning" showIcon title={`${issue.path} · ${issue.code}`} description={issue.message} />)}
          </Card>
        )}
        {diff.data && <JsonPanel title="与基线的结构化 Diff" value={diff.data} />}
        <Form.Item label="变更说明" required className="section-row">
          <Input.TextArea disabled={!canPublish} value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
        </Form.Item>
      </Modal>
    </section>
  )
}
