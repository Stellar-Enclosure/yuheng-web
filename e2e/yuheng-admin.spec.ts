import {expect, type Page, test} from '@playwright/test'

import { adminOrigin, installPublicOAuth, replyJson as json, signIn } from './support/public-oauth'

const prefix = `e2e-${Date.now()}`
const group = {
  id: `${prefix}-group-id`,
  gatewayGroupCode: `${prefix}-group`,
  displayName: 'E2E Yuheng',
  env: 'dev',
  namespace: 'default',
  enabled: true,
  revision: 1,
}

const application = {
  id: `${prefix}-application-id`,
  bizCode: 'e2e',
  applicationCode: `${prefix}-application`,
  displayName: 'E2E Application',
  env: 'dev',
  namespace: 'default',
  revision: 1,
}

const openApiSyncStates = [
  {
    id: `${prefix}-sync-orders`,
    applicationId: application.id,
    buildId: 'build-2',
    artifactVersion: '2.0.0',
    openapiGroup: 'orders',
    sourceType: 'OPENAPI31',
    status: 'VALID',
    snapshotId: `${prefix}-snapshot-orders`,
    definitionSetId: `${prefix}-definition-set-2`,
    operationCount: 2,
    schemaCount: 1,
    canonicalSha256: 'a'.repeat(64),
    lastErrorCode: null,
    lastErrorMessage: null,
    lastAttemptAt: '2026-07-25T00:00:00Z',
    lastSuccessAt: '2026-07-25T00:00:01Z',
    nextRetryAt: null,
  },
  {
    id: `${prefix}-sync-inventory`,
    applicationId: application.id,
    buildId: 'build-2',
    artifactVersion: '2.0.0',
    openapiGroup: 'inventory',
    sourceType: 'OPENAPI31',
    status: 'INCONSISTENT_BUILD',
    snapshotId: `${prefix}-snapshot-inventory`,
    definitionSetId: null,
    operationCount: 1,
    schemaCount: 1,
    canonicalSha256: 'b'.repeat(64),
    lastErrorCode: 'YUHENG_OPENAPI_GROUP_DRIFT',
    lastErrorMessage: 'inventory document drifted',
    lastAttemptAt: '2026-07-25T00:00:00Z',
    lastSuccessAt: null,
    nextRetryAt: null,
  },
]

const openApiOperation = {
  id: `${prefix}-operation-openapi`,
  applicationId: application.id,
  interfaceGroupId: 'interface-openapi',
  operationKey: 'orders:http:GET:/orders/{id}',
  protocol: 'HTTP',
  methodIdentity: 'GET /orders/{id}',
  externalAccessible: true,
  lifecycleStatus: 'ACTIVE',
  sourceType: 'OPENAPI31',
  revision: 1,
  providerServiceIdentity: { serviceName: 'orders' },
  currentDefinitionId: `${prefix}-definition-openapi`,
}

const openApiDefinition = {
  id: `${prefix}-definition-openapi`,
  operationId: openApiOperation.id,
  definitionVersion: 1,
  definitionSha256: 'a'.repeat(64),
  summary: 'Get order',
  tags: ['orders'],
  requestSchema: { type: 'object' },
  responseSchema: { type: 'object' },
  errorSchema: [],
  attributes: {},
  externalAccessible: true,
  createdAt: '2026-07-25T00:00:00Z',
  createdBy: 'fixture',
}

const openApiFragment = {
  operationId: openApiOperation.id,
  operationKey: openApiOperation.operationKey,
  snapshotId: `${prefix}-snapshot-orders`,
  openapiVersion: '3.1.0',
  openapiGroup: 'orders',
  path: '/orders/{id}',
  method: 'GET',
  openapiOperationId: 'getOrder',
  requestContentTypes: ['application/json'],
  responseContentTypes: ['application/json'],
  operation: { operationId: 'getOrder', 'x-egon': { permission: 'orders:read' } },
  syncedAt: '2026-07-25T00:00:01Z',
}

