import {
  EmbeddedWorkbench,
  useEmbeddedWorkbench,
  type AppCatalogStatus,
  type BridgeResult,
  type Presentation,
  type RouteTarget,
  type WorkbenchHost,
} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {usePermission} from '@stellar-enclosure/stellar-enclosure-web-shared/react-permissions'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {Alert, Button, ConfigProvider, Result} from 'antd'
import zhCN from 'antd/locale/zh_CN'
import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode} from 'react'
import {createBrowserRouter, createMemoryRouter, Navigate, Outlet, RouterProvider} from 'react-router-dom'
import {CapabilityProvider, type Capability} from './capabilities'
import {AuthProvider, useAuth} from '../auth/AuthContext'
import {FieldCatalogProvider} from '../permissions/FieldCatalog'
import {LoginPage} from '../auth/LoginPage'
import {LOGIN_CALLBACK, POPUP_CALLBACK, STANDALONE_LOGIN} from '../auth/authTransport'
import {OAuthCallbackPage, StandaloneAuthorizationPage} from '../auth/OAuthCallbackPage'
import {RequireAuth, RequireCapability} from '../auth/RouteGuards'
import {LoadingBlock} from '../components/QueryState'
import {AdminLayout} from '../layouts/AdminLayout'
import {
  buildYuhengCatalogPages,
  canAccessYuhengRoute,
  matchYuhengRoute,
} from '../workbench/routes'

const configuredBase: string = import.meta.env.VITE_BASE_PATH ?? '/'
if (!configuredBase.startsWith('/') || configuredBase.startsWith('//')
  || /[\\?#%]/.test(configuredBase) || Array.from(configuredBase).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) || /\/{2,}/.test(configuredBase)
  || configuredBase.split('/').some((segment) => segment === '.' || segment === '..')) {
  throw new Error('Invalid VITE_BASE_PATH')
}
const basePath = configuredBase === '/' ? '/' : configuredBase.replace(/\/?$/, '/')

const CHUNK_RELOAD_STORAGE_KEY = 'yuheng.chunk_reload_at'
const CHUNK_RELOAD_COOLDOWN_MS = 15_000

function isChunkLoadFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk [\w-]+ failed/i.test(message)
}

function lazyWithChunkRecovery<T extends ComponentType<object>>(
  loader: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      return await loader()
    } catch (error) {
      if (typeof window !== 'undefined' && isChunkLoadFailure(error)) {
        try {
          const lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY) ?? '0')
          const now = Date.now()
          if (!Number.isFinite(lastReload) || now - lastReload > CHUNK_RELOAD_COOLDOWN_MS) {
            window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now))
            window.location.reload()
            return await new Promise<{ default: T }>(() => {})
          }
        } catch {
          // Ignore sessionStorage errors and surface RouteErrorAlert
        }
      }
      throw error
    }
  })
}

const RouteErrorAlert = () => (
  <Alert
    type="error"
    showIcon
    style={{ margin: 16 }}
    title="页面资源加载失败"
    description="前端静态资源可能已更新或网络连接中断，请重新加载当前页面。"
    action={(
      <Button size="small" type="primary" onClick={() => window.location.reload()}>
        重新加载
      </Button>
    )}
  />
)

const DashboardPage = lazyWithChunkRecovery(() =>
  import('../features/dashboard/DashboardPage').then((module) => ({
    default: module.DashboardPage,
  })),
)
const GatewayGroupsPage = lazyWithChunkRecovery(() =>
  import('../features/gateway-groups/GatewayGroupsPage').then((module) => ({
    default: module.GatewayGroupsPage,
  })),
)
const GatewayGroupDetailPage = lazyWithChunkRecovery(() =>
  import('../features/gateway-groups/GatewayGroupDetailPage').then((module) => ({
    default: module.GatewayGroupDetailPage,
  })),
)
const CatalogPage = lazyWithChunkRecovery(() =>
  import('../features/interface-catalog/CatalogPage').then((module) => ({
    default: module.CatalogPage,
  })),
)
const OperationPage = lazyWithChunkRecovery(() =>
  import('../features/interface-catalog/OperationPage').then((module) => ({
    default: module.OperationPage,
  })),
)
const DraftPage = lazyWithChunkRecovery(() =>
  import('../features/draft/DraftPage').then((module) => ({
    default: module.DraftPage,
  })),
)
const ReleasesPage = lazyWithChunkRecovery(() =>
  import('../features/releases/ReleasesPage').then((module) => ({
    default: module.ReleasesPage,
  })),
)
const ReleaseDetailPage = lazyWithChunkRecovery(() =>
  import('../features/releases/ReleaseDetailPage').then((module) => ({
    default: module.ReleaseDetailPage,
  })),
)
const TracesPage = lazyWithChunkRecovery(() =>
  import('../features/observability/TracesPage').then((module) => ({
    default: module.TracesPage,
  })),
)
const AuditPage = lazyWithChunkRecovery(() =>
  import('../features/audit/AuditPage').then((module) => ({
    default: module.AuditPage,
  })),
)
const ApplicationsPage = lazyWithChunkRecovery(() =>
  import('../features/applications/ApplicationsPage').then((module) => ({
    default: module.ApplicationsPage,
  })),
)
const OpenApiSyncPage = lazyWithChunkRecovery(() =>
  import('../features/openapi/OpenApiSyncPage').then((module) => ({
    default: module.OpenApiSyncPage,
  })),
)
const McpServersPage = lazyWithChunkRecovery(() =>
  import('../features/mcp/McpServersPage').then((module) => ({
    default: module.McpServersPage,
  })),
)
const McpServerWorkbenchPage = lazyWithChunkRecovery(() =>
  import('../features/mcp/McpServerWorkbenchPage').then((module) => ({
    default: module.McpServerWorkbenchPage,
  })),
)
const LlmConfigurationPage = lazyWithChunkRecovery(() =>
  import('../features/llm/LlmConfigurationPage').then((module) => ({
    default: module.LlmConfigurationPage,
  })),
)

