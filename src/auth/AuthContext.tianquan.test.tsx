import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {cleanup, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {AuthProvider, useAuth} from './AuthContext'
import {isTianquanSessionActive, setTianquanSessionActive, workspaceTransport} from './authTransport'
import {TIANQUAN_SESSION_ISSUER, TIANQUAN_TOKEN_KEY} from './tianquanSession'

function AuthProbe() {
  const {loading, authorization, error} = useAuth()
  if (loading) return <div>loading</div>
  if (error) return <div>error:{error}</div>
  if (!authorization) return <div>unauthenticated</div>
  return (
    <div>
      <span data-testid="issuer">{authorization.identity.issuer}</span>
      <span data-testid="tenant">{authorization.identity.tenantId}</span>
      <span data-testid="subject">{authorization.identity.subject}</span>
      <span data-testid="perms">{authorization.snapshot.permissionCodes.join(',')}</span>
    </div>
  )
}

const storage = new Map<string, string>()
const mockLocalStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value) },
  removeItem: (key: string) => { storage.delete(key) },
  clear: () => { storage.clear() },
  key: (index: number) => Array.from(storage.keys())[index] ?? null,
  get length() { return storage.size },
}

describe('Yuheng Tianquan session bridge', () => {
  beforeEach(() => {
    storage.clear()
    vi.stubGlobal('localStorage', mockLocalStorage)
    setTianquanSessionActive(false)
  })

  afterEach(() => {
    cleanup()
    storage.clear()
    setTianquanSessionActive(false)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('authenticates via Tianquan session token and routes API requests with bearer token', async () => {
    localStorage.setItem(TIANQUAN_TOKEN_KEY, 'tq_yuheng_test_token')
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === '/tianquan/api/v1/tianquan/me/permissions') {
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer tq_yuheng_test_token')
        return new Response(JSON.stringify({
          success: true,
          data: {
            tenantId: 1,
            tenantCode: 'control',
            superAdmin: true,
            userId: 100,
            username: 'admin',
            subscribedApps: ['yuheng'],
          },
        }), {status: 200, headers: {'Content-Type': 'application/json'}})
      }
      if (url.endsWith('/api/v1/yuheng/groups')) {
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer tq_yuheng_test_token')
        return new Response(JSON.stringify({success: true, data: []}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        })
      }
      return new Response('not found', {status: 404})
    })
    vi.stubGlobal('fetch', fetchMock)

    const queryClient = new QueryClient({defaultOptions: {queries: {retry: false}}})
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider resource="yuheng">
          <AuthProbe />
        </AuthProvider>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('issuer').textContent).toBe(TIANQUAN_SESSION_ISSUER)
    })
    expect(screen.getByTestId('tenant').textContent).toBe('1')
    expect(screen.getByTestId('subject').textContent).toBe('admin')
    expect(screen.getByTestId('perms').textContent).toContain('yuheng:read')
    expect(isTianquanSessionActive()).toBe(true)

    const response = await workspaceTransport.yuheng.request<{success: boolean; data: unknown[]}>('/api/v1/yuheng/groups')
    expect(response.success).toBe(true)
  })
})
