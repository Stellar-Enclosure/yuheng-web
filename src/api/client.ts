import {ApiError} from '@stellar-enclosure/stellar-enclosure-web-shared'
import type {AdminErrorBody} from './types'
import {createLogicalTrace, type LogicalTrace, traceHeaders} from './trace'

import {createWorkspaceTransport} from '../auth/authTransport'
import type {WorkspaceResource} from '../auth/workspaceResource'
const CONTRACT_VERSION = 'v1'

const traceIdFromTraceparent = (value: string | null): string | undefined => {
  const parts = value?.split('-')
  return parts?.length === 4 && /^[0-9a-f]{32}$/.test(parts[1])
    ? parts[1]
    : undefined
}

export type ApiRequest = Omit<RequestInit, 'body'> & {
  body?: unknown
  trace?: LogicalTrace
  idempotencyKey?: string
}

export class GatewayApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly traceId?: string,
    readonly currentRevision?: number,
    readonly fields: AdminErrorBody['errors'] = [],
    readonly retryAfterSeconds?: number,
  ) {
    super(message)
    this.name = 'GatewayApiError'
  }

  get category():
    | 'UNAUTHENTICATED'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'CONFLICT'
    | 'VALIDATION'
    | 'SERVER'
    | 'NETWORK'
    | 'UNKNOWN' {
    if (this.status === 0) return 'NETWORK'
    if (this.status === 401) return 'UNAUTHENTICATED'
    if (this.status === 403) return 'FORBIDDEN'
    if (this.status === 404) return 'NOT_FOUND'
    if (this.status === 409) return 'CONFLICT'
    if (this.status === 422) return 'VALIDATION'
    if (this.status >= 500) return 'SERVER'
    return 'UNKNOWN'
  }
}

export const retryAfterSeconds = (value: string | null): number | undefined => {
  if (!value) return undefined
  const seconds = /^[0-9]+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000)
  return Number.isSafeInteger(seconds) ? Math.max(0, seconds) : undefined
}

const decodeError = async (response: Response): Promise<GatewayApiError> => {
  let body: AdminErrorBody
  try {
    const value: unknown = await response.json()
    body = typeof value === 'object' && value !== null && !Array.isArray(value) ? value as AdminErrorBody : {}
  } catch {
    body = {}
  }
  return new GatewayApiError(
    response.status,
    body.code ?? `HTTP_${response.status}`,
    body.message ?? `Yuheng Admin 请求失败（${response.status}）`,
    body.traceId ?? traceIdFromTraceparent(response.headers.get('traceparent')),
    body.currentRevision,
    body.errors,
    retryAfterSeconds(response.headers.get('Retry-After')),
  )
}

export interface ApiResponse<T> {
  readonly status: number
  readonly headers: Headers
  readonly data: T
}

export const apiRequestWithResponse = async <T>(
  path: string,
  request: ApiRequest = {},
  resource: WorkspaceResource = 'yuheng',
): Promise<ApiResponse<T>> => {
  const trace = request.trace ?? createLogicalTrace()
  const headers = new Headers(request.headers)
  headers.delete('X-Admin-Actor-Id')
  headers.set('Accept', 'application/json')
  headers.set('X-Yuheng-Contract-Version', CONTRACT_VERSION)
  Object.entries(traceHeaders(trace)).forEach(([name, value]) => headers.set(name, value))
  if (request.idempotencyKey) {
    headers.set('Idempotency-Key', request.idempotencyKey)
  }
  let body: BodyInit | undefined
  if (request.body instanceof FormData) {
    body = request.body
  } else if (request.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(request.body)
  }
  let response: Response | undefined
  const transport = createWorkspaceTransport(resource, async (...args) => {
    const value = await globalThis.fetch(...args)
    response = value.ok ? value : value.clone()
    return value
  })
  try {
    const value = await transport.request<T>(path, {...request, body, headers})
    if (!response) throw new Error('应用请求未返回响应')
    if (!response.ok) {
      throw await decodeError(response)
    }
    const responseContract = response.headers.get('X-Yuheng-Contract-Version')
    if (responseContract && responseContract !== CONTRACT_VERSION && (request.method ?? 'GET').toUpperCase() !== 'GET') {
      throw new GatewayApiError(
        409,
        'YUHENG_ADMIN_CONTRACT_MISMATCH',
        `服务端契约 ${responseContract} 与前端 ${CONTRACT_VERSION} 不兼容`,
        trace?.traceId,
      )
    }
    return {status: response.status, headers: response.headers, data: value}
  } catch (error) {
    if (error instanceof GatewayApiError || error instanceof DOMException) throw error
    if (error instanceof ApiError) {
      if (response && !response.ok) throw await decodeError(response)
      throw new GatewayApiError(error.status, error.code, error.message, error.requestId ?? trace?.traceId)
    }
    throw new GatewayApiError(
      0,
      'YUHENG_ADMIN_NETWORK_ERROR',
      error instanceof Error ? error.message : 'Yuheng Admin 网络请求失败',
      trace?.traceId,
    )
  }
}


export const apiRequest = async <T>(path: string, request: ApiRequest = {}): Promise<T> =>
  (await apiRequestWithResponse<T>(path, request)).data