const openApiSnapshot = {
  snapshotId: `${prefix}-snapshot-orders`,
  applicationId: application.id,
  buildId: 'build-2',
  openapiVersion: '3.1.0',
  documentSha256: 'c'.repeat(64),
  canonicalSha256: 'a'.repeat(64),
  document: { openapi: '3.1.0', paths: {} },
  fetchedAt: '2026-07-25T00:00:00Z',
  validatedAt: '2026-07-25T00:00:01Z',
}

const rpcOperation = {
  ...openApiOperation,
  id: `${prefix}-operation-rpc`,
  operationKey: 'orders.rpc:GetOrder',
  protocol: 'RPC',
  methodIdentity: 'orders.Order/GetOrder',
  sourceType: 'RPC_DESCRIPTOR',
}

const emptyDraft = {
  gatewayGroupId: group.id,
  revision: 1,
  status: 'EDITABLE',
  routes: [],
  policies: [],
  updatedAt: '2026-07-25T00:00:00Z',
}

const release = {
  releaseId: `${prefix}-release`,
  gatewayGroupId: group.id,
  draftRevision: 1,
  status: 'SUCCESS',
  partialApplied: false,
  validationReport: { valid: true, errors: [], warnings: [] },
  structuredDiff: {exposureCount: 1},
  exposureOutcomes: [{exposureId: '1001', desiredGeneration: '9', observedGeneration: '9', effectiveState: 'OPEN', result: 'APPLIED'}],
  clusterTargets: [{clusterId: 'cluster-local', kind: 'HTTPRoute', namespace: 'yuheng-routes', name: 'orders',
    metadataGeneration: '11', resourceVersion: '12', converged: true}],
  changeReason: 'E2E publish',
  changeId: `${prefix}-change`,
  createdAt: '2026-07-25T00:00:00Z',
  updatedAt: '2026-07-25T00:00:01Z',
  attempts: [{
    attemptNo: 1,
    status: 'SUCCESS',
    startedAt: '2026-07-25T00:00:00Z',
    completedAt: '2026-07-25T00:00:01Z',
    targets: [{
      instanceId: 'engine-1',
      leaseId: 'lease-1',
      status: 'SUCCESS',
      appliedVersion: 1,
      appliedArtifactSha256: 'a'.repeat(64),
      observedAt: '2026-07-25T00:00:01Z',
    }],
  }],
}

