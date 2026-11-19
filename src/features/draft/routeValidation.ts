import { ciliumMethods, type RouteFormValues } from './routeTransport'

const hostLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i

function validHostname(host: string): boolean {
  if (host.length > 253 || /[\s:/\\?#@%]/.test(host) || host.endsWith('.')) return false
  const name = host.startsWith('*.') ? host.slice(2) : host
  if (!name || name.includes('*')) return false
  try {
    const ascii = [...name].some(character => character.charCodeAt(0) > 127) ? new URL('https://' + name).hostname : name
    return ascii.length <= 253 && ascii.split('.').every(label => hostLabel.test(label))
  } catch {
    return false
  }
}

function validPath(path: string): boolean {
  if (path.length > 1024 || !path.startsWith('/') || path.includes('//') || /[\s\\{}*?#<>"^`|[\]]/.test(path)
    || /%(?![0-9a-f]{2})/i.test(path)) return false
  const unsafeOctet = [...path.matchAll(/%([0-9a-f]{2})/gi)].some(([, hex]) => {
    const octet = Number.parseInt(hex, 16)
    return octet < 32 || octet === 127 || octet === 92
  })
  return !unsafeOctet && ![...path].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
    && !path.replace(/%2e/gi, '.').split('/').some(segment => segment === '.' || segment === '..')
}

export function validatePublicationMatch(values: RouteFormValues) {
  const issues: {path: 'host' | 'httpMethod' | 'pathPattern' | 'pathMatchType' | 'operationId'; code: string; message: string}[] = []
  const host = values.host?.trim()
  const path = values.pathPattern?.trim()
  const method = values.httpMethod?.trim().toUpperCase()
  const match = values.pathMatchType ?? 'EXACT'
  if (!host || !validHostname(host)) issues.push({path: 'host', code: 'ROUTE_HOST_INVALID', message: '请填写有效的 Host。通配域名须经平台审批。'})
  if (!method || !ciliumMethods.some(candidate => candidate === method)) {
    issues.push({path: 'httpMethod', code: 'ROUTE_METHOD_INVALID', message: '请选择有效的 HTTP Method。'})
  }
  if (!path || !validPath(path)) {
    issues.push({path: 'pathPattern', code: 'ROUTE_PATH_INVALID', message: '请填写以 / 开头的明确路径，路径模板和通配符需要重新登记。'})
  }
  if (match !== 'EXACT' && match !== 'PATH_PREFIX') {
    issues.push({path: 'pathMatchType', code: 'ROUTE_MATCH_UNSUPPORTED', message: '请选择精确匹配或已审批的路径前缀。'})
  } else if (match === 'PATH_PREFIX' && path === '/') {
    issues.push({path: 'pathPattern', code: 'ROUTE_PREFIX_UNBOUNDED', message: '前缀须指向获批的子树。'})
  }
  if (values.operationProtocol !== 'HTTP') {
    issues.push({path: 'operationId', code: 'ROUTE_PROTOCOL_UNSUPPORTED', message: '请登记 HTTP Operation。外部 RPC 需使用独立 HTTP/JSON 适配。'})
  }
  return issues
}

export const validatePublicRoute = (operationExternalAccessible: boolean): string | undefined =>
  operationExternalAccessible ? undefined : 'PUBLIC Route 不能引用 externalAccessible=false 的内部接口'
