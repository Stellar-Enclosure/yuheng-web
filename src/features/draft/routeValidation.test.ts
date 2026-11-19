import { describe, expect, it } from 'vitest'
import { validatePublicationMatch, validatePublicRoute } from './routeValidation'

const route = {host: 'api.example.com', httpMethod: 'GET', pathPattern: '/orders', pathMatchType: 'EXACT', operationProtocol: 'HTTP'}

describe('Cilium publication draft validation', () => {
  it('requires the host, a supported method and an absolute path', () => {
    expect(validatePublicationMatch({...route, host: '', httpMethod: 'gRPC', pathPattern: 'orders'}).map(issue => issue.code))
      .toEqual(['ROUTE_HOST_INVALID', 'ROUTE_METHOD_INVALID', 'ROUTE_PATH_INVALID'])
  })

  it('rejects native RPC, unbounded prefixes and nonliteral path matches', () => {
    expect(validatePublicationMatch({...route, pathPattern: '/orders/{id}', operationProtocol: 'RPC'}).map(issue => issue.code))
      .toEqual(['ROUTE_PATH_INVALID', 'ROUTE_PROTOCOL_UNSUPPORTED'])
    expect(validatePublicationMatch({...route, pathPattern: '/', pathMatchType: 'PATH_PREFIX'}))
      .toEqual([expect.objectContaining({code: 'ROUTE_PREFIX_UNBOUNDED'})])
    expect(validatePublicationMatch({...route, pathMatchType: 'REGEX'}))
      .toEqual([expect.objectContaining({code: 'ROUTE_MATCH_UNSUPPORTED'})])
  })

  it.each(['/orders/**', '/orders/../private', '/orders/.%2E/private', '/orders/%5c', '/orders/%00', '/orders/%2', '/orders?query=1'])('rejects ambiguous path %s', pathPattern => {
    expect(validatePublicationMatch({...route, pathPattern})).toEqual([expect.objectContaining({code: 'ROUTE_PATH_INVALID'})])
  })

  it('accepts syntactically valid wildcard hosts and bounded prefixes for server approval', () => {
    expect(validatePublicationMatch({...route, host: '*.example.com', pathPattern: '/orders/%2F', pathMatchType: 'PATH_PREFIX', httpMethod: '*'})).toEqual([])
    expect(validatePublicationMatch({...route, host: '*bad.example.com'})).toEqual([expect.objectContaining({code: 'ROUTE_HOST_INVALID'})])
    expect(validatePublicRoute(false)).toContain('externalAccessible=false')
    expect(validatePublicRoute(true)).toBeUndefined()
  })
})
