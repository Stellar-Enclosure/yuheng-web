import {apiRequestWithResponse, GatewayApiError, retryAfterSeconds, type ApiResponse} from './client'
import type {LogicalTrace} from './trace'

export type ExposureState = 'OPEN' | 'CLOSED' | 'WITHDRAWN'
export type ExposureReconcileStatus = 'PENDING' | 'RECONCILING' | 'SYNCED' | 'FAILED'

export interface ExposureCondition {
  readonly type: string
  readonly status: 'True' | 'False' | 'Unknown'
  readonly reason: string
  readonly message: string
  readonly observedGeneration: string
  readonly lastTransitionTime: string
}

export interface ExposureRouteObservation {
  readonly kind: 'HTTPRoute'
  readonly namespace: string
  readonly name: string
  readonly uid: string
  readonly resourceVersion: string
  readonly metadataGeneration: string
  readonly controllerName: string | null
  readonly conditionObservedGeneration: string | null
  readonly attached: boolean
}

export interface ExposureView {
  readonly exposureId: string
  readonly gatewayGroupId: string
  readonly routeId: string
  readonly url: string
  readonly method: string
  readonly desiredState: ExposureState
  readonly observedState: ExposureState | 'UNKNOWN'
  readonly desiredGeneration: string
  readonly observedGeneration: string
  readonly reconcileStatus: ExposureReconcileStatus
  readonly releaseId: string
  readonly contentSha256: string
  readonly terminal: boolean
  readonly kubernetesRoute: ExposureRouteObservation | null
  readonly conditions: readonly ExposureCondition[]
  readonly lastErrorCode: string | null
  readonly updatedAt: string
}

export interface ExposureRead {
  readonly view: ExposureView
  readonly etag: string | null
}

export interface ExposureCommand {
  readonly state: ExposureState
  readonly changeReason: string
  readonly etag: string
  readonly idempotencyKey: string
  readonly trace?: LogicalTrace
}

export interface ExposureCommandResult extends ExposureRead {
  readonly status: 200 | 202
  readonly retryAfter?: number
}

const isLong = (value: unknown, allowZero = false): value is string =>
  typeof value === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(value) && (allowZero || value !== '0')
  && BigInt(value) <= 9223372036854775807n

const states = ['OPEN', 'CLOSED', 'WITHDRAWN']
const reconcileStatuses = ['PENDING', 'RECONCILING', 'SYNCED', 'FAILED']
const path = (exposureId: string) => {
  if (!isLong(exposureId)) throw new GatewayApiError(400, 'YUHENG_EXPOSURE_REQUEST_INVALID', '无效的 URL 标识')
  return '/api/v1/yuheng/admin/exposures/' + exposureId
}

function strongTag(value: string | null, id: string): string | null {
  const match = /^"exposure-([1-9][0-9]{0,18})-v(0|[1-9][0-9]{0,18})"$/.exec(value ?? '')
  return match?.[1] === id && isLong(match[2], true) ? value : null
}

function read(response: ApiResponse<ExposureView>, id: string): ExposureRead {
  const view = response.data
  if (!view || view.exposureId !== id || !isLong(view.desiredGeneration) || !isLong(view.observedGeneration, true)
    || !states.includes(view.desiredState) || (view.observedState !== 'UNKNOWN' && !states.includes(view.observedState))
    || !reconcileStatuses.includes(view.reconcileStatus) || !Array.isArray(view.conditions)
    || view.terminal !== (view.desiredState === 'WITHDRAWN')) {
    throw new GatewayApiError(502, 'YUHENG_EXPOSURE_INVALID_RESPONSE', 'URL 状态响应不完整')
  }
  return {view, etag: strongTag(response.headers.get('ETag'), id)}
}

export const exposureApi = {
  async get(exposureId: string, signal?: AbortSignal): Promise<ExposureRead> {
    const response = await apiRequestWithResponse<ExposureView>(path(exposureId), {method: 'GET', signal})
    if (response.status !== 200) throw new GatewayApiError(502, 'YUHENG_EXPOSURE_INVALID_RESPONSE', '无法读取当前 URL 状态')
    return read(response, exposureId)
  },

  async replace(exposureId: string, command: ExposureCommand): Promise<ExposureCommandResult> {
    const target = path(exposureId) + '/state'
    const etag = strongTag(command.etag, exposureId)
    if (!etag) throw new GatewayApiError(428, 'YUHENG_EXPOSURE_PRECONDITION_REQUIRED', '请先读取当前 URL 版本')
    const changeReason = command.changeReason.trim()
    if (!changeReason || changeReason.length > 1024 || !states.includes(command.state)
      || !/^[A-Za-z0-9._-]{1,128}$/.test(command.idempotencyKey)) {
      throw new GatewayApiError(422, 'YUHENG_EXPOSURE_REQUEST_INVALID', 'URL 状态命令不完整')
    }
    const response = await apiRequestWithResponse<ExposureView>(target, {
      method: 'PUT',
      headers: {'If-Match': etag},
      idempotencyKey: command.idempotencyKey,
      trace: command.trace,
      body: {state: command.state, changeReason},
    })
    if (response.status !== 200 && response.status !== 202) {
      throw new GatewayApiError(502, 'YUHENG_EXPOSURE_INVALID_RESPONSE', '无法确认 URL 状态命令的受理结果')
    }
    return {...read(response, exposureId), status: response.status, retryAfter: retryAfterSeconds(response.headers.get('Retry-After'))}
  },
}
