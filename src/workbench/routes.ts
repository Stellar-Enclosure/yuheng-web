import {
  validateRelativeRoutePath,
  type AppPageDescriptor,
} from '@stellar-enclosure/stellar-enclosure-web-shared'
import { resources } from '../permissions/resources'

export interface YuhengPermissionChecker {
  readonly allows: (requirement: unknown) => boolean
}

export type YuhengMenuGroupKey =
  | 'yuheng.menu.group1'
  | 'yuheng.menu.group2'
  | 'yuheng.menu.group3'
  | 'yuheng.menu.group4'

export interface YuhengRouteDefinition {
  readonly pageId: string
  readonly pattern: string
  readonly pageResourceKey: string
  readonly menuResourceKey?: string
  readonly label: string
  readonly groupKey?: YuhengMenuGroupKey
  readonly groupLabel?: string
  readonly identityParams?: readonly string[]
  readonly queryKeys?: readonly string[]
}

const GROUP_LABELS: Readonly<Record<YuhengMenuGroupKey, string>> = {
  'yuheng.menu.group1': '网关治理',
  'yuheng.menu.group2': 'MCP',
  'yuheng.menu.group3': '模型网关',
  'yuheng.menu.group4': '观测与审计',
}

export const yuhengWorkbenchRoutes: readonly YuhengRouteDefinition[] = [
  {
    pageId: 'yuheng.page.dashboard',
    pattern: '/dashboard',
    pageResourceKey: 'yuheng.page.dashboard',
    menuResourceKey: 'yuheng.menu.dashboard',
    label: '总览',
    queryKeys: ['namespace', 'env'],
  },
  // 网关治理 (group1)
  {
    pageId: 'yuheng.page.yuheng.groups',
    pattern: '/yuheng-groups',
    pageResourceKey: 'yuheng.page.yuheng.groups',
    menuResourceKey: 'yuheng.menu.yuheng.groups',
    label: 'Yuheng Group',
    groupKey: 'yuheng.menu.group1',
    groupLabel: GROUP_LABELS['yuheng.menu.group1'],
    queryKeys: ['env', 'namespace'],
  },
  {
    pageId: 'yuheng.page.applications',
    pattern: '/applications',
    pageResourceKey: 'yuheng.page.applications',
    menuResourceKey: 'yuheng.menu.applications',
    label: 'Application / Credential',
    groupKey: 'yuheng.menu.group1',
    groupLabel: GROUP_LABELS['yuheng.menu.group1'],
    queryKeys: ['bizCode', 'namespace', 'env', 'appCode'],
  },
  {
    pageId: 'yuheng.page.openapi.sync',
    pattern: '/openapi-sync',
    pageResourceKey: 'yuheng.page.openapi.sync',
    menuResourceKey: 'yuheng.menu.openapi.sync',
    label: 'OpenAPI 同步',
    groupKey: 'yuheng.menu.group1',
    groupLabel: GROUP_LABELS['yuheng.menu.group1'],
    queryKeys: ['bizCode', 'namespace', 'env', 'appCode'],
  },
  {
    pageId: 'yuheng.page.yuheng.groups.groupId.overview',
    pattern: '/yuheng-groups/:groupId/overview',
    pageResourceKey: 'yuheng.page.yuheng.groups.groupId.overview',
    label: '网关组概览',
    identityParams: ['groupId'],
  },
  {
    pageId: 'yuheng.page.yuheng.groups.groupId.draft.routes',
    pattern: '/yuheng-groups/:groupId/draft/routes',
    pageResourceKey: 'yuheng.page.yuheng.groups.groupId.draft.routes',
    label: '路由草稿',
    identityParams: ['groupId'],
  },
  {
    pageId: 'yuheng.page.yuheng.groups.groupId.draft.policies',
    pattern: '/yuheng-groups/:groupId/draft/policies',
    pageResourceKey: 'yuheng.page.yuheng.groups.groupId.draft.policies',
    label: '策略草稿',
    identityParams: ['groupId'],
  },
  {
    pageId: 'yuheng.page.yuheng.groups.groupId.releases',
    pattern: '/yuheng-groups/:groupId/releases',
    pageResourceKey: 'yuheng.page.yuheng.groups.groupId.releases',
    label: '发布记录',
    identityParams: ['groupId'],
  },
  {
    pageId: 'yuheng.page.yuheng.groups.groupId.releases.releaseId',
    pattern: '/yuheng-groups/:groupId/releases/:releaseId',
    pageResourceKey: 'yuheng.page.yuheng.groups.groupId.releases.releaseId',
    label: '发布详情',
    identityParams: ['groupId', 'releaseId'],
  },
  {
    pageId: 'yuheng.page.interface.catalog',
    pattern: '/interface-catalog',
    pageResourceKey: 'yuheng.page.interface.catalog',
    menuResourceKey: 'yuheng.menu.interface.catalog',
    label: '接口目录',
    groupKey: 'yuheng.menu.group1',
    groupLabel: GROUP_LABELS['yuheng.menu.group1'],
    queryKeys: [
      'bizCode',
      'namespace',
      'env',
      'appCode',
      'applicationIds',
      'keyword',
      'sourceType',
      'protocol',
      'page',
      'size',
    ],
  },
  {
    pageId: 'yuheng.page.applications.applicationId.catalog',
    pattern: '/applications/:applicationId/catalog',
    pageResourceKey: 'yuheng.page.applications.applicationId.catalog',
    label: '应用接口目录',
    identityParams: ['applicationId'],
    queryKeys: [
      'bizCode',
      'namespace',
      'env',
      'appCode',
      'applicationIds',
      'keyword',
      'sourceType',
      'protocol',
      'page',
      'size',
    ],
  },
  {
    pageId: 'yuheng.page.operations.operationId',
    pattern: '/operations/:operationId',
    pageResourceKey: 'yuheng.page.operations.operationId',
    label: '接口操作详情',
    identityParams: ['operationId'],
  },
  // MCP (group2)
  {
    pageId: 'yuheng.page.mcp.servers',
    pattern: '/mcp/servers',
    pageResourceKey: 'yuheng.page.mcp.servers',
    menuResourceKey: 'yuheng.menu.mcp.servers',
    label: 'MCP Control Plane',
    groupKey: 'yuheng.menu.group2',
    groupLabel: GROUP_LABELS['yuheng.menu.group2'],
    queryKeys: ['group', 'env', 'namespace'],
  },
  {
    pageId: 'yuheng.page.mcp.servers.serverId',
    pattern: '/mcp/servers/:groupId/:serverId',
    pageResourceKey: 'yuheng.page.mcp.servers.serverId',
    label: 'MCP 服务工作台',
    identityParams: ['groupId', 'serverId'],
  },
  // 观测与审计 (group4) & 模型网关 (group3)
  {
    pageId: 'yuheng.page.observability.traces',
    pattern: '/observability/traces',
    pageResourceKey: 'yuheng.page.observability.traces',
    menuResourceKey: 'yuheng.menu.observability.traces',
    label: '调用观测',
    groupKey: 'yuheng.menu.group4',
    groupLabel: GROUP_LABELS['yuheng.menu.group4'],
    queryKeys: ['env', 'namespace', 'traceId', 'protocol', 'statusCategory', 'page'],
  },
  {
    pageId: 'yuheng.page.audit',
    pattern: '/audit',
    pageResourceKey: 'yuheng.page.audit',
    menuResourceKey: 'yuheng.menu.audit',
    label: '审计日志',
    groupKey: 'yuheng.menu.group4',
    groupLabel: GROUP_LABELS['yuheng.menu.group4'],
    queryKeys: ['env', 'namespace', 'actorId', 'resourceId', 'traceId', 'successful', 'page'],
  },
  {
    pageId: 'yuheng.page.llm.configuration',
    pattern: '/llm/configuration',
    pageResourceKey: 'yuheng.page.llm.configuration',
    menuResourceKey: 'yuheng.menu.llm.configuration',
    label: '模型与渠道',
    groupKey: 'yuheng.menu.group3',
    groupLabel: GROUP_LABELS['yuheng.menu.group3'],
    queryKeys: ['tab'],
  },
] as const

