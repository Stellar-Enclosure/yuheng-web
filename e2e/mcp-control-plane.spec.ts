import { expect, test } from '@playwright/test'
import { adminOrigin, installPublicOAuth, mcpOrigin, replyJson, signIn, tianshuOrigin } from './support/public-oauth'

const admin = adminOrigin + '/api/v1/yuheng/admin'
const runtime = mcpOrigin + '/api/v1/yuheng/admin/mcp'
const si = tianshuOrigin + '/api/v1/tianshu/si/resources'
const group = {id: '1', gatewayGroupCode: 'orders', displayName: 'Orders', env: 'test', namespace: 'ops', enabled: true, revision: 1}
const current = {id: '21', kind: 'MCP', bizCode: 'retail', namespaceCode: 'ops', envCode: 'test', appCode: 'order',
  resourceKey: 'order-mcp', displayName: 'Orders SI', lifecycleStatus: 'PUBLISHED', currentVersionNo: '2'}
const historical = {resourceId: current.id, versionId: '9007199254740993', versionNo: '1', digestSha256: 'a'.repeat(64),
  bizCode: 'retail', namespaceCode: 'ops', envCode: 'test', ownerAppCode: 'order', resourceKey: current.resourceKey}
const newer = {id: '9007199254740994', resourceId: current.id, kind: 'MCP', envCode: 'test', versionNo: '2',
  digestSha256: 'b'.repeat(64), publishedTime: '2026-11-19T18:00:00Z'}
const source = {operationId: '31', operationKey: 'order.find', definitionDigest: 'd'.repeat(64)}

test('uses Tianshu for immutable versions, Yuheng for mappings and a separate grant for task and approval commands', async ({page}) => {
  const identity = await installPublicOAuth(page)
  const draft = {gatewayGroupId: group.id, revision: 7, status: 'EDITABLE', routes: [], policies: [{
    policyId: 'orders', enabled: true, policyType: 'MCP_API_MAPPING', policyScope: 'OPERATION',
    content: {siServer: historical, sourceOperation: source, additionalPermissions: ['order:audit'], disabled: false},
  }]}
  await page.route(admin + '/yuheng-groups', route => replyJson(route, [group]))
  await page.route(admin + '/yuheng-groups/1/draft', route => replyJson(route, draft))
  await page.route(admin + '/yuheng-groups/1/draft/policies/orders', route => {
    expect(route.request().method()).toBe('PUT')
    expect(route.request().postDataJSON()).toMatchObject({expectedRevision: 7, policyType: 'MCP_API_MAPPING', policyScope: 'OPERATION',
      content: {siServer: {...historical, versionId: newer.id, versionNo: '2', digestSha256: newer.digestSha256},
        sourceOperation: source, additionalPermissions: ['order:audit'], disabled: false},
    })
    return replyJson(route, {revision: 8, resourceId: 'orders', replayed: false})
  })
  await page.route(admin + '/operations/31', route => replyJson(route, {operation: {id: '31', operationKey: source.operationKey,
    protocol: 'HTTP', sourceType: 'OPENAPI31', lifecycleStatus: 'ACTIVE', currentDefinitionId: '32'}, definitions: [{id: '32', operationId: '31',
    definitionSha256: source.definitionDigest, attributes: {mcpExposure: {registerMcp: true, mcpServerCode: current.resourceKey}}}]}))
  await page.route(admin + '/mcp/groups/1/managed-tools?serverId=21', route => replyJson(route, []))
  await page.route(si + '/21', async route => {
    expect((await route.request().allHeaders())['x-egon-tianshu-tenant']).toBe('1001')
    return replyJson(route, {success: true, data: current})
  })
  await page.route(si + '/21/versions?**', route => replyJson(route, {success: true, records: [newer], page: {total: 1}}))
  await page.route(runtime + '/tasks?**', route => {
    expect(new URL(route.request().url()).searchParams.get('tenantId')).toBe('1001')
    return replyJson(route, [{id: 'local-task', serverCode: current.resourceKey, toolName: 'order.find', clientId: 'fixture',
      state: 'WORKING', revision: 4, executionDeadline: '2026-11-19T21:00:00Z'}])
  })
  await page.route(runtime + '/tasks/local-task/cancel', route => {
    expect(route.request().postDataJSON()).toEqual({expectedRevision: 4})
    return replyJson(route, {cancelled: true})
  })
  await page.route(runtime + '/approvals', route => {
    expect(route.request().postDataJSON()).toMatchObject({serverCode: current.resourceKey, toolName: 'order.find', arguments: {}})
    return replyJson(route, {approvalId: 'one-shot', approvalToken: 'local-approval-token', expiresAt: new Date(Date.now() + 60_000).toISOString()}, 201)
  })

  await signIn(page, '/mcp/servers/1/21')
  await expect(page.getByText(historical.digestSha256, {exact: true})).toBeVisible()
  await expect(page.getByRole('link', {name: '在天枢查看定义'})).toHaveAttribute('href', 'https://tianshu.example.invalid/si/resources/21')
  await expect(page.getByRole('tab', {name: 'Remote Mounts'})).toHaveCount(0)
  await page.getByRole('button', {name: '授权天枢目录'}).click()
  await expect(page.getByText(newer.digestSha256, {exact: true})).toBeVisible()
  await page.getByRole('button', {name: '选择此版本'}).click()
  await page.getByLabel('API Operation ID').fill('31')
  await page.getByLabel('变更原因').fill('pin immutable version two')
  await page.getByRole('button', {name: '保存映射草稿'}).click()
  await expect(page.getByText('映射草稿已保存')).toBeVisible()
  await page.getByRole('tab', {name: 'Tasks'}).click()
  await expect(page.getByText('查看任务需要 MCP 执行资源授权')).toBeVisible()
  await page.getByRole('button', {name: '授权任务管理'}).click()
  await page.getByRole('button', {name: /查\s*询/}).click()
  await expect(page.getByText('local-task')).toBeVisible()
  const cancelled = page.waitForResponse(response => response.url().endsWith('/tasks/local-task/cancel'))
  await page.getByRole('button', {name: '取消任务'}).click()
  expect((await cancelled).status()).toBe(200)
  await page.getByRole('tab', {name: 'Approvals'}).click()
  await page.getByLabel('高风险工具').fill('order.find')
  await page.getByRole('button', {name: '签发 Approval'}).click()
  await expect(page.getByText('local-approval-token')).toBeVisible()
  expect(identity.forbidden).toEqual([])
})
