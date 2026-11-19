import { describe, expect, it } from 'vitest'
import { historicalRouteFields, readRouteForm, writeCanonicalRoute } from './routeTransport'

const route = {host: 'api.example.com', httpMethod: 'GET', pathPattern: '/orders', accessZones: ['PUBLIC'], priority: 0}

describe('Cilium route draft transport', () => {
  it('loads legacy matching for review without guessing a host', () => {
    const legacy = {listener: 'PUBLIC', method: 'get', path: '/orders/**', transportPolicy: {profile: 'OPENAI_HTTP' as const}}
    expect(readRouteForm(legacy)).toEqual({host: undefined, httpMethod: 'GET', pathPattern: '/orders/**', pathMatchType: 'EXACT'})
    expect(historicalRouteFields(legacy)).toEqual(['旧匹配字段', '访问区域', '旧传输策略', '缺少 Host', '旧路径模板'])
  })

  it.each([
    {transportPolicy: {profile: 'DEFAULT' as const}},
    {transportPolicy: {retryEnabled: true}},
    {transportPolicy: {transportProtocol: 'WEBSOCKET' as const}},
    {transportPolicy: {futureOption: 'https-upstream'}},
  ])('marks old transport policy as historical for migration review', old => {
    expect(historicalRouteFields({...route, ...old})).toEqual(['旧传输策略'])
  })

  it('recognizes harmless explicit off flags and sends only supported fields', () => {
    expect(historicalRouteFields({...route, transportPolicy: {retryEnabled: false, bodyLogEnabled: false}})).toEqual([])
    const input = {...readRouteForm(route), host: ' api.example.com ', httpMethod: ' get ', backendUrl: 'http://legacy.invalid',
      advancedContent: '{}', transportPolicy: {retryEnabled: true}}
    expect(writeCanonicalRoute(input, true)).toEqual({...route, pathMatchType: 'EXACT', yuhengRouteSource: 'YAML'})
  })
})
