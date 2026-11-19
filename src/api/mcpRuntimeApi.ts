import type {PublicOAuthIdentity} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {workspaceAuth} from '../auth/authTransport'
import {apiRequestWithResponse, GatewayApiError, type ApiRequest} from './client'
import {newIdempotencyKey} from './trace'
import type {McpApproval, McpTask} from './types'

const root = '/api/v1/yuheng/admin/mcp'
export const mcpTaskReadScope = 'yuheng:mcp:runtime:read'
export const mcpTaskCancelScope = 'yuheng:mcp:write'
export const mcpApprovalScope = 'yuheng:mcp:approve'

type Actor = Pick<PublicOAuthIdentity, 'issuer' | 'tenantId' | 'subject'>
type Approval = {
  readonly serverCode: string
  readonly toolName: string
  readonly arguments: Record<string, unknown>
  readonly ttlSeconds: number
}

async function execute<T>(actor: Actor, scope: string, path: string, request: ApiRequest): Promise<T> {
  const grant = workspaceAuth['mcp-runtime']
  const capture = grant.context.capture(request.signal ?? undefined)
  const identity = await grant.identity()
  capture.assertCurrent()
  if (!identity) throw new GatewayApiError(401, 'MCP_RUNTIME_AUTHORIZATION_REQUIRED', '请先授权 MCP 执行资源')
  if (!grant.hasScope(scope) || identity.issuer !== actor.issuer || identity.tenantId !== actor.tenantId
    || identity.subject !== actor.subject) {
    throw new GatewayApiError(403, 'MCP_RUNTIME_AUTHORITY_MISMATCH', 'MCP 执行授权与当前管理身份或操作不匹配')
  }
  const result = await apiRequestWithResponse<T>(root + path, {...request, signal: capture.signal}, 'mcp-runtime')
  capture.assertCurrent()
  return result.data
}

export const mcpRuntimeApi = {
  tasks(actor: Actor, clientId?: string, signal?: AbortSignal) {
    const params = new URLSearchParams({tenantId: actor.tenantId})
    if (clientId) params.set('clientId', clientId)
    return execute<McpTask[]>(actor, mcpTaskReadScope, '/tasks?' + params, {signal})
  },
  async cancelTask(actor: Actor, taskId: string, expectedRevision: number) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !taskId.trim()) {
      throw new GatewayApiError(422, 'MCP_TASK_REVISION_INVALID', '任务版本无效，重新读取后再取消')
    }
    return execute<{cancelled: boolean}>(actor, mcpTaskCancelScope, '/tasks/' + encodeURIComponent(taskId) + '/cancel', {
      method: 'POST', body: {expectedRevision}, idempotencyKey: newIdempotencyKey(),
    })
  },
  issueApproval(actor: Actor, request: Approval) {
    return execute<McpApproval>(actor, mcpApprovalScope, '/approvals', {method: 'POST', body: request})
  },
}