const installReadFixtures = async (page: Page) => {
  await page.route('**/api/v1/yuheng/admin/scopes', (route) => json(route, [{
    bindingId: `${prefix}-scope`,
    bizCode: 'e2e',
    appCode: application.applicationCode,
    appName: application.displayName,
    env: 'dev',
    namespace: 'default',
    connected: true,
  }]))
  await page.route('**/api/v1/yuheng/admin/yuheng-groups*', (route) =>
    json(route, [group]))
  await page.route(`**/api/v1/yuheng/admin/yuheng-groups/${group.id}`, (route) =>
    json(route, group))
  await page.route('**/api/v1/yuheng/admin/applications*', (route) =>
    json(route, [application]))
  await page.route('**/api/v1/yuheng/admin/openapi/sync-states*', (route) =>
    json(route, openApiSyncStates))
  await page.route(`**/api/v1/yuheng/admin/operations/${openApiOperation.id}`, (route) =>
    json(route, { operation: openApiOperation, definitions: [openApiDefinition] }))
  await page.route(`**/api/v1/yuheng/admin/operations/${rpcOperation.id}`, (route) =>
    json(route, {
      operation: rpcOperation,
      definitions: [{
        ...openApiDefinition,
        id: `${prefix}-definition-rpc`,
        operationId: rpcOperation.id,
        descriptorSnapshot: { fullMethodName: 'orders.Order/GetOrder' },
      }],
    }))
  await page.route(`**/api/v1/yuheng/admin/operations/${openApiOperation.id}/openapi`, (route) =>
    json(route, openApiFragment))
  await page.route(`**/api/v1/yuheng/admin/openapi/snapshots/${openApiSnapshot.snapshotId}/document`, (route) =>
    json(route, openApiSnapshot))
  const catalogTreeFixture = {
    applicationId: application.id,
    businessDomains: [{
      id: 'business-1',
      code: 'sales',
      displayName: 'Sales',
      entityDomains: [{
        id: 'entity-1',
        code: 'order',
        displayName: 'Order',
        interfaceGroups: [{
          id: 'group-1',
          code: 'order-controller',
          displayName: 'Order Controller',
          sourceType: 'MANUAL',
          operations: [],
        }, {
          id: 'interface-openapi',
          code: 'orders-openapi',
          displayName: 'Orders OpenAPI',
          sourceType: 'OPENAPI31',
          operations: [{
            ...openApiOperation,
            applicationId: application.id,
            interfaceGroupId: 'interface-openapi',
          }],
        }],
      }],
    }],
  }
  await page.route('**/api/v1/yuheng/admin/catalog/trees*', (route) =>
    json(route, [catalogTreeFixture]))
  await page.route('**/api/v1/yuheng/admin/catalog*', (route) => {
    if (new URL(route.request().url()).pathname.endsWith('/catalog/trees')) {
      return json(route, [catalogTreeFixture])
    }
    return json(route, {
      items: [{
        id: openApiOperation.id,
        applicationId: application.id,
        bizCode: application.bizCode,
        applicationCode: application.applicationCode,
        applicationDisplayName: application.displayName,
        env: application.env,
        namespace: application.namespace,
        businessCode: 'sales',
        businessName: 'Sales',
        entityCode: 'order',
        entityName: 'Order',
        interfaceGroupId: 'interface-openapi',
        interfaceGroupCode: 'orders-openapi',
        interfaceGroupName: 'Orders OpenAPI',
        sourceType: 'OPENAPI31',
        protocol: openApiOperation.protocol,
        operationKey: openApiOperation.operationKey,
        methodIdentity: openApiOperation.methodIdentity,
        externalAccessible: openApiOperation.externalAccessible,
        lifecycleStatus: openApiOperation.lifecycleStatus,
        revision: openApiOperation.revision,
      }],
      page: 1,
      size: 20,
      total: 1,
    })
  })
  await page.route(`**/api/v1/yuheng/admin/yuheng-groups/${group.id}/draft`, (route) =>
    json(route, emptyDraft))
  await page.route(`**/api/v1/yuheng/admin/yuheng-groups/${group.id}/draft/diff`, (route) =>
    json(route, { routes: [], policies: [] }))
  await page.route(`**/api/v1/yuheng/admin/yuheng-groups/${group.id}/releases`, (route) =>
    json(route, route.request().method() === 'POST' ? release : [release],
      route.request().method() === 'POST' ? 201 : 200))
  await page.route(`**/api/v1/yuheng/admin/releases/${release.releaseId}`, (route) =>
    json(route, release))
  await page.route('**/api/v1/yuheng/admin/observability/traces*', (route) =>
    json(route, { items: [], page: 0, size: 20, total: 0 }))
  await page.route('**/api/v1/yuheng/admin/audit*', (route) =>
    json(route, { items: [], page: 0, size: 20, total: 0 }))
}

test('direct PKCE login and local logout use the Resource and no Edge path', async ({ page }) => {
  const identity = await installPublicOAuth(page)
  await installReadFixtures(page)
  await signIn(page, '/dashboard')
  await expect(page.getByRole('heading', {name: '接入总览'})).toBeVisible()
  await page.getByRole('button', {name: 'User Menu'}).click()
  await page.getByText('退出玉衡', {exact: true}).click()
  await expect(page.getByRole('button', {name: '使用统一身份登录'})).toBeVisible()
  expect(identity.requests).toContain('/api/v1/authorization/effective-permissions')
  expect(identity.forbidden).toEqual([])
})

