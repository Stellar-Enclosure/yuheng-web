import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GatewayGroupDetailPage } from './GatewayGroupDetailPage'

const mocks = vi.hoisted(() => ({ group: vi.fn(), releases: vi.fn(), engineNodes: vi.fn(), consistency: vi.fn() }))
vi.mock('../../api/gatewayApi', () => ({ gatewayApi: mocks }))
const old = {id: 'historic', status: 'SUCCESS', structuredDiff: {}, exposureOutcomes: [], clusterTargets: [], attempts: []}
const native = {id: '2', status: 'SUCCESS', structuredDiff: {exposureCount: 1}, exposureOutcomes: [{
  exposureId: '101', desiredGeneration: '9', observedGeneration: '8', effectiveState: 'CLOSED', result: 'CLOSED_OVERRIDE',
}], clusterTargets: [{clusterId: 'cluster-test', kind: 'HTTPRoute', namespace: 'yuheng-routes', name: 'orders', converged: false}]}
const renderPage = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
  <MemoryRouter initialEntries={['/yuheng-groups/1']}><Routes>
    <Route path="/yuheng-groups/:groupId" element={<GatewayGroupDetailPage />} />
  </Routes></MemoryRouter>
</QueryClientProvider>)

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({matches: false, addListener() {}, removeListener() {}}))
  mocks.group.mockReset().mockResolvedValue({id: '1', displayName: '订单接入', gatewayGroupCode: 'orders', env: 'test', namespace: 'ops', enabled: true, revision: 3})
  mocks.releases.mockReset().mockResolvedValue([old])
  mocks.engineNodes.mockReset().mockResolvedValue([])
  mocks.consistency.mockReset().mockResolvedValue({consistent: true, readyNodes: 0, totalNodes: 0})
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Yuheng group publication overview', () => {
  it('shows unknown when only a historical release exists and skips old leases entirely', async () => {
    renderPage()
    expect(await screen.findByText('当前集群观测未知')).toBeVisible()
    expect(screen.getByText('启用草稿')).toBeVisible()
    expect(mocks.engineNodes).not.toHaveBeenCalled()
    expect(mocks.consistency).not.toHaveBeenCalled()
  })

  it('shows the release reference and outstanding observation regardless of historical success', async () => {
    mocks.releases.mockResolvedValue([native, old])
    renderPage()
    expect(await screen.findByRole('link', {name: 'Release 2'})).toHaveAttribute('href', '/yuheng-groups/1/releases/2')
    expect(screen.getByText('尚待当前集群证据')).toBeVisible()
  })

  it('reports matched current evidence for a release only when all target generations converge', async () => {
    mocks.releases.mockResolvedValue([{...native, exposureOutcomes: [{...native.exposureOutcomes[0], observedGeneration: '9'}],
      clusterTargets: [{...native.clusterTargets[0], converged: true}]}])
    renderPage()
    expect(await screen.findByText('发布目标已取得对应集群证据')).toBeVisible()
  })
})
