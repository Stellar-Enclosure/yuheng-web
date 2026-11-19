vi.mock('../../permissions/FieldCatalog', () => ({useWritableFields: () => true}))
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GatewayRelease } from '../../api/types'
import {exposureApi} from '../../api/exposureApi'
import { ReleaseDetailPage } from './ReleaseDetailPage'

const mocks = vi.hoisted(() => ({
  release: vi.fn(),
  releaseDiff: vi.fn(),
  draft: vi.fn(),
  retryRelease: vi.fn(),
  rollback: vi.fn(),
}))

vi.mock('../../api/gatewayApi', () => ({
  gatewayApi: {
    release: mocks.release,
    releaseDiff: mocks.releaseDiff,
    draft: mocks.draft,
    retryRelease: mocks.retryRelease,
    rollback: mocks.rollback,
  },
}))

vi.mock('../../app/capabilities', () => ({
  useCapability: () => true,
}))

const baseRelease = {
  id: 'release-1',
  gatewayGroupId: 'group-1',
  draftRevision: 3,
  status: 'SUCCESS',
  partialApplied: false,
  validationReport: { valid: true, errors: [], warnings: [] },
  structuredDiff: { routes: { changed: 1 }, exposureCount: 0 },
  changeReason: 'publish orders route',
  createdAt: '2026-08-27T03:00:00Z',
  updatedAt: '2026-08-27T03:01:00Z',
  attempts: [{
    attemptNo: 1,
    status: 'SUCCESS',
    startedAt: '2026-08-27T03:00:01Z',
    completedAt: '2026-08-27T03:00:02Z',
    targets: [{
      engineRole: 'API_RPC',
      instanceId: 'engine-1',
      leaseId: 'lease-1',
      status: 'APPLIED',
      appliedVersion: 3,
      appliedArtifactSha256: 'a'.repeat(64),
      observedAt: '2026-08-27T03:00:02Z',
    }],
  }],
} satisfies GatewayRelease