for (const badClaim of ['audience', 'tenant', 'expired'] as const) {
  test(`rejects signed ${badClaim} mismatch before using a business Resource`, async ({ page }) => {
    const identity = await installPublicOAuth(page, {badClaim})
    await page.goto('/dashboard')
    await page.getByRole('button', {name: '使用统一身份登录'}).click()
    await expect(page.getByText('统一身份回调失败')).toBeVisible()
    expect(identity.requests).toEqual([])
    expect(identity.forbidden).toEqual([])
  })
}

test('current server capabilities hide mutations and a later 401 clears the context', async ({ page }) => {
  await installPublicOAuth(page, {permissionCodes: ['yuheng:read']})
  await installReadFixtures(page)
  await signIn(page, '/yuheng-groups')
  await expect(page.getByRole('button', { name: '新建 Yuheng Group' })).toBeDisabled()
  await page.route(adminOrigin + '/api/v1/yuheng/admin/applications**', route => json(route, {code: 'AUTHENTICATION_REQUIRED'}, 401))
  await page.goto('/applications')
  await page.getByRole('button', {name: '使用统一身份登录'}).click()
  await expect(page.getByRole('button', {name: '使用统一身份登录'})).toBeVisible()
})

test('yuheng group create, edit and disable use management APIs', async ({ page }) => {
  await installPublicOAuth(page)
  await installReadFixtures(page)
  const create = page.waitForRequest((request) =>
    request.url().endsWith('/yuheng-groups') && request.method() === 'POST')
  await page.route(adminOrigin + '/api/v1/yuheng/admin/yuheng-groups', route =>
    route.request().method() === 'POST' ? json(route, group, 201) : json(route, [group]))
  await page.route(`**/api/v1/yuheng/admin/yuheng-groups/${group.id}/disable`, (route) =>
    json(route, { ...group, enabled: false }))
  await signIn(page, '/yuheng-groups')
  await page.getByRole('button', { name: '新建 Yuheng Group' }).click()
  await page.getByLabel('Group Code').fill(`${prefix}-new-group`)
  await page.getByLabel('名称').fill('New E2E Group')
  await page.getByLabel('Scope Binding').click()
  await page.getByText('dev / default (' + application.applicationCode + ')', { exact: true }).click()
  await page.getByRole('button', { name: /确\s*定/ }).click()
  expect((await create).postDataJSON().gatewayGroupCode).toBe(`${prefix}-new-group`)
  await page.getByRole('button', { name: /停\s*用/ }).click()
  await page.getByRole('button', { name: '确 定' }).click()
})

test('application and credential lifecycle never re-displays old secrets', async ({ page }) => {
  await installPublicOAuth(page)
  await installReadFixtures(page)
  await page.route(`**/api/v1/yuheng/admin/applications/${application.id}/credentials`, (route) =>
    json(route, route.request().method() === 'POST' ? {
      id: 'credential-1',
      accessKey: 'gw_e2e',
      secret: 'shown-once',
      status: 'ACTIVE',
      validFrom: '2026-07-25T00:00:00Z',
    } : []))
  await signIn(page, '/applications')
  await page.getByRole('button', { name: 'Credential' }).click()
  await page.getByRole('button', { name: '签发 Credential' }).click()
  await expect(page.getByText('Secret 只显示一次')).toBeVisible()
  await page.getByText('新 Credential', { exact: true }).click()
  await expect(page.locator('.json-panel')).toContainText('shown-once')
})