// 员工知识工作区与模型网关：同一 AuthProvider/AdminLayout 下的独立分支，
// 只按各自 read 能力放行，不复用也不放宽旧管理根的 yuheng:read。
const guarded = (capability: Capability, node: ReactNode) => (
  <RequireCapability capability={capability}>{node}</RequireCapability>
)

const WorkspaceAuthBoundary = () => {
  return (
    <AuthProvider resource="yuheng">
      <FieldCatalogProvider><CapabilityProvider><Outlet /></CapabilityProvider></FieldCatalogProvider>
    </AuthProvider>
  )
}

const businessChildren = [
  {path: 'dashboard', element: guarded('yuheng.page.dashboard', <DashboardPage />)},
  {path: 'yuheng-groups', element: guarded('yuheng.page.yuheng.groups', <GatewayGroupsPage />)},
  {path: 'applications', element: guarded('yuheng.page.applications', <ApplicationsPage />)},
  {path: 'openapi-sync', element: guarded('yuheng.page.openapi.sync', <OpenApiSyncPage />)},
  {path: 'yuheng-groups/:groupId/overview', element: guarded('yuheng.page.yuheng.groups.groupId.overview', <GatewayGroupDetailPage />)},
  {path: 'yuheng-groups/:groupId/draft/routes', element: guarded('yuheng.page.yuheng.groups.groupId.draft.routes', <DraftPage />)},
  {path: 'yuheng-groups/:groupId/draft/policies', element: guarded('yuheng.page.yuheng.groups.groupId.draft.policies', <DraftPage />)},
  {path: 'yuheng-groups/:groupId/releases', element: guarded('yuheng.page.yuheng.groups.groupId.releases', <ReleasesPage />)},
  {path: 'yuheng-groups/:groupId/releases/:releaseId', element: guarded('yuheng.page.yuheng.groups.groupId.releases.releaseId', <ReleaseDetailPage />)},
  {path: 'interface-catalog', element: guarded('yuheng.page.interface.catalog', <CatalogPage />)},
  {path: 'applications/:applicationId/catalog', element: guarded('yuheng.page.applications.applicationId.catalog', <CatalogPage />)},
  {path: 'operations/:operationId', element: guarded('yuheng.page.operations.operationId', <OperationPage />)},
  {path: 'mcp/servers', element: guarded('yuheng.page.mcp.servers', <McpServersPage />)},
  {path: 'mcp/servers/:groupId/:serverId', element: guarded('yuheng.page.mcp.servers.serverId', <McpServerWorkbenchPage />)},
  {path: 'observability/traces', element: guarded('yuheng.page.observability.traces', <TracesPage />)},
  {path: 'audit', element: guarded('yuheng.page.audit', <AuditPage />)},
  {path: 'llm/configuration', element: guarded('yuheng.page.llm.configuration', <LlmConfigurationPage />)},
  {path: '*', element: <Result status="404" title="404" subTitle="页面不存在" />},
]

