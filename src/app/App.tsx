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
import {ConfigProvider, Result} from 'antd'
import zhCN from 'antd/locale/zh_CN'
import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from 'react'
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

const DashboardPage = lazy(() =>
  import('../features/dashboard/DashboardPage').then((module) => ({
    default: module.DashboardPage,
  })),
)
const GatewayGroupsPage = lazy(() =>
  import('../features/gateway-groups/GatewayGroupsPage').then((module) => ({
    default: module.GatewayGroupsPage,
  })),
)
const GatewayGroupDetailPage = lazy(() =>
  import('../features/gateway-groups/GatewayGroupDetailPage').then((module) => ({
    default: module.GatewayGroupDetailPage,
  })),
)
const CatalogPage = lazy(() =>
  import('../features/interface-catalog/CatalogPage').then((module) => ({
    default: module.CatalogPage,
  })),
)
const OperationPage = lazy(() =>
  import('../features/interface-catalog/OperationPage').then((module) => ({
    default: module.OperationPage,
  })),
)
const DraftPage = lazy(() =>
  import('../features/draft/DraftPage').then((module) => ({
    default: module.DraftPage,
  })),
)
const ReleasesPage = lazy(() =>
  import('../features/releases/ReleasesPage').then((module) => ({
    default: module.ReleasesPage,
  })),
)
const ReleaseDetailPage = lazy(() =>
  import('../features/releases/ReleaseDetailPage').then((module) => ({
    default: module.ReleaseDetailPage,
  })),
)
const TracesPage = lazy(() =>
  import('../features/observability/TracesPage').then((module) => ({
    default: module.TracesPage,
  })),
)
const AuditPage = lazy(() =>
  import('../features/audit/AuditPage').then((module) => ({
    default: module.AuditPage,
  })),
)
const ApplicationsPage = lazy(() =>
  import('../features/applications/ApplicationsPage').then((module) => ({
    default: module.ApplicationsPage,
  })),
)
const OpenApiSyncPage = lazy(() =>
  import('../features/openapi/OpenApiSyncPage').then((module) => ({
    default: module.OpenApiSyncPage,
  })),
)
const McpServersPage = lazy(() =>
  import('../features/mcp/McpServersPage').then((module) => ({
    default: module.McpServersPage,
  })),
)
const McpServerWorkbenchPage = lazy(() =>
  import('../features/mcp/McpServerWorkbenchPage').then((module) => ({
    default: module.McpServerWorkbenchPage,
  })),
)
const LlmConfigurationPage = lazy(() =>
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
      errorElement: <Result status="error" title="页面加载失败" subTitle="请返回上一页或刷新。" />,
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
  const {loading, authorization, error, permissionExpired} = useAuth()
  const permission = usePermission(authorization?.snapshot ?? null, authorization?.binding ?? null)
  const authorized = authorization?.snapshot.catalogScope.applicationCode === 'yuheng'

  const status: AppCatalogStatus = loading || permissionExpired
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
            errorElement: <Result status="error" title="页面加载失败" subTitle="请返回上一页或刷新。" />,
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
  const isHostNavigationRef = useRef(false)
  const lastHostUrlRef = useRef('/__workbench/idle')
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
        lastHostUrlRef.current = nextUrl
        isHostNavigationRef.current = true
        try {
          await currentRouter.navigate(nextUrl, {replace: true})
        } finally {
          isHostNavigationRef.current = false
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
              const currentPath = currentRouter?.state.location.pathname ?? '/__workbench/idle'
              if (currentPath !== '/__workbench/idle') {
                const matchedCurrent = matchYuhengRoute(currentPath)
                if (matchedCurrent && presentation.tabKey.includes(matchedCurrent.route.pageId)) {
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
            await navigateFromHost(`${resolvedPath}${presentation.target.search}`)
            return {ok: true}
          },
          requestNavRef,
        ),
        {initialEntries: ['/__workbench/idle']},
      )

      unsubscribe = memRouter.subscribe((state) => {
        if (isHostNavigationRef.current) return
        if (state.location.pathname === '/__workbench/idle') return
        if (!matchYuhengRoute(state.location.pathname)) return
        const mode = state.historyAction === 'REPLACE' ? 'replace' : 'push'
        const target: RouteTarget = {
          path: state.location.pathname,
          search: state.location.search,
        }
        isHostNavigationRef.current = true
        void memRouter.navigate(lastHostUrlRef.current, {replace: true}).finally(() => {
          isHostNavigationRef.current = false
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
