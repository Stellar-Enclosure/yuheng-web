import { Alert, Button } from 'antd'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
  type ReactNode,
} from 'react'

export type GlobalAlertLevel = 'error' | 'warning' | 'info' | 'success'

export interface GlobalAlertSpec {
  readonly type: GlobalAlertLevel
  readonly title: string
  readonly description?: ReactNode
  readonly retryLabel?: string
  readonly onRetry?: () => void
  readonly closable?: boolean
}

interface RegisteredGlobalAlert {
  readonly id: string
  readonly sourceId: string
  readonly type: GlobalAlertLevel
  readonly title: string
  readonly getDescription: () => ReactNode | undefined
  readonly retryLabel?: string
  readonly triggerRetry?: () => void
  readonly closable: boolean
}

interface GlobalAlertContextValue {
  readonly alerts: readonly RegisteredGlobalAlert[]
  readonly upsertAlert: (alert: RegisteredGlobalAlert) => void
  readonly removeAlert: (sourceId: string) => void
  readonly dismissAlert: (id: string, signature: string) => void
  readonly dismissedSignatures: ReadonlyMap<string, string>
}

const GlobalAlertContext = createContext<GlobalAlertContextValue | null>(null)

const alertSignature = (id: string, type: GlobalAlertLevel, title: string): string =>
  `${id}::${type}::${title}`

export const GlobalAlertProvider = ({ children }: PropsWithChildren) => {
  const [bySource, setBySource] = useState<ReadonlyMap<string, RegisteredGlobalAlert>>(() => new Map())
  const [dismissed, setDismissed] = useState<ReadonlyMap<string, string>>(() => new Map())

  const upsertAlert = useCallback((entry: RegisteredGlobalAlert) => {
    setBySource((prev) => {
      const existing = prev.get(entry.sourceId)
      if (
        existing
        && existing.id === entry.id
        && existing.type === entry.type
        && existing.title === entry.title
        && existing.retryLabel === entry.retryLabel
        && existing.closable === entry.closable
      ) {
        return prev
      }
      const next = new Map(prev)
      next.set(entry.sourceId, entry)
      return next
    })
  }, [])

  const removeAlert = useCallback((sourceId: string) => {
    setBySource((prev) => {
      if (!prev.has(sourceId)) return prev
      const next = new Map(prev)
      next.delete(sourceId)
      return next
    })
  }, [])

  const dismissAlert = useCallback((id: string, signature: string) => {
    setDismissed((prev) => {
      const next = new Map(prev)
      next.set(id, signature)
      return next
    })
  }, [])

  const deduplicatedAlerts = useMemo(() => {
    const byLogicalId = new Map<string, RegisteredGlobalAlert>()
    for (const item of bySource.values()) {
      if (!byLogicalId.has(item.id)) {
        byLogicalId.set(item.id, item)
      }
    }
    return [...byLogicalId.values()]
  }, [bySource])

  const value = useMemo<GlobalAlertContextValue>(
    () => ({
      alerts: deduplicatedAlerts,
      upsertAlert,
      removeAlert,
      dismissAlert,
      dismissedSignatures: dismissed,
    }),
    [deduplicatedAlerts, upsertAlert, removeAlert, dismissAlert, dismissed],
  )

  return (
    <GlobalAlertContext.Provider value={value}>
      {children}
    </GlobalAlertContext.Provider>
  )
}

export const GlobalAlertHost = () => {
  const ctx = useContext(GlobalAlertContext)
  if (!ctx || ctx.alerts.length === 0) return null

  const visible = ctx.alerts.filter((item) => {
    const sig = alertSignature(item.id, item.type, item.title)
    return ctx.dismissedSignatures.get(item.id) !== sig
  })

  if (visible.length === 0) return null

  return (
    <>
      {visible.map((item) => {
        const sig = alertSignature(item.id, item.type, item.title)
        const description = item.getDescription()
        return (
          <Alert
            key={item.id}
            type={item.type}
            showIcon
            closable={item.closable}
            onClose={() => ctx.dismissAlert(item.id, sig)}
            style={{ marginBottom: 8, flex: '0 0 auto' }}
            title={item.title}
            description={description}
            action={
              item.triggerRetry ? (
                <Button size="small" onClick={() => item.triggerRetry?.()}>
                  {item.retryLabel ?? '重试'}
                </Button>
              ) : undefined
            }
          />
        )
      })}
    </>
  )
}

/**
 * Synchronizes a cross-cutting/page alert with the workspace-level GlobalAlertHost.
 * When rendered outside GlobalAlertProvider (e.g. isolated unit tests), returns a standalone
 * React <Alert> element so tests still observe the exact same Alert contract.
 */
export const useGlobalAlertSync = (
  id: string,
  spec: GlobalAlertSpec | null,
): ReactNode | null => {
  const ctx = useContext(GlobalAlertContext)
  const sourceId = useId()
  const latestSpecRef = useRef<GlobalAlertSpec | null>(spec)
  useEffect(() => {
    latestSpecRef.current = spec
  })

  const hasSpec = spec !== null
  const type = spec?.type ?? 'error'
  const title = spec?.title ?? ''
  const retryLabel = spec?.retryLabel
  const hasRetry = Boolean(spec?.onRetry)
  const closable = spec?.closable ?? true
  const upsertAlert = ctx?.upsertAlert
  const removeAlert = ctx?.removeAlert

  useEffect(() => {
    if (!upsertAlert || !removeAlert) return
    if (!hasSpec) {
      removeAlert(sourceId)
      return
    }
    upsertAlert({
      id,
      sourceId,
      type,
      title,
      getDescription: () => latestSpecRef.current?.description,
      retryLabel,
      triggerRetry: hasRetry ? () => latestSpecRef.current?.onRetry?.() : undefined,
      closable,
    })
    return () => {
      removeAlert(sourceId)
    }
  }, [upsertAlert, removeAlert, sourceId, id, hasSpec, type, title, retryLabel, hasRetry, closable])

  if (ctx) {
    return null
  }

  if (!spec) {
    return null
  }

  return (
    <Alert
      type={spec.type}
      showIcon
      closable={spec.closable ?? true}
      style={{ marginBottom: 8, flex: '0 0 auto' }}
      title={spec.title}
      description={spec.description}
      action={
        spec.onRetry ? (
          <Button size="small" onClick={spec.onRetry}>
            {spec.retryLabel ?? '重试'}
          </Button>
        ) : undefined
      }
    />
  )
}