const renderPage = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/yuheng-groups/group-1/releases/release-1']}>
        <Routes>
          <Route path="/yuheng-groups/:groupId/releases/:releaseId" element={<ReleaseDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  mocks.release.mockReset().mockResolvedValue(baseRelease)
  mocks.releaseDiff.mockReset().mockResolvedValue({routes: {changed: 1}})
  mocks.draft.mockReset().mockResolvedValue({ revision: 4 })
  mocks.retryRelease.mockReset().mockResolvedValue(baseRelease)
  mocks.rollback.mockReset().mockResolvedValue({ ...baseRelease, id: 'release-rollback-1' })
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })))
  vi.stubGlobal('ResizeObserver', class {
    observe() {}

    unobserve() {}

    disconnect() {}
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ReleaseDetailPage evidence state', () => {
  it('keeps both historical role acknowledgements as audit evidence', async () => {
    mocks.release.mockResolvedValue({
      ...baseRelease,
      structuredDiff: {},
      attempts: [{
        ...baseRelease.attempts[0],
        targets: [
          { ...baseRelease.attempts[0].targets[0], engineRole: 'API_RPC', appliedVersion: 7 },
          { ...baseRelease.attempts[0].targets[0], engineRole: 'MCP', instanceId: 'mcp-1', leaseId: 'mcp-lease', appliedVersion: 41 },
        ],
      }],
    })
    renderPage()
    expect(await screen.findByText('API_RPC')).toBeInTheDocument()
    expect(await screen.findByText('MCP')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText('41')).toBeInTheDocument()
    expect(screen.getByText('历史记录仅供审计，当前集群状态未知')).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '创建回滚 Release'})).toBeDisabled()
  })

  it('opens the current URL control by stable exposure ID and preserves current closure', async () => {
    const exposureId = '9007199254740993'
    mocks.release.mockResolvedValue({
      ...baseRelease, structuredDiff: {exposureCount: 1},
      exposureOutcomes: [{exposureId, desiredGeneration: '12', observedGeneration: '11',
        effectiveState: 'CLOSED', result: 'CLOSED_OVERRIDE', errorCode: null}],
      clusterTargets: [{clusterId: 'k8s-west', kind: 'HTTPRoute', namespace: 'yuheng-routes', name: 'orders',
        uid: 'uid-1', metadataGeneration: '9007199254740996', resourceVersion: 'rev-7', converged: false}],
    })
    const get = vi.spyOn(exposureApi, 'get').mockResolvedValue({
      etag: '"exposure-9007199254740993-v7"',
      view: {exposureId, gatewayGroupId: '1', releaseId: '2', routeId: 'orders',
        url: 'https://public.example.invalid/orders', method: 'POST', desiredState: 'CLOSED', observedState: 'OPEN',
        desiredGeneration: '12', observedGeneration: '11', reconcileStatus: 'PENDING', contentSha256: 'f'.repeat(64),
        terminal: false, updatedAt: '2026-11-19T18:00:00.123456Z', kubernetesRoute: null, conditions: [], lastErrorCode: null},
    })
    renderPage()
    expect(await screen.findByText('k8s-west')).toBeInTheDocument()
    expect(screen.getByText('9007199254740996')).toBeInTheDocument()
    expect(screen.getByText('尚待证据')).toBeInTheDocument()
    expect(screen.getByRole('button', {name: '创建回滚 Release'})).toBeDisabled()
    fireEvent.click(screen.getByRole('button', {name: /expand row/i}))
    expect(await screen.findByText('https://public.example.invalid/orders')).toBeInTheDocument()
    expect(screen.getByText('2026-11-19T18:00:00.123456Z')).toBeInTheDocument()
    expect(get).toHaveBeenCalledWith(exposureId, expect.any(AbortSignal))
  })

  it.each(['CREATED', 'VALIDATING', 'READY', 'PUBLISHING', 'SUCCESS', 'SUPERSEDED'])(
    'does not offer retry for non-retryable backend status %s', async (status) => {
      mocks.release.mockResolvedValue({ ...baseRelease, status })
      renderPage()
      await screen.findByText('Release release-1')
      expect(screen.getByRole('button', { name: '重试当前发布' })).toBeDisabled()
      expect(mocks.retryRelease).not.toHaveBeenCalled()
      const rollback = screen.getByRole('button', { name: '创建回滚 Release' })
      if (status === 'SUCCESS') expect(rollback).toBeEnabled()
      else expect(rollback).toBeDisabled()
    },
  )

  it.each(['FAILED', 'TIMEOUT', 'UNKNOWN'])('allows retry but not rollback for %s', async (status) => {
    mocks.release.mockResolvedValue({ ...baseRelease, status })
    renderPage()
    await screen.findByText('Release release-1')
    expect(screen.getByRole('button', { name: '重试当前发布' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '创建回滚 Release' })).toBeDisabled()
  })

  it('opens structured release diff through the existing API', async () => {
    renderPage()

    await screen.findByText('Release release-1')
    fireEvent.click(screen.getByRole('button', {name: '查看 Release Diff'}))

    await waitFor(() => expect(mocks.releaseDiff).toHaveBeenCalledWith('release-1', expect.anything()))
    expect(await screen.findByText('Release Diff')).toBeInTheDocument()
  })

  it('does not render a partially applied release as successful', async () => {
    mocks.release.mockResolvedValue({ ...baseRelease, status: 'FAILED', partialApplied: true })

    renderPage()

    expect(await screen.findByText('该 Release 存在部分生效，不能视为成功。')).toBeInTheDocument()
    expect(screen.getByText('FAILED（部分生效）')).toBeInTheDocument()
    expect(screen.queryByText('发布成功')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '重试当前发布' }))
    await waitFor(() => expect(mocks.retryRelease).toHaveBeenCalledWith('release-1', expect.anything()))
  })

  it('requires a reason and a fresh draft before creating a rollback release', async () => {
    renderPage()

    await screen.findByText('Release release-1')
    fireEvent.click(screen.getByRole('button', { name: '创建回滚 Release' }))

    expect(await screen.findByPlaceholderText('必填变更原因')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'OK' })).toBeDisabled()

    fireEvent.change(screen.getByPlaceholderText('必填变更原因'), { target: { value: 'rollback unsafe target' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'OK' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))

    await waitFor(() => expect(mocks.rollback).toHaveBeenCalledWith(
      'group-1',
      'release-1',
      4,
      'rollback unsafe target',
      expect.anything(),
    ))
  })

  it.each([
    ['FAILED', 'Release 发布失败，不能视为成功。'],
    ['TIMEOUT', 'Release 已超时，不能视为成功。'],
    ['UNKNOWN', 'Release 状态未知，不能视为成功。'],
  ])('keeps %s as an explicit non-success status', async (status, recoveryMessage) => {
    mocks.release.mockResolvedValue({ ...baseRelease, status })

    renderPage()

    expect(await screen.findByText(status)).toBeInTheDocument()
    expect(await screen.findByText(recoveryMessage)).toBeInTheDocument()
    expect(screen.queryByText('发布成功')).not.toBeInTheDocument()
  })
})
