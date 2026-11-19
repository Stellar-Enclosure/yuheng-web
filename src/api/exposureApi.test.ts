import {beforeEach, describe, expect, it, vi} from 'vitest'
import {apiRequestWithResponse, GatewayApiError} from './client'
import {exposureApi} from './exposureApi'
import {createLogicalTrace} from './trace'

vi.mock('./client', async importOriginal => {
  const original = await importOriginal<typeof import('./client')>()
  return {...original, apiRequestWithResponse: vi.fn()}
})

const id = '9223372036854775807'
const etag = '"exposure-9223372036854775807-v9007199254740993"'
const trace = createLogicalTrace()
const path = '/api/v1/yuheng/admin/exposures/' + id
const view = {
  exposureId: id, gatewayGroupId: '800001', routeId: 'orders-read', releaseId: '820001',
  url: 'https://api.example.invalid/orders', method: 'GET', desiredState: 'CLOSED', observedState: 'OPEN',
  desiredGeneration: '9007199254740993', observedGeneration: '9007199254740992', reconcileStatus: 'PENDING',
  terminal: false, contentSha256: 'f'.repeat(64), kubernetesRoute: null, conditions: [],
  lastErrorCode: null, updatedAt: '2026-11-19T17:00:00.000000Z',
}
const request = {etag, idempotencyKey: 'command-01', trace, state: 'CLOSED' as const, changeReason: '关停测试'}
const respond = (status: number, headers: HeadersInit = {ETag: etag}) =>
  vi.mocked(apiRequestWithResponse).mockResolvedValueOnce({status, headers: new Headers(headers), data: view})

beforeEach(() => vi.resetAllMocks())

describe('direct exposure API', () => {
  it('uses only a bodyless GET and preserves ETag and Long values verbatim', async () => {
    respond(200)
    const abort = new AbortController()
    await expect(exposureApi.get(id, abort.signal)).resolves.toEqual({view, etag})
    expect(apiRequestWithResponse).toHaveBeenCalledWith(path, {method: 'GET', signal: abort.signal})
  })

  it.each([200, 202] as const)('preserves HTTP %i and sends the explicit state command with the original ETag', async status => {
    respond(status, {ETag: etag, ...(status === 202 ? {'Retry-After': '2'} : {})})
    await expect(exposureApi.replace(id, request)).resolves.toMatchObject({view, etag, status})
    expect(apiRequestWithResponse).toHaveBeenCalledWith(path + '/state', expect.objectContaining({
      method: 'PUT', headers: {'If-Match': etag}, idempotencyKey: request.idempotencyKey,
      trace, body: {state: 'CLOSED', changeReason: '关停测试'},
    }))
    expect(apiRequestWithResponse).toHaveBeenCalledOnce()
  })

  it.each([412, 428])('reports HTTP %i to the caller for explicit refresh', async status => {
    vi.mocked(apiRequestWithResponse).mockRejectedValueOnce(new GatewayApiError(status, 'PRECONDITION', 'precondition'))
    await expect(exposureApi.replace(id, request)).rejects.toHaveProperty('status', status)
    expect(apiRequestWithResponse).toHaveBeenCalledOnce()
  })

  it('keeps a read available when CORS hides ETag, but blocks writes with missing or weak tags', async () => {
    respond(200, {})
    await expect(exposureApi.get(id)).resolves.toEqual({view, etag: null})
    vi.mocked(apiRequestWithResponse).mockClear()
    await expect(exposureApi.replace(id, {...request, etag: ''})).rejects.toHaveProperty('status', 428)
    await expect(exposureApi.replace(id, {...request, etag: 'W/' + etag})).rejects.toHaveProperty('status', 428)
    expect(apiRequestWithResponse).not.toHaveBeenCalled()
  })
})