test('OpenAPI sync groups show aggregate failure and stay separate from routes', async ({ page }) => {
  await installPublicOAuth(page)
  await installReadFixtures(page)

  await signIn(page, '/applications')
  await expect(page.getByText('E2E Application')).toBeVisible()
  await expect(page.getByText('INCONSISTENT_BUILD')).toBeVisible()
  await expect(page.getByText('Aggregate · set 未完成')).toBeVisible()
  await page.getByRole('button', {
    name: '展开 OpenAPI Groups E2E Application',
  }).click()
  await expect(page.getByText('inventory', {exact: true})).toBeVisible()
  await expect(page.getByText('YUHENG_OPENAPI_GROUP_DRIFT')).toBeVisible()

  await signIn(page, `/operations/${openApiOperation.id}`)
  await expect(page.getByText('GET /orders/{id}')).toBeVisible()
  await page.getByRole('tab', { name: 'OpenAPI' }).click()
  await expect(page.getByText('OpenAPI Group')).toBeVisible()
  await expect(page.getByText('getOrder', {exact: true})).toBeVisible()
  await expect(page.getByRole('button', { name: '复制 OpenAPI Operation' })).toBeVisible()
  await expect(page.getByRole('button', { name: '下载完整 OpenAPI 文档' })).toBeVisible()

  await signIn(page, `/applications/${application.id}/catalog`)
  await expect(page.getByText('Orders OpenAPI')).toBeVisible()

  await signIn(page, `/operations/${rpcOperation.id}`)
  await expect(page.getByText('RPC_DESCRIPTOR', {exact: true})).toBeVisible()
  await expect(page.getByText('当前 Operation 没有 OpenAPI source')).toBeVisible()
  await expect(page.getByRole('tab', { name: 'OpenAPI' })).toHaveCount(0)

  await signIn(page, `/yuheng-groups/${group.id}/draft/routes`)
  await expect(page.getByRole('columnheader', {name: 'Route ID', exact: true})).toBeVisible()
  await expect(page.getByText('route-auto')).toHaveCount(0)
})

test('manual three-level catalog and operation use structured forms', async ({ page }) => {
  await installPublicOAuth(page)
  await installReadFixtures(page)
  await page.route('**/manual-interface-groups', (route) => json(route, { id: 'group-2' }, 201))
  const operation = page.waitForRequest((request) =>
    request.url().includes('/manual-operations') && request.method() === 'POST')
  await page.route('**/manual-operations', (route) =>
    json(route, { operation: { id: 'operation-1' }, definitions: [] }, 201))
  await signIn(page, '/interface-catalog')
  await page.getByRole('button', { name: '新建 Operation' }).click()
  await page.getByLabel('接口组').click()
  await page.getByText('sales / order / order-controller').click()
  await page.getByLabel('Path').fill('/orders')
  await page.getByLabel('Provider Service').fill('orders')
  await page.getByRole('button', { name: /确\s*定/ }).click()
  expect((await operation).postDataJSON()).toMatchObject({
    protocol: 'HTTP',
    path: '/orders',
    externalAccessible: false,
  })
})

test('draft route writes the Cilium match with the current expected revision', async ({ page }) => {
  await installPublicOAuth(page)
  await installReadFixtures(page)
  const draft = {
    ...emptyDraft,
    routes: [{
      routeId: 'route-1',
      operationId: 'operation-1',
      content: {
        host: 'orders.example.invalid',
        httpMethod: 'GET',
        pathPattern: '/orders',
        accessZones: ['PUBLIC'],
        priority: 0,
      },
      enabled: true,
    }],
  }
  await page.unroute(`**/api/v1/yuheng/admin/yuheng-groups/${group.id}/draft`)
  await page.route(`**/api/v1/yuheng/admin/yuheng-groups/${group.id}/draft`, (route) =>
    json(route, draft))
  await page.route('**/draft/routes/route-1', (route) =>
    json(route, { revision: 2, resourceId: 'route-1', replayed: false }))
  await page.route('**/api/v1/yuheng/admin/operations/operation-1', (route) => json(route, {
    operation: { protocol: 'HTTP', externalAccessible: true },
    definitions: [],
  }))
  await signIn(page, `/yuheng-groups/${group.id}/draft/routes`)
  await page.getByRole('button', { name: /编\s*辑/ }).click()
  await page.getByLabel('Path Pattern').fill('/orders/one')
  const update = page.waitForRequest((request) =>
    request.url().endsWith('/draft/routes/route-1') && request.method() === 'PUT')
  await page.getByRole('button', { name: /确\s*定/ }).click()
  expect((await update).postDataJSON()).toMatchObject({expectedRevision: 1, content: {pathPattern: '/orders/one', pathMatchType: 'EXACT'}})
  expect((await update).postDataJSON().content).not.toHaveProperty('transportPolicy')
})