const standaloneRoutes = [
  {path: LOGIN_CALLBACK, caseSensitive: true, element: <OAuthCallbackPage />},
  {path: POPUP_CALLBACK, caseSensitive: true, element: <OAuthCallbackPage popup />},
  {path: STANDALONE_LOGIN, caseSensitive: true, element: <StandaloneAuthorizationPage />},
  {element: <WorkspaceAuthBoundary />, children: [
    {path: '/login', element: <LoginPage />},
    {
      path: '/',
      element: <AdminLayout><RequireAuth><Outlet /></RequireAuth></AdminLayout>,
      errorElement: <RouteErrorAlert />,
      children: [
        {index: true, element: <Navigate replace to="/dashboard" />},
        ...businessChildren,
      ],
    },
  ]},
]

interface WujieRuntimeWindow extends Window {
  $wujie?: {
    props?: {
      embedded?: boolean
      workbenchHost?: WorkbenchHost
    }
  }
}

type NavigationRequestFn = (mode: 'push' | 'replace', target: RouteTarget) => BridgeResult

function WorkbenchNavigationSync({
  requestNavRef,
}: {
  requestNavRef: {current: NavigationRequestFn | null}
}) {
  const {requestNavigation} = useEmbeddedWorkbench()
  useEffect(() => {
    requestNavRef.current = requestNavigation
    return () => {
      if (requestNavRef.current === requestNavigation) {
        requestNavRef.current = null
      }
    }
  }, [requestNavRef, requestNavigation])
  return null
}

function YuhengWorkbenchBridge({
  workbenchHost,
  onPresent,
  requestNavRef,
}: {
  workbenchHost: WorkbenchHost
  onPresent: (
    presentation: Presentation,
    permission: ReturnType<typeof usePermission>,
    authorized: boolean,
  ) => Promise<BridgeResult> | BridgeResult
  requestNavRef: {current: NavigationRequestFn | null}
}) {
  const {loading, authorization, error, permissionExpired, refreshAuthorization} = useAuth()
  const permission = usePermission(authorization?.snapshot ?? null, authorization?.binding ?? null)
  const authorized = authorization?.snapshot.catalogScope.applicationCode === 'yuheng'
  const [autoRetryAttempt, setAutoRetryAttempt] = useState(0)
  const maxAutoRetries = 3

  useEffect(() => {
    if (authorized || loading || permissionExpired || !error || autoRetryAttempt >= maxAutoRetries) {
      return
    }
    const delays = [300, 800, 1500]
    const delayMs = delays[autoRetryAttempt] ?? 1500
    const timer = window.setTimeout(() => {
      setAutoRetryAttempt((prev) => prev + 1)
      void refreshAuthorization().then(
        () => setAutoRetryAttempt(0),
        () => undefined,
      )
    }, delayMs)
    return () => window.clearTimeout(timer)
  }, [authorized, autoRetryAttempt, error, loading, permissionExpired, refreshAuthorization])

  const retrying = !loading && !authorized && Boolean(error) && autoRetryAttempt < maxAutoRetries

  const status: AppCatalogStatus = loading || permissionExpired || retrying
    ? 'authorizing'
    : authorized
      ? 'ready'
      : error
        ? 'failed'
        : 'denied'

  const pages = useMemo(() => {
    if (status !== 'ready') return []
    return buildYuhengCatalogPages(permission)
  }, [permission, status])

  const handlePresent = useCallback(
    (presentation: Presentation) => onPresent(presentation, permission, authorized),
    [authorized, onPresent, permission],
  )

  return (
    <EmbeddedWorkbench host={workbenchHost} status={status} pages={pages} onPresent={handlePresent}>
      <WorkbenchNavigationSync requestNavRef={requestNavRef} />
      <Outlet />
    </EmbeddedWorkbench>
  )
}

const createWorkbenchRoutes = (
  workbenchHost: WorkbenchHost,
  onPresent: (
    presentation: Presentation,
    permission: ReturnType<typeof usePermission>,
    authorized: boolean,
  ) => Promise<BridgeResult> | BridgeResult,
  requestNavRef: {current: NavigationRequestFn | null},
) => [
  {path: LOGIN_CALLBACK, caseSensitive: true, element: <OAuthCallbackPage />},
  {path: POPUP_CALLBACK, caseSensitive: true, element: <OAuthCallbackPage popup />},
  {path: STANDALONE_LOGIN, caseSensitive: true, element: <StandaloneAuthorizationPage />},
  {
    element: <WorkspaceAuthBoundary />,
    children: [
      {
        element: (
          <YuhengWorkbenchBridge
            workbenchHost={workbenchHost}
            onPresent={onPresent}
            requestNavRef={requestNavRef}
          />
        ),
        children: [
          {path: '/login', element: <LoginPage />},
          {
            path: '/',
            element: <AdminLayout><RequireAuth><Outlet /></RequireAuth></AdminLayout>,
            errorElement: <RouteErrorAlert />,
            children: [
              {index: true, element: <Navigate replace to="/dashboard" />},
              {path: 'workbench', element: <Navigate replace to="/dashboard" />},
              {path: '__workbench/idle', element: null},
              ...businessChildren,
            ],
          },
        ],
      },
    ],
  },
]

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        const status = (error as { status?: number }).status
        return failureCount < 2 && (status === 429 || status === undefined || status >= 500)
      },
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
    mutations: { retry: false },
  },
})

