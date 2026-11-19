import { isDigest, isSiId } from '../../api/types'
import type { DraftPolicy, McpApiMapping } from '../../api/types'

export const parseJsonObject = (value: string, field: string): Record<string, unknown> => {
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error(`${field} 必须是合法 JSON`)
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    throw new Error(`${field} 必须是 JSON 对象`)
  }
  return parsed as Record<string, unknown>
}

export const mappingFromPolicy = (policy: DraftPolicy): McpApiMapping | undefined => {
  if (policy.policyType !== 'MCP_API_MAPPING' || policy.policyScope !== 'OPERATION') return
  const { siServer, sourceOperation, additionalPermissions, minimumRiskLevel, disabled } = policy.policyContent ?? {}
  if (!isSiId(siServer?.resourceId) || !isSiId(siServer.versionId) || !isSiId(siServer.versionNo)
    || !isDigest(siServer.digestSha256) || !isSiId(sourceOperation?.operationId) || !isDigest(sourceOperation.definitionDigest)
    || ![siServer.bizCode, siServer.namespaceCode, siServer.envCode, siServer.resourceKey, sourceOperation.operationKey]
      .every((field) => typeof field === 'string' && Boolean(field.trim()))
    || (siServer.ownerAppCode !== undefined && (typeof siServer.ownerAppCode !== 'string' || !siServer.ownerAppCode.trim()))
    || !Array.isArray(additionalPermissions) || !additionalPermissions.every((value) => typeof value === 'string')
    || (minimumRiskLevel !== undefined && !['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(minimumRiskLevel))
    || typeof disabled !== 'boolean') return
  return { siServer, sourceOperation, additionalPermissions, minimumRiskLevel, disabled }
}
