import {renderHook, cleanup} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {authorizationFixture} from '../test/permissionFixtures'
const current = vi.hoisted(() => ({authorization: undefined as ReturnType<typeof authorizationFixture> | undefined}))
vi.mock('../auth/AuthContext', () => ({useAuth: () => current}))
import {useCapability} from './capabilities'
afterEach(() => {cleanup(); current.authorization = undefined})
describe('resource permission guards', () => {
  it('requires a current matching permission snapshot', () => {
    current.authorization = authorizationFixture('yuheng')
    expect(renderHook(() => useCapability('yuheng.app.console')).result.current).toBe(true)
    current.authorization = {...current.authorization, snapshot: {...current.authorization.snapshot, authVersion: '2'}}
    expect(renderHook(() => useCapability('yuheng.app.console')).result.current).toBe(false)
  })
  it('does not interpret a wildcard as a permission grant', () => {
    const valid = authorizationFixture('yuheng')
    current.authorization = {...valid, snapshot: {...valid.snapshot, permissionCodes: ['*']}}
    expect(renderHook(() => useCapability('yuheng.app.console')).result.current).toBe(false)
  })
  it('denies expired and absent views', () => {
    expect(renderHook(() => useCapability('yuheng.app.console')).result.current).toBe(false)
    const valid = authorizationFixture('yuheng')
    current.authorization = {...valid, snapshot: {...valid.snapshot, snapshotExpiresAt: '2020-01-01T00:00:00Z'}}
    expect(renderHook(() => useCapability('yuheng.app.console')).result.current).toBe(false)
  })
  it.each([
    {codes: ['yuheng:read'], change: false, reopen: false, mapping: false},
    {codes: ['yuheng:exposures:reopen'], change: false, reopen: false, mapping: false},
    {codes: ['yuheng:exposures:write', 'yuheng:mcp:write'], change: true, reopen: false, mapping: false},
    {codes: ['yuheng:exposures:write', 'yuheng:exposures:reopen', 'yuheng:drafts:write', 'yuheng:mcp:write'], change: true, reopen: true, mapping: true},
  ])('requires the exact capability combination for $codes', ({codes, change, reopen, mapping}) => {
    current.authorization = authorizationFixture('yuheng', codes)
    expect(renderHook(() => useCapability('yuheng.button.ReleaseDetailPage.canChangeExposure')).result.current).toBe(change)
    expect(renderHook(() => useCapability('yuheng.button.ReleaseDetailPage.canReopenExposure')).result.current).toBe(reopen)
    expect(renderHook(() => useCapability('yuheng.button.McpServerWorkbenchPage.canWriteMapping')).result.current).toBe(mapping)
  })

  it('rejects a separate Resource snapshot even if it contains the same permission strings', () => {
    current.authorization = authorizationFixture('mcp-runtime', ['yuheng:drafts:write', 'yuheng:mcp:write'])
    expect(renderHook(() => useCapability('yuheng.button.McpServerWorkbenchPage.canWriteMapping')).result.current).toBe(false)
  })

})
