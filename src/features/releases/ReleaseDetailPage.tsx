import { useEmbeddedWorkbench } from '@stellar-enclosure/stellar-enclosure-web-shared'
import {useWritableFields} from '../../permissions/FieldCatalog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, Descriptions, Drawer, Input, Modal, Space, Table, Tabs, Typography, message } from 'antd'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { gatewayApi } from '../../api/gatewayApi'
import type { ReleaseAttempt, ReleaseClusterTarget, ReleaseExposureOutcome, ReleaseTarget } from '../../api/types'
import { createLogicalTrace } from '../../api/trace'
import { useCapability } from '../../app/capabilities'
import { JsonPanel } from '../../components/JsonPanel'
import { LoadingBlock, QueryFailure } from '../../components/QueryState'
import { StatusTag } from '../../components/StatusTag'
import { ExposureStatePanel } from '../exposures/ExposureStatePanel'
import { hasNativeRelease, releaseOutcome, shouldPollRelease } from './releaseState'

export const ReleaseDetailPage = () => {
  const { embedded, active } = useEmbeddedWorkbench()
  const { groupId = '', releaseId = '' } = useParams()
  const queryClient = useQueryClient()
  const canPublish = useCapability('yuheng.button.ReleaseDetailPage.canPublish')
  const canRollbackFieldsWritable = useWritableFields('GatewayReleaseRollbackRequestDTO')
  const canRollback = useCapability('yuheng.button.ReleaseDetailPage.canRollback') && canRollbackFieldsWritable
  const canReadExposure = useCapability('yuheng.page.yuheng.groups.groupId.releases.releaseId')
  const exposureFieldsWritable = useWritableFields('GatewayUrlExposureStateRequestDTO')
  const canChangeExposure = useCapability('yuheng.button.ReleaseDetailPage.canChangeExposure')
  const canReopenExposure = useCapability('yuheng.button.ReleaseDetailPage.canReopenExposure')
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  const [rollbackOpen, setRollbackOpen] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [actionError, setActionError] = useState<string>()
  useEffect(() => {
    const listener = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', listener)
    return () => document.removeEventListener('visibilitychange', listener)
  }, [])
  const release = useQuery({
    queryKey: ['release', releaseId],
    queryFn: ({ signal }) => gatewayApi.release(releaseId, signal),
    enabled: Boolean(releaseId),
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) =>
      shouldPollRelease(query.state.data, visible && active) ? 2_000 : false,
  })
  const draft = useQuery({
    queryKey: ['draft', groupId],
    queryFn: ({ signal }) => gatewayApi.draft(groupId, signal),
    enabled: rollbackOpen,
  })
  const diff = useQuery({
    queryKey: ['release-diff', releaseId],
    queryFn: ({ signal }) => gatewayApi.releaseDiff(releaseId, signal),
    enabled: diffOpen && Boolean(releaseId),
    retry: false,
  })
  const retry = useMutation({
    mutationFn: () => gatewayApi.retryRelease(releaseId, createLogicalTrace()),
    onMutate: () => setActionError(undefined),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['release', releaseId] })
      void message.success('已提交重试，等待当前集群观测')
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : 'Retry 失败'),
  })
  const rollback = useMutation({
    mutationFn: () =>
      gatewayApi.rollback(
        groupId,
        releaseId,
        draft.data!.revision,
        reason,
        createLogicalTrace(),
      ),
    onMutate: () => setActionError(undefined),
    onSuccess: (created) => {
      setRollbackOpen(false)
      void message.success(`回滚已创建新 Release：${created.id}`)
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : '回滚创建失败'),
  })
  if (release.isLoading) return <LoadingBlock />
  if (release.error || !release.data) return <QueryFailure error={release.error} />
  const status = release.data.status.toUpperCase()
  const native = hasNativeRelease(release.data)
  const outcome = releaseOutcome(release.data)
  const retryable = native && ['FAILED', 'TIMEOUT', 'UNKNOWN'].includes(status)
  const rollbackSource = native && outcome === 'SUCCESS'
  const exposures = release.data.exposureOutcomes ?? []
  const recoveryMessage = release.data.partialApplied
    ? '该 Release 存在部分生效，不能视为成功。'
    : status === 'FAILED'
      ? 'Release 发布失败，不能视为成功。'
      : status === 'TIMEOUT'
        ? 'Release 已超时，不能视为成功。'
        : status === 'UNKNOWN'
          ? 'Release 状态未知，不能视为成功。'
          : undefined
  return (
    <section style={{ width: '100%' }}>
      {!embedded && <Typography.Title level={2}>Release {release.data.id}</Typography.Title>}
      {recoveryMessage && (
        <Alert
          type="error"
          showIcon
          title={recoveryMessage}
          description={retryable
            ? '请核对当前集群证据、结构化 Diff 和审计记录后重试此发布。'
            : '请核对集群证据及审计记录。'}
          action={canPublish && retryable ? (
            <Button size="small" disabled={retry.isPending} onClick={() => retry.mutate()}>
              重试该 Release
            </Button>
          ) : undefined}
        />
      )}
      <Card className="section-row">
        <Descriptions column={2}>
          <Descriptions.Item label="Release ID">{release.data.id}</Descriptions.Item>
          <Descriptions.Item label="当前发布证据"><StatusTag status={outcome === 'HISTORICAL' ? 'UNKNOWN' :
            status === 'SUCCESS' && outcome !== 'SUCCESS' ? 'PUBLISHING' : status} partialApplied={release.data.partialApplied} /></Descriptions.Item>
          {!native && <Descriptions.Item label="历史发布状态">{release.data.status}</Descriptions.Item>}
          <Descriptions.Item label="Change ID">{release.data.changeId ?? '-'}</Descriptions.Item>
          <Descriptions.Item label="Draft Revision">{release.data.draftRevision}</Descriptions.Item>
          <Descriptions.Item label="Rollback Of">{release.data.rollbackOfReleaseId ?? '-'}</Descriptions.Item>
          <Descriptions.Item label="变更原因">{release.data.changeReason}</Descriptions.Item>
        </Descriptions>
        <Space wrap>
          <Button onClick={() => setDiffOpen(true)}>
            查看 Release Diff
          </Button>
          <Button disabled={!canPublish || !retryable || retry.isPending} loading={retry.isPending} onClick={() => retry.mutate()}>
            重试当前发布
          </Button>
          <Button danger disabled={!canRollback || !rollbackSource || rollback.isPending} onClick={() => {
            setActionError(undefined)
            setRollbackOpen(true)
          }}>
            创建回滚 Release
          </Button>
        </Space>
        {actionError && <Alert className="section-row" type="warning" showIcon title={actionError} />}
      </Card>
      {!native && <Alert className="section-row" type="info" title="历史记录仅供审计，当前集群状态未知" />}
      {native && (
        <Card title="Kubernetes 集群目标" className="section-row">
          <Table<ReleaseClusterTarget>
            rowKey={target => target.clusterId + '/' + target.namespace + '/' + target.name}
            dataSource={release.data.clusterTargets ?? []}
            pagination={false}
            columns={[
              {title: '集群', dataIndex: 'clusterId'},
              {title: '资源', render: (_, target) => target.kind + ' ' + target.namespace + '/' + target.name},
              {title: 'UID', dataIndex: 'uid'},
              {title: 'Kubernetes 世代', dataIndex: 'metadataGeneration'},
              {title: '资源版本', dataIndex: 'resourceVersion'},
              {title: '观测', render: (_, target) => target.converged ? '已收敛' : '尚待证据'},
            ]}
          />
        </Card>
      )}
      {exposures.length > 0 && <Card title="发布 URL" className="section-row">
        <Table<ReleaseExposureOutcome> rowKey="exposureId" dataSource={exposures} pagination={false}
          columns={[
            {title: 'URL 标识', dataIndex: 'exposureId'},
            {title: '期望世代', dataIndex: 'desiredGeneration'},
            {title: '观测世代', dataIndex: 'observedGeneration'},
            {title: '当前期望', dataIndex: 'effectiveState'},
            {title: '发布结果', render: (_, exposure) => exposure.result ?? '等待观测'},
            {title: '错误码', dataIndex: 'errorCode'},
          ]}
          expandable={{expandedRowRender: exposure => <ExposureStatePanel key={exposure.exposureId}
            exposureId={exposure.exposureId} canRead={canReadExposure} canWrite={canChangeExposure && exposureFieldsWritable}
            canReopen={canReopenExposure} />}}
        />
      </Card>}
      <Tabs
        items={(release.data.attempts ?? []).map((attempt: ReleaseAttempt) => ({
          key: String(attempt.attemptNo),
          label: `历史 Attempt ${attempt.attemptNo}`,
          children: (
            <Card>
              <Descriptions>
                <Descriptions.Item label="状态"><StatusTag status={attempt.status} /></Descriptions.Item>
                <Descriptions.Item label="开始">{attempt.startedAt}</Descriptions.Item>
                <Descriptions.Item label="结束">{attempt.completedAt ?? '-'}</Descriptions.Item>
                <Descriptions.Item label="错误">{attempt.errorCode ?? '-'}</Descriptions.Item>
              </Descriptions>
              <Table<ReleaseTarget>
                rowKey={(target) => `${target.instanceId}:${target.leaseId}`}
                dataSource={attempt.targets}
                scroll={{ x: 1050 }}
                columns={[
                  { title: 'Engine Role', render: (_, target) => target.engineRole ?? 'UNKNOWN' },
                  { title: 'Engine Instance', dataIndex: 'instanceId' },
                  { title: 'Lease', dataIndex: 'leaseId' },
                  { title: '历史 ACK', render: (_, target) => <StatusTag status={target.status} /> },
                  { title: 'Applied Version', dataIndex: 'appliedVersion' },
                  { title: 'Artifact SHA', dataIndex: 'appliedArtifactSha256' },
                  { title: '错误码', dataIndex: 'errorCode' },
                  { title: '最后更新', dataIndex: 'observedAt' },
                ]}
              />
            </Card>
          ),
        }))}
      />
      <JsonPanel title="Validation Report" value={release.data.validationReport} />
      <JsonPanel title="Structured Diff" value={release.data.structuredDiff} />
      <Drawer
        title="Release Diff"
        open={diffOpen}
        onClose={() => setDiffOpen(false)}
        size="large"
      >
        {diff.isLoading ? <LoadingBlock />
          : diff.error ? <QueryFailure error={diff.error} retry={() => void diff.refetch()} />
            : diff.data ? <JsonPanel title="Structured Release Diff" value={diff.data} />
              : <Typography.Text type="secondary">暂无 Release Diff</Typography.Text>}
      </Drawer>
      <Modal
        title="创建回滚 Release"
        open={rollbackOpen}
        onCancel={() => setRollbackOpen(false)}
        onOk={() => {if (canRollback) rollback.mutate()}}
        okButtonProps={{ danger: true, disabled: !canRollback || !reason.trim() || !draft.data }}
        confirmLoading={rollback.isPending}
      >
        <Alert type="warning" showIcon title="回滚不会修改历史 Release，而会基于目标内容创建新的 Release。" />
        <Input.TextArea disabled={!canRollback} className="section-row" rows={4} placeholder="必填变更原因" value={reason} onChange={(event) => setReason(event.target.value)} />
      </Modal>
    </section>
  )
}
