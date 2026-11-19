import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {GatewayApiError} from '../../api/client'
import {exposureApi, type ExposureRead} from '../../api/exposureApi'
import {ExposureStatePanel} from './ExposureStatePanel'

const exposureId = '9223372036854775807'
const read = (overrides: Partial<ExposureRead['view']> = {}): ExposureRead => ({
  etag: '"exposure-9223372036854775807-v8"',
  view: {
    exposureId, gatewayGroupId: '800001', routeId: 'orders-read', releaseId: '820001',
    url: 'https://api.example.invalid/orders', method: 'GET', desiredState: 'OPEN', observedState: 'OPEN',
    desiredGeneration: '9007199254740993', observedGeneration: '9007199254740993', reconcileStatus: 'SYNCED',
    terminal: false, contentSha256: 'f'.repeat(64), kubernetesRoute: null, conditions: [],
    lastErrorCode: null, updatedAt: '2026-11-19T17:00:00.000000Z', ...overrides,
  },
})
const renderPanel = (canWrite = true, canReopen = true, canRead = true) => {
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}})
  render(<QueryClientProvider client={client}>
    <ExposureStatePanel exposureId={exposureId} canRead={canRead} canWrite={canWrite} canReopen={canReopen} />
  </QueryClientProvider>)
  return client
}
const beginClose = async () => {
  fireEvent.click(await screen.findByRole('button', {name: '关闭入口'}))
  fireEvent.change(screen.getByRole('textbox', {name: '变更原因'}), {target: {value: '发布窗口'}})
  fireEvent.click(screen.getByRole('button', {name: '提交变更'}))
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({
    matches: false, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })))
})
afterEach(() => {cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals()})

describe('URL exposure state', () => {
  it('shows a loading state and then independently reports desired and observed conditions', async () => {
    let resolve!: (value: ExposureRead) => void
    vi.spyOn(exposureApi, 'get').mockReturnValue(new Promise(done => {resolve = done}))
    renderPanel(false, false)
    expect(screen.getByText('正在读取 URL 状态')).toBeInTheDocument()
    resolve(read({observedState: 'UNKNOWN', reconcileStatus: 'PENDING', observedGeneration: '0'}))
    expect(await screen.findByText('PENDING')).toBeInTheDocument()
    expect(screen.getByText('UNKNOWN')).toBeInTheDocument()
    expect(screen.getByText('9007199254740993')).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '关闭入口'})).not.toBeInTheDocument()
  })

  it.each([[403, '没有权限查看此 URL'], [404, '未找到此 URL']] as const)('reports HTTP %i without commands', async (status, message) => {
    vi.spyOn(exposureApi, 'get').mockRejectedValue(new GatewayApiError(status, 'EXPOSURE_ERROR', message))
    renderPanel()
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '关闭入口'})).not.toBeInTheDocument()
  })

  it('does not issue a read when the current permission view forbids it', () => {
    const get = vi.spyOn(exposureApi, 'get')
    renderPanel(false, false, false)
    expect(get).not.toHaveBeenCalled()
  })

  it('keeps 202 acceptance distinct from observed convergence and drains existing streams separately', async () => {
    const before = read()
    const after = read({desiredState: 'CLOSED', observedState: 'OPEN', reconcileStatus: 'PENDING'})
    vi.spyOn(exposureApi, 'get').mockResolvedValueOnce(before).mockResolvedValue(after)
    const replace = vi.spyOn(exposureApi, 'replace').mockResolvedValue({...after, status: 202, retryAfter: 2})
    renderPanel()
    await beginClose()
    expect(await screen.findByText('变更已受理，等待数据面收敛')).toBeInTheDocument()
    expect(screen.getByText('PENDING')).toBeInTheDocument()
    expect(screen.getByText('存量长连接需独立排空')).toBeInTheDocument()
    expect(replace).toHaveBeenCalledOnce()
  })

  it('reloads after stale If-Match without automatically resending the command', async () => {
    const get = vi.spyOn(exposureApi, 'get').mockResolvedValue(read())
    const replace = vi.spyOn(exposureApi, 'replace').mockRejectedValue(new GatewayApiError(412, 'STALE', 'stale'))
    renderPanel()
    await beginClose()
    expect(await screen.findByText('状态已变化，已重新读取，请确认后再提交')).toBeInTheDocument()
    expect(get.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(replace).toHaveBeenCalledOnce()
  })

  it('retains the ETag the operator saw when confirmation started', async () => {
    const original = read()
    vi.spyOn(exposureApi, 'get').mockResolvedValue(original)
    const replace = vi.spyOn(exposureApi, 'replace').mockRejectedValue(new GatewayApiError(412, 'STALE', 'stale'))
    const cache = renderPanel()
    fireEvent.click(await screen.findByRole('button', {name: '关闭入口'}))
    act(() => cache.setQueryData(['yuheng-exposure-control', exposureId],
      {...original, etag: '"exposure-9223372036854775807-v9"'}))
    fireEvent.change(screen.getByRole('textbox', {name: '变更原因'}), {target: {value: '发布窗口'}})
    fireEvent.click(screen.getByRole('button', {name: '提交变更'}))
    await waitFor(() => expect(replace).toHaveBeenCalledWith(exposureId, expect.objectContaining({etag: original.etag})))
    expect(await screen.findByText('状态已变化，已重新读取，请确认后再提交')).toBeInTheDocument()
  })

  it('only retries unknown outcomes on explicit click and preserves the full command identity', async () => {
    vi.spyOn(exposureApi, 'get').mockResolvedValue(read())
    const replace = vi.spyOn(exposureApi, 'replace')
      .mockRejectedValueOnce(new GatewayApiError(0, 'NETWORK_ERROR', 'network'))
      .mockResolvedValue({...read(), status: 202, retryAfter: 2})
    renderPanel()
    await beginClose()
    const retry = await screen.findByRole('button', {name: '重试同一命令'})
    expect(replace).toHaveBeenCalledOnce()
    fireEvent.click(retry)
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(2))
    expect(replace.mock.calls[1]).toEqual(replace.mock.calls[0])
  })

  it.each([[true, true], [false, false]])('blocks reopening after terminal withdrawal or without permit', async (terminal, canReopen) => {
    const state = terminal ? 'WITHDRAWN' : 'CLOSED'
    vi.spyOn(exposureApi, 'get').mockResolvedValue(read({terminal, desiredState: state, observedState: state}))
    renderPanel(true, canReopen)
    expect(await screen.findByText('SYNCED')).toBeInTheDocument()
    expect(screen.queryByRole('button', {name: '重新开放'})).not.toBeInTheDocument()
  })
})