const resourceByKey = new Map(resources.map((resource) => [resource.key as string, resource]))

const allowsResourceKey = (permission: YuhengPermissionChecker, key: string): boolean => {
  const resource = resourceByKey.get(key)
  if (!resource) return false
  return permission.allows('requirement' in resource ? resource.requirement : { access: resource.access })
}

export const canAccessYuhengRoute = (
  permission: YuhengPermissionChecker,
  route: YuhengRouteDefinition,
): boolean => allowsResourceKey(permission, route.pageResourceKey)

export const buildYuhengCatalogPages = (
  permission: YuhengPermissionChecker,
): AppPageDescriptor[] => {
  const descriptors: AppPageDescriptor[] = []
  for (const route of yuhengWorkbenchRoutes) {
    if (route.groupKey && !allowsResourceKey(permission, route.groupKey)) continue
    if (route.menuResourceKey && !allowsResourceKey(permission, route.menuResourceKey)) continue
    if (!canAccessYuhengRoute(permission, route)) continue
    descriptors.push({
      pageId: route.pageId,
      pattern: route.pattern,
      label: route.label,
      ...(route.groupKey ? { groupKey: route.groupKey, groupLabel: route.groupLabel } : {}),
      identityParams: route.identityParams ?? [],
      queryKeys: route.queryKeys ?? [],
    })
  }
  return descriptors
}

const scorePattern = (pattern: string): number =>
  pattern
    .split('/')
    .filter(Boolean)
    .reduce((score, segment) => score * 10 + (segment.startsWith(':') ? 1 : 2), 0)

const sortedRoutes = [...yuhengWorkbenchRoutes].sort(
  (left, right) => scorePattern(right.pattern) - scorePattern(left.pattern),
)

export interface YuhengRouteMatch {
  readonly route: YuhengRouteDefinition
  readonly params: Record<string, string>
}

export const matchYuhengRoute = (pathname: string): YuhengRouteMatch | null => {
  if (!validateRelativeRoutePath(pathname)) return null
  const pathSegments = pathname.split('/').filter(Boolean)

  for (const route of sortedRoutes) {
    const patternSegments = route.pattern.split('/').filter(Boolean)
    if (patternSegments.length !== pathSegments.length) continue
    const params: Record<string, string> = {}
    let matched = true
    for (let i = 0; i < patternSegments.length; i += 1) {
      const patternSegment = patternSegments[i]!
      const actualSegment = pathSegments[i]!
      if (patternSegment.startsWith(':')) {
        try {
          params[patternSegment.slice(1)] = decodeURIComponent(actualSegment)
        } catch {
          matched = false
          break
        }
      } else if (patternSegment !== actualSegment) {
        matched = false
        break
      }
    }
    if (matched) {
      return { route, params }
    }
  }
  return null
}
