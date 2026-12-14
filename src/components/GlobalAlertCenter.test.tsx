import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  GlobalAlertHost,
  GlobalAlertProvider,
  useGlobalAlertSync,
} from './GlobalAlertCenter'

function AlertProducer({
  id,
  title,
  onRetry,
}: {
  id: string
  title: string | null
  onRetry?: () => void
}) {
  const fallback = useGlobalAlertSync(
    id,
    title
      ? {
          type: 'error',
          title,
          retryLabel: '重试',
          onRetry,
        }
      : null,
  )
  return <div data-testid={`producer-${id}`}>{fallback}</div>
}

describe('GlobalAlertCenter', () => {
  afterEach(() => {
    cleanup()
  })

  it('deduplicates identical logical alerts into GlobalAlertHost and wires retry callbacks', () => {
    const retry = vi.fn()
    render(
      <GlobalAlertProvider>
        <GlobalAlertHost />
        <AlertProducer id="gateway-scope-bindings" title="Tianshu Scope 加载失败" onRetry={retry} />
        <AlertProducer id="gateway-scope-bindings" title="Tianshu Scope 加载失败" onRetry={retry} />
      </GlobalAlertProvider>,
    )

    const alerts = screen.getAllByText('Tianshu Scope 加载失败')
    expect(alerts).toHaveLength(1)
    const producers = screen.getAllByTestId('producer-gateway-scope-bindings')
    expect(producers).toHaveLength(2)
    producers.forEach((node) => expect(node).toBeEmptyDOMElement())

    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('re-displays a dismissed alert when its message signature changes', () => {
    function Harness() {
      const [message, setMessage] = useState('第一次加载失败')
      return (
        <GlobalAlertProvider>
          <GlobalAlertHost />
          <AlertProducer id="scope-alert" title={message} />
          <button type="button" onClick={() => setMessage('第二次加载失败')}>
            change
          </button>
        </GlobalAlertProvider>
      )
    }

    render(<Harness />)
    expect(screen.getByText('第一次加载失败')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /close/i }))
    expect(screen.queryByText('第一次加载失败')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'change' }))
    expect(screen.getByText('第二次加载失败')).toBeInTheDocument()
  })

  it('falls back to a standalone Ant Design Alert outside GlobalAlertProvider', () => {
    render(<AlertProducer id="standalone-alert" title="独立回退告警" />)
    expect(screen.getByRole('alert')).toHaveTextContent('独立回退告警')
  })
})
