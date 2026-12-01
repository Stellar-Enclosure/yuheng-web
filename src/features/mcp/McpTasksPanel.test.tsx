import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {mcpTaskCancelScope} from '../../api/mcpRuntimeApi'
import {McpTasksPanel} from './McpTasksPanel'

const fixtures = vi.hoisted(() => ({
  actor: {tenantId: '7', issuer: 'https://issuer.example.invalid/tenants/7', subject: 'fixture'},
  hasScope: vi.fn(), authorize: vi.fn(), tasks: vi.fn(), cancel: vi.fn(),
}))
vi.mock('../../auth/AuthContext', () => ({useMcpRuntimeGrant: () => ({
  actor: fixtures.actor, epoch: 1, hasScope: fixtures.hasScope, authorize: fixtures.authorize, pending: false,
})}))
vi.mock('../../api/mcpRuntimeApi', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/mcpRuntimeApi')>(),
  mcpRuntimeApi: {tasks: fixtures.tasks, cancelTask: fixtures.cancel},
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({
    matches: false, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  })))
})
afterEach(() => {cleanup(); vi.unstubAllGlobals()})

const renderTasks = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
  <McpTasksPanel serverCode="qa-server" />
</QueryClientProvider>)

describe('MCP runtime task authority', () => {
  it('requires explicit Resource authorization before any task call', () => {
    fixtures.hasScope.mockReturnValue(false)
    renderTasks()
    fireEvent.click(screen.getByRole('button', {name: '授权任务管理'}))
    expect(fixtures.authorize).toHaveBeenCalledOnce()
    expect(fixtures.tasks).not.toHaveBeenCalled()
  })

  it('reads the current actor and renders no cancellation action without independent cancel scope', async () => {
    fixtures.hasScope.mockImplementation(scope => scope !== mcpTaskCancelScope)
    fixtures.tasks.mockResolvedValue([{id: 'task-a', serverCode: 'qa-server', toolName: 'example-tool', state: 'WORKING', revision: 4},
      {id: 'task-b', serverCode: 'other-server', toolName: 'other-tool', state: 'WORKING', revision: 8}])
    renderTasks()
    expect(screen.getByText('Egon 运行任务扩展')).toBeVisible()
    expect(screen.queryByRole('textbox', {name: /tenant/i})).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', {name: /查\s*询/}))
    await waitFor(() => expect(fixtures.tasks).toHaveBeenCalledWith(fixtures.actor, undefined, expect.any(AbortSignal)))
    expect(await screen.findByText('example-tool')).toBeInTheDocument()
    expect(screen.queryByText('other-tool')).not.toBeInTheDocument()
    expect(screen.getByRole('button', {name: '取消任务'})).toBeDisabled()
    expect(fixtures.tasks).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', {name: /查\s*询/}))
    await waitFor(() => expect(fixtures.tasks).toHaveBeenCalledTimes(2))
  })
})