export const App = () => {
  const [router, setRouter] = useState<
    ReturnType<typeof createBrowserRouter> | ReturnType<typeof createMemoryRouter> | null
  >(null)
  const hostNavigationDepthRef = useRef(0)
  const hostNavigationSeqRef = useRef(0)
  const lastHostUrlRef = useRef('/__workbench/idle')
  const activePresentedTabKeyRef = useRef<string | undefined>(undefined)
  const requestNavRef = useRef<NavigationRequestFn | null>(null)

  useEffect(() => {
    let currentRouter:
      | ReturnType<typeof createBrowserRouter>
      | ReturnType<typeof createMemoryRouter>
      | undefined
    let unsubscribe: (() => void) | undefined
    let active = true

    queueMicrotask(() => {
      if (!active) return
      const workbenchHost = (window as WujieRuntimeWindow).$wujie?.props?.workbenchHost
      if (!workbenchHost) {
        currentRouter = createBrowserRouter(standaloneRoutes, {basename: basePath})
        setRouter(currentRouter)
        return
      }

      const navigateFromHost = async (nextUrl: string) => {
        if (!currentRouter) return
        const seq = ++hostNavigationSeqRef.current
        lastHostUrlRef.current = nextUrl
        hostNavigationDepthRef.current += 1
        try {
          await currentRouter.navigate(nextUrl, {replace: true})
          if (hostNavigationSeqRef.current === seq) {
            lastHostUrlRef.current = nextUrl
          }
        } finally {
          hostNavigationDepthRef.current = Math.max(0, hostNavigationDepthRef.current - 1)
        }
      }

      const memRouter = createMemoryRouter(
        createWorkbenchRoutes(
          workbenchHost,
          async (presentation, permission, authorized): Promise<BridgeResult> => {
            if (presentation.signal.aborted) {
              return {ok: false, code: 'SUPERSEDED'}
            }
            if (presentation.mode === 'suspend') {
              return {ok: true}
            }
            if (presentation.mode === 'close') {
              if (activePresentedTabKeyRef.current === presentation.tabKey) {
                activePresentedTabKeyRef.current = undefined
                const currentPath = currentRouter?.state.location.pathname ?? '/__workbench/idle'
                if (currentPath !== '/__workbench/idle') {
                  await navigateFromHost('/__workbench/idle')
                }
              }
              return {ok: true}
            }
            const rawPath = presentation.target.path
            const resolvedPath = !rawPath || rawPath === '/' || rawPath === '/workbench' ? '/dashboard' : rawPath
            const matched = matchYuhengRoute(resolvedPath)
            if (!matched) {
              return {ok: false, code: 'NOT_FOUND'}
            }
            if (!authorized || !canAccessYuhengRoute(permission, matched.route)) {
              return {ok: false, code: 'DENIED'}
            }
            activePresentedTabKeyRef.current = presentation.tabKey
            await navigateFromHost(`${resolvedPath}${presentation.target.search}`)
            return {ok: true}
          },
          requestNavRef,
        ),
        {initialEntries: ['/__workbench/idle']},
      )

      unsubscribe = memRouter.subscribe((state) => {
        if (hostNavigationDepthRef.current > 0) return
        if (state.location.pathname === '/__workbench/idle') return
        if (!matchYuhengRoute(state.location.pathname)) return
        const mode = state.historyAction === 'REPLACE' ? 'replace' : 'push'
        const target: RouteTarget = {
          path: state.location.pathname,
          search: state.location.search,
        }
        hostNavigationDepthRef.current += 1
        void memRouter.navigate(lastHostUrlRef.current, {replace: true}).finally(() => {
          hostNavigationDepthRef.current = Math.max(0, hostNavigationDepthRef.current - 1)
          requestNavRef.current?.(mode, target)
        })
      })

      currentRouter = memRouter
      setRouter(memRouter)
    })

    return () => {
      active = false
      unsubscribe?.()
      currentRouter?.dispose()
    }
  }, [])

  if (!router) return null

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#3157d5',
          borderRadius: 8,
          colorBgLayout: '#f4f6fa',
        },
      }}
    >
      <QueryClientProvider client={queryClient}>
        <Suspense fallback={<LoadingBlock />}>
          <RouterProvider router={router} />
        </Suspense>
      </QueryClientProvider>
    </ConfigProvider>
  )
}
