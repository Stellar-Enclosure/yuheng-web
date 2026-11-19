import {describe, expect, it} from 'vitest'
import type {DraftPolicy} from '../../api/types'
import {mappingFromPolicy, parseJsonObject} from './mcpValidation'

const digest = 'd'.repeat(64)
const pin = {resourceId: '9223372036854775807', versionId: '9007199254740993', versionNo: '1', digestSha256: digest,
  bizCode: 'retail', namespaceCode: 'ops', envCode: 'test', ownerAppCode: 'orders', resourceKey: 'orders'}
const policy: DraftPolicy = {policyId: 'maps', policyType: 'MCP_API_MAPPING', policyScope: 'OPERATION', enabled: true,
  policyContent: {siServer: pin, sourceOperation: {operationId: '72', operationKey: 'getOrder', definitionDigest: digest},
    additionalPermissions: [], disabled: false}}

describe('read-only MCP mapping references', () => {
  it('keeps exact immutable IDs and selects only the native policy type', () => {
    expect(mappingFromPolicy(policy)?.siServer).toEqual(pin)
    expect(mappingFromPolicy({...policy, policyScope: 'GLOBAL'})).toBeUndefined()
  })

  it.each([{versionId: 9007199254740992}, {resourceId: '9223372036854775808'}, {digestSha256: 'invalid'}])('rejects an invalid or rounded immutable reference %j', change => {
    expect(mappingFromPolicy({...policy, policyContent: {...policy.policyContent, siServer: {...pin, ...change}}})).toBeUndefined()
  })

  it('requires an object for approval arguments', () => {
    expect(parseJsonObject('{"order":"42"}', '参数')).toEqual({order: '42'})
    expect(() => parseJsonObject('[]', '参数')).toThrow('JSON 对象')
  })
})
