import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { McpCapabilityValidationButton } from './McpCapabilityValidationButton'

const mocks = vi.hoisted(() => ({ validate: vi.fn() }))
vi.mock('../../api/gatewayApi', () => ({ gatewayApi: { validateDraft: mocks.validate } }))
vi.mock('../../app/capabilities', () => ({ useCapability: () => false }))
afterEach(cleanup)

it('keeps the access validation action unavailable without the read capability', () => {
  const showResult = vi.fn()
  render(<QueryClientProvider client={new QueryClient()}>
    <McpCapabilityValidationButton gatewayGroupId="group-1" onValidated={showResult} />
  </QueryClientProvider>)
  const validate = screen.getByRole('button', {name: '校验接入草稿'})
  expect(validate).toBeDisabled()
  fireEvent.click(validate)
  expect(mocks.validate).not.toHaveBeenCalled()
  expect(showResult).not.toHaveBeenCalled()
})
