import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { McpRuntimeStatus } from './McpRuntimeStatus'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('renders unknown without treating an Engine heartbeat as an observation', () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  render(<McpRuntimeStatus />)
  expect(screen.getByText('适配器加载状态未知')).toBeVisible()
  expect(fetcher).not.toHaveBeenCalled()
})
