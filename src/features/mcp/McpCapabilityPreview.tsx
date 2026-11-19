import { Alert, Button, Card, Space } from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ValidationReport } from '../../api/types'
import { useCapability } from '../../app/capabilities'
import { McpCapabilityValidationButton } from './McpCapabilityValidationButton'

export const McpCapabilityPreview = ({ gatewayGroupId }: { gatewayGroupId: string }) => {
  const navigate = useNavigate()
  const canPublish = useCapability('yuheng.button.McpCapabilityPreview.canPublish')
  const [report, setReport] = useState<ValidationReport>()
  return <Card title="校验与发布接入">
    <Space direction="vertical" className="full-width">
      <McpCapabilityValidationButton gatewayGroupId={gatewayGroupId} onValidated={setReport} />
      {(report?.errors ?? []).map(issue => <Alert key={`${issue.path}:${issue.code}`} type="error" showIcon
        title={issue.code} description={`${issue.path} · ${issue.message}`} />)}
      {(report?.warnings ?? []).map(issue => <Alert key={`${issue.path}:${issue.code}`} type="warning" showIcon
        title={issue.code} description={`${issue.path} · ${issue.message}`} />)}
      <Button type="primary" disabled={!canPublish || report?.valid !== true}
        onClick={() => navigate(`/yuheng-groups/${encodeURIComponent(gatewayGroupId)}/releases`)}>
        打开发布工作台
      </Button>
    </Space>
  </Card>
}
