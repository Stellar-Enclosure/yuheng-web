import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { McpCapabilityPreview } from './McpCapabilityPreview'

const mocks = vi.hoisted(() => ({ validate: vi.fn() }))
vi.mock('../../api/gatewayApi', () => ({ gatewayApi: { validateDraft: mocks.validate } }))
vi.mock('../../app/capabilities', () => ({ useCapability: () => true }))

beforeEach(() => {
  mocks.validate.mockReset().mockResolvedValue({ valid: false, warnings: [], errors: [{
    path: 'policies.mapping-1.content', code: 'YUHENG_MCP_API_MAPPING_SOURCE_UNAVAILABLE', message: 'API definition changed',
  }] })
})
afterEach(cleanup)

it('keeps publish disabled until the current access draft passes validation', async () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <McpCapabilityPreview gatewayGroupId="group-1" />
  </MemoryRouter></QueryClientProvider>)
  const publish = screen.getByRole('button', { name: '打开发布工作台' })
  expect(publish).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: '校验接入草稿' }))
  expect(await screen.findByText('YUHENG_MCP_API_MAPPING_SOURCE_UNAVAILABLE')).toBeVisible()
  expect(publish).toBeDisabled()
  mocks.validate.mockResolvedValue({ valid: true, errors: [], warnings: [] })
  fireEvent.click(screen.getByRole('button', { name: '校验接入草稿' }))
  expect(await screen.findByText('草稿校验通过')).toBeVisible()
  await waitFor(() => expect(screen.getByRole('button', {name: '打开发布工作台'})).toBeEnabled())
  expect(mocks.validate).toHaveBeenLastCalledWith('group-1', undefined)
})
