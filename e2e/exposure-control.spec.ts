import { expect, test, type Page } from '@playwright/test'
import type { ExposureState } from '../src/api/exposureApi'
import { adminOrigin, installPublicOAuth, replyJson, signIn } from './support/public-oauth'

const admin = adminOrigin + '/api/v1/yuheng/admin'
const groupPath = '/yuheng-groups/1'
const exposureId = '9007199254740993'
const timestamp = '2026-11-19T18:00:00.123456Z'
const validation = {valid: true, errors: [], warnings: []}

async function observeUrl(page: Page) {
  await page.locator('button.ant-table-row-expand-icon[aria-expanded=false]').click()
  await expect(page.getByText('https://public.example.invalid/orders', {exact: true})).toBeVisible()
}

test('preserves the server URL fence across publish, retry, rollback, reopen and withdrawal', async ({page}) => {
  const identity = await installPublicOAuth(page)
  let desiredState: ExposureState = 'OPEN'
  let observedState: ExposureState = 'OPEN'
  let generation = 9
  let observed = 9
  let published = false
  const commands = new Set<string>()
  const etag = () => `"exposure-${exposureId}-v${generation}"`
  const exposure = () => ({exposureId, gatewayGroupId: '1', routeId: 'orders', method: 'POST',
    url: 'https://public.example.invalid/orders', desiredState, observedState, desiredGeneration: String(generation),
    observedGeneration: String(observed), reconcileStatus: observed === generation ? 'SYNCED' : 'PENDING',
    releaseId: '2', contentSha256: 'a'.repeat(64), terminal: desiredState === 'WITHDRAWN', conditions: [], lastErrorCode: null,
    updatedAt: timestamp, kubernetesRoute: null})
  const release = (id = '2', status = 'SUCCESS') => ({releaseId: id, gatewayGroupId: '1', draftRevision: 7,
    status, partialApplied: false, validationReport: validation, changeReason: 'publish fixture', createdAt: timestamp, updatedAt: timestamp,
    structuredDiff: {exposureCount: 1}, attempts: [],
    exposureOutcomes: [{exposureId, effectiveState: desiredState, desiredGeneration: String(generation), observedGeneration: String(observed),
      result: desiredState === 'OPEN' ? 'APPLIED' : desiredState === 'CLOSED' ? 'CLOSED_OVERRIDE' : 'WITHDRAWN_OVERRIDE'}],
    clusterTargets: [{clusterId: 'test-local', kind: 'HTTPRoute', namespace: 'yuheng-routes', name: 'orders', uid: 'uid-1',
      metadataGeneration: '9007199254740996', resourceVersion: '42', converged: generation === observed}]})
  await page.route(admin + groupPath + '/draft', route => replyJson(route,
    {gatewayGroupId: '1', revision: 7, status: 'EDITABLE', routes: [], policies: [], updatedAt: timestamp}))
  await page.route(admin + groupPath + '/draft/validate', route => replyJson(route, validation))
  await page.route(admin + groupPath + '/draft/diff', route => replyJson(route, {revision: 7, routeCount: 1, policyCount: 0, exposureIssues: []}))
  await page.route(admin + groupPath + '/releases', route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({expectedDraftRevision: 7, changeReason: 'initial publication'})
      published = true
      return replyJson(route, release(), 201)
    }
    return replyJson(route, published ? [release()] : [])
  })
  await page.route(admin + '/releases/2', route => replyJson(route, release()))
  await page.route(admin + '/releases/3', route => replyJson(route, release('3', 'FAILED')))
  await page.route(admin + '/releases/3/retry', route => {
    expect(route.request().method()).toBe('POST')
    expect(desiredState).toBe('CLOSED')
    return replyJson(route, release('3', 'FAILED'))
  })
  await page.route(admin + groupPath + '/rollback', route => {
    expect(route.request().postDataJSON()).toMatchObject({sourceReleaseId: '2', expectedDraftRevision: 7})
    expect(desiredState).toBe('CLOSED')
    return replyJson(route, release('4'), 201)
  })
  await page.route(admin + '/exposures/' + exposureId, route => replyJson(route, exposure(), 200, {ETag: etag()}))
  await page.route(admin + '/exposures/' + exposureId + '/state', async route => {
    expect(route.request().method()).toBe('PUT')
    const headers = await route.request().allHeaders()
    expect(headers['if-match']).toBe(etag())
    const token = headers['idempotency-key']
    expect(token).toMatch(/^[A-Za-z0-9._-]+$/)
    expect(commands.has(token)).toBe(false)
    commands.add(token)
    const body = route.request().postDataJSON() as {state: ExposureState; changeReason: string}
    expect(body.changeReason.length).toBeGreaterThan(4)
    expect(desiredState).not.toBe('WITHDRAWN')
    desiredState = body.state
    generation += 1
    return replyJson(route, exposure(), 202, {ETag: etag(), 'Retry-After': '30'})
  })
  await signIn(page, groupPath + '/releases')
  await page.getByRole('button', {name: '校验并发布'}).click()
  const publish = page.getByRole('dialog', {name: '发布确认'})
  await publish.locator('textarea').fill('initial publication')
  await publish.getByRole('button', {name: /确\s*定/}).click()
  await page.getByRole('link', {name: '2', exact: true}).click()
  await expect(page.getByText('9007199254740996', {exact: true})).toBeVisible()
  await observeUrl(page)
  const change = async (name: string) => {
    await page.getByRole('button', {name, exact: true}).click()
    const modal = page.getByRole('dialog', {name})
    await modal.getByRole('textbox', {name: '变更原因'}).fill('confirm ' + name)
    await modal.getByRole('button', {name: '提交变更'}).click()
    await expect(page.getByText('变更已受理，等待数据面收敛')).toBeVisible()
  }
  await change('关闭入口')
  await expect(page.getByText('PENDING', {exact: true})).toBeVisible()
  expect(observedState).toBe('OPEN')
  observedState = 'CLOSED'
  observed = generation
  await page.getByRole('button', {name: '重新读取'}).click()
  await expect(page.getByText('SYNCED', {exact: true})).toBeVisible()

  await signIn(page, groupPath + '/releases/3')
  const retry = page.waitForResponse(response => response.url().endsWith('/releases/3/retry'))
  await page.getByRole('button', {name: '重试当前发布', exact: true}).click()
  expect((await retry).status()).toBe(200)
  await signIn(page, groupPath + '/releases/2')
  await observeUrl(page)
  await page.getByRole('button', {name: '创建回滚 Release'}).click()
  const rollback = page.getByRole('dialog', {name: '创建回滚 Release'})
  await rollback.locator('textarea').fill('restore old content with current fence')
  const rolledBack = page.waitForResponse(response => response.url().endsWith('/rollback'))
  await rollback.getByRole('button', {name: /确\s*定/}).click()
  expect((await rolledBack).status()).toBe(201)
  expect(desiredState).toBe('CLOSED')
  expect(commands.size).toBe(1)
  await change('重新开放')
  expect(desiredState).toBe('OPEN')
  await change('终态撤回')
  await expect(page.getByText('已记录终态撤回，当前发布不能重新开放')).toBeVisible()
  await expect(page.getByRole('button', {name: '重新开放', exact: true})).toHaveCount(0)
  await signIn(page, groupPath + '/releases/2')
  await observeUrl(page)
  await expect(page.getByText('已记录终态撤回，当前发布不能重新开放')).toBeVisible()
  expect(commands.size).toBe(3)
  expect(identity.forbidden).toEqual([])
})