test('policy edit and delete preserve revision controls', async ({ page }) => {
  await installPublicOAuth(page)
  await installReadFixtures(page)
  const draft = {
    ...emptyDraft,
    policies: [{
      policyId: 'policy-1',
      policyType: 'SECURITY',
      policyScope: 'ROUTE',
      content: { permitsPerSecond: 100 },
      enabled: true,
    }],
  }
  await page.unroute(`**/api/v1/yuheng/admin/yuheng-groups/${group.id}/draft`)
  await page.route(`**/api/v1/yuheng/admin/yuheng-groups/${group.id}/draft`, (route) =>
    json(route, draft))
  const deletion = page.waitForRequest((request) =>
    request.url().endsWith('/draft/policies/policy-1') && request.method() === 'DELETE')
  await page.route('**/draft/policies/policy-1', (route) =>
    json(route, { revision: 2, resourceId: 'policy-1', replayed: false }))
  await signIn(page, `/yuheng-groups/${group.id}/draft/policies`)
  await page.getByRole('button', { name: /删\s*除/ }).click()
  await page.getByRole('button', { name: '确 定' }).click()
  expect((await deletion).postDataJSON()).toMatchObject({
    expectedRevision: 1,
    changeReason: 'Delete policy from Yuheng Admin Web',
  })
})

test('draft validation and publish create a release', async ({ page }) => {
  await installPublicOAuth(page)
  await installReadFixtures(page)
  await page.route('**/draft/validate', (route) =>
    json(route, { valid: true, errors: [], warnings: [] }))
  const publish = page.waitForRequest((request) =>
    request.url().endsWith(`/yuheng-groups/${group.id}/releases`)
      && request.method() === 'POST')
  await signIn(page, `/yuheng-groups/${group.id}/releases`)
  await page.getByRole('button', { name: '校验并发布' }).click()
  await page.getByRole('dialog', { name: '发布确认' }).locator('textarea').fill('E2E publish')
  await page.getByRole('button', { name: /确\s*定/ }).click()
  expect((await publish).postDataJSON()).toMatchObject({
    expectedDraftRevision: 1,
    changeReason: 'E2E publish',
  })
})

test('release targets and group overview display current Cilium evidence', async ({ page }) => {
  await installPublicOAuth(page)
  await installReadFixtures(page)
  await signIn(page, `/yuheng-groups/${group.id}/overview`)
  await expect(page.getByText('发布目标已取得对应集群证据')).toBeVisible()
  await page.getByRole('link', {name: `Release ${release.releaseId}`}).click()
  await expect(page.getByText('cluster-local')).toBeVisible()
  await expect(page.getByText('HTTPRoute yuheng-routes/orders', {exact: true})).toBeVisible()
})

test('trace and audit views support direct business traffic summaries', async ({ page }) => {
  await installPublicOAuth(page)
  await installReadFixtures(page)
  await signIn(page, '/observability/traces')
  await expect(page.getByRole('heading', {name: '调用观测'})).toBeVisible()
  await signIn(page, '/audit')
  await expect(page.getByRole('heading', {name: '审计日志'})).toBeVisible()
})
