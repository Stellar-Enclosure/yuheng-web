import type { GatewayRouteContent } from '../../api/types'

export const ciliumRouteDescription = 'HTTPRoute · 网关终止 HTTPS · 明文 HTTP/1.1 回源'
export const ciliumMethods = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'CONNECT', 'OPTIONS', 'TRACE', 'PATCH', '*'] as const

export type RouteFormValues = {
  host?: string
  httpMethod?: string
  pathPattern?: string
  pathMatchType?: string
  operationProtocol?: string
  confirmMigration?: boolean
}

const understoodFields = new Set([
  'host', 'httpMethod', 'pathPattern', 'pathMatchType', 'accessZones', 'priority', 'transportPolicy',
  'yuhengRouteSource', 'listener', 'method', 'path',
])
const oldTransportFields = new Set(['profile', 'transportProtocol', 'requestBodyMode', 'responseMode', 'maxRequestBodyBytes',
  'connectTimeoutMs', 'responseHeaderTimeoutMs', 'streamIdleTimeoutMs', 'totalTimeoutMs', 'websocketIdleTimeoutMs',
  'websocketMaxFrameBytes', 'bodyLogEnabled', 'retryEnabled'])

const text = (value: unknown) => typeof value === 'string' ? value.trim() || undefined : undefined

export const readRouteForm = (content: GatewayRouteContent): RouteFormValues => ({
  host: text(content.host),
  httpMethod: (text(content.httpMethod) ?? text(content.method))?.toUpperCase(),
  pathPattern: text(content.pathPattern) ?? text(content.path),
  pathMatchType: text(content.pathMatchType) ?? 'EXACT',
})

export function historicalRouteFields(content: GatewayRouteContent): string[] {
  const fields = Object.keys(content).filter(key => !understoodFields.has(key))
  if (content.listener !== undefined || content.method !== undefined || content.path !== undefined) fields.push('旧匹配字段')
  if (content.priority != null && content.priority !== 0) fields.push('优先级')
  if (content.yuhengRouteSource != null && content.yuhengRouteSource !== 'YAML') fields.push('来源')
  if (!Array.isArray(content.accessZones) || !content.accessZones.includes('PUBLIC')
    || content.accessZones.some(zone => zone !== 'PUBLIC')) fields.push('访问区域')
  const transport = content.transportPolicy
  if (transport != null && (typeof transport !== 'object' || Array.isArray(transport)
    || Object.entries(transport).some(([key, value]) => !oldTransportFields.has(key)
      || (value != null && !((key === 'retryEnabled' || key === 'bodyLogEnabled') && value === false))))) {
    fields.push('旧传输策略')
  }
  const form = readRouteForm(content)
  if (!form.host) fields.push('缺少 Host')
  if (form.pathPattern && /[{}*]/.test(form.pathPattern)) fields.push('旧路径模板')
  return fields
}

export const writeCanonicalRoute = (values: RouteFormValues, yamlManaged = false): GatewayRouteContent => ({
  host: text(values.host),
  httpMethod: text(values.httpMethod)?.toUpperCase(),
  pathPattern: text(values.pathPattern),
  pathMatchType: values.pathMatchType ?? 'EXACT',
  accessZones: ['PUBLIC'],
  priority: 0,
  ...(yamlManaged ? {yuhengRouteSource: 'YAML'} : {}),
})
