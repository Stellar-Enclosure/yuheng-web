import { Alert, Button, Col, Row, Select, Space, Spin } from 'antd'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { GatewayApiError } from '../api/client'
import type { GatewayScopeBinding, Scope } from '../api/types'
import { useGatewayScopeBindings } from '../hooks/useGatewayScopeBindings'
import type { ScopeField } from '../hooks/scopeSearchParams'
import { useGlobalAlertSync } from './GlobalAlertCenter'

const labels: Record<ScopeField, string> = {
  bizCode: '业务域',
  namespace: '命名空间',
  env: '环境',
  appCode: '应用',
}

const optionsFor = (
  bindings: GatewayScopeBinding[],
  value: Partial<Scope>,
  field: ScopeField,
): Array<{ value: string; label: string }> => {
  const fields: ScopeField[] = ['bizCode', 'namespace', 'env', 'appCode']
  const index = fields.indexOf(field)
  const values = bindings
    .filter((binding) => fields
      .slice(0, index)
      .every((name) => !value[name] || binding[name] === value[name]))
    .map((binding) => binding[field])
  return [...new Set(values)].sort().map((item) => ({ value: item, label: item }))
}

export type GatewayScopeFilterProps = {
  fields: ScopeField[]
  value: Partial<Scope>
  required?: boolean
  onChange: (value: Partial<Scope>) => void
}

export const useGatewayScopeFilterItems = ({
  fields,
  value,
  required = false,
  onChange,
}: GatewayScopeFilterProps): {
  items: ReactNode[]
  errorAlert: ReactNode | null
  isLoading: boolean
} => {
  const bindings = useGatewayScopeBindings()
  const available = useMemo(() => bindings.data ?? [], [bindings.data])
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  })

  const apiError = bindings.error instanceof GatewayApiError ? bindings.error : undefined
  const errorAlert = useGlobalAlertSync(
    'gateway-scope-bindings',
    bindings.error
      ? {
          type: 'error',
          title: 'Tianshu Scope 加载失败',
          description: apiError?.message,
          retryLabel: '重试',
          onRetry: () => void bindings.refetch(),
        }
      : null,
  )

  useEffect(() => {
    if (!required || available.length === 0) return
    const missing = fields.some((field) => !value[field])
    if (!missing) return
    const first = available[0]
    if (!first) return
    const next: Partial<Scope> = { ...value }
    let changed = false
    for (const field of fields) {
      if (!next[field] && first[field]) {
        next[field] = first[field]
        changed = true
      }
    }
    if (changed) {
      onChangeRef.current(next)
    }
  }, [required, available, fields, value])

  const items = fields.map((field) => (
    <Select
      key={`scope-${field}`}
      allowClear={!required}
      style={{ width: '100%' }}
      loading={bindings.isLoading}
      aria-label={labels[field]}
      placeholder={`${labels[field]}${required ? '（必选）' : ''}`}
      value={value[field] || undefined}
      options={optionsFor(available, value, field)}
      onChange={(selected) => {
        const next = { ...value, [field]: selected ?? '' }
        fields.slice(fields.indexOf(field) + 1).forEach((later) => {
          if (later !== field) delete next[later]
        })
        onChange(next)
      }}
    />
  ))

  return { items, errorAlert, isLoading: bindings.isLoading }
}

export const GatewayScopeFilter = ({
  fields,
  value,
  required = false,
  onChange,
}: GatewayScopeFilterProps) => {
  const bindings = useGatewayScopeBindings()
  const fallbackAlert = useGlobalAlertSync(
    'gateway-scope-bindings',
    bindings.error
      ? {
          type: 'error',
          title: 'Tianshu Scope 加载失败',
          retryLabel: '重试',
          onRetry: () => void bindings.refetch(),
        }
      : null,
  )
  if (bindings.isLoading) return <Spin size="small" />
  if (bindings.error) {
    return fallbackAlert ?? (
      <Alert
        type="error"
        showIcon
        title="Tianshu Scope 加载失败"
        action={<Button size="small" onClick={() => void bindings.refetch()}>重试</Button>}
      />
    )
  }
  const available = bindings.data ?? []
  if (!available.length) {
    return <Alert type="info" showIcon title="暂无可用 Tianshu Scope Binding" />
  }
  return (
    <Row gutter={[8, 8]}>
      {fields.map((field) => (
        <Col key={field} xs={24} sm={12} md={6}>
          <Select
            allowClear={!required}
            style={{ width: '100%' }}
            aria-label={labels[field]}
            placeholder={`${labels[field]}${required ? '（必选）' : ''}`}
            value={value[field] || undefined}
            options={optionsFor(available, value, field)}
            onChange={(selected) => {
              const next = { ...value, [field]: selected ?? '' }
              fields.slice(fields.indexOf(field) + 1).forEach((later) => {
                if (later !== field) delete next[later]
              })
              onChange(next)
            }}
          />
        </Col>
      ))}
      <Col flex="auto">
        <Space />
      </Col>
    </Row>
  )
}
