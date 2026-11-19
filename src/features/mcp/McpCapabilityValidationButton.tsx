import { useMutation } from '@tanstack/react-query'
import { Alert, Button, Space } from 'antd'
import { gatewayApi } from '../../api/gatewayApi'
import type { ValidationReport } from '../../api/types'
import { useCapability } from '../../app/capabilities'
import { QueryFailure } from '../../components/QueryState'

export const McpCapabilityValidationButton = ({ gatewayGroupId, onValidated }: {
  gatewayGroupId: string
  onValidated: (report?: ValidationReport) => void
}) => {
  const canValidate = useCapability('yuheng.button.McpCapabilityValidationButton.canValidateDraft')
  const validation = useMutation({
    mutationFn: () => gatewayApi.validateDraft(gatewayGroupId, undefined),
    onMutate: () => onValidated(undefined),
    onSuccess: onValidated,
  })
  return <Space direction="vertical">
    <Button disabled={!canValidate || !gatewayGroupId} loading={validation.isPending} onClick={() => validation.mutate()}>
      校验接入草稿
    </Button>
    {validation.error && <QueryFailure error={validation.error} />}
    {validation.data && <Alert type={validation.data.valid ? 'success' : 'error'} showIcon
      title={validation.data.valid ? '草稿校验通过' : '草稿校验失败'} />}
  </Space>
}
