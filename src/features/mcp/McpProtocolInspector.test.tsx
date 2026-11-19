import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { McpProtocolInspector } from './McpProtocolInspector'

vi.mock('../../auth/AuthContext', () => ({ useTianshuCatalogGrant: () => ({hasScope: () => false}) }))

beforeEach(() => vi.stubGlobal('matchMedia', () => ({matches: false, addListener() {}, removeListener() {}})))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('identifies the exact immutable version and owning scope', () => {
  render(<QueryClientProvider client={new QueryClient()}><McpProtocolInspector pin={{resourceId: '101', versionId: '9007199254740993', versionNo: '2',
    digestSha256: 'e'.repeat(64), resourceKey: 'orders', ownerAppCode: 'order', bizCode: 'store', namespaceCode: 'ops', envCode: 'test'}} /></QueryClientProvider>)
  expect(screen.getByText('9007199254740993')).toBeVisible()
  expect(screen.getByText('order')).toBeVisible()
  expect(screen.getByText('store / ops / test')).toBeVisible()
})
