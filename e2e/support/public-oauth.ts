import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { expect, type Page, type Route } from '@playwright/test'

const webOrigin = 'https://yuheng.example.invalid'
const issuer = 'https://identity.example.invalid/tenants/1001'
const tenantId = '1001'
const subject = 'fixture-user'
export const browserOrigin = webOrigin
export const fixtureServer = 'http://127.0.0.1:4173'
export const adminOrigin = 'https://yuheng-api.example.invalid'
export const mcpOrigin = 'https://mcp-runtime-api.example.invalid'
export const tianshuOrigin = 'https://tianshu-api.example.invalid'

const registration = (name: string, apiBaseUrl: string, scopes: string[]) => ({
  id: `${name}-1001`, clientId: `${name}-1001`, tenantId, issuer,
  resource: `https://resources.example.invalid/${name}`, apiBaseUrl, scopes: ['openid', ...scopes],
  authorizationEndpoint: `${issuer}/oauth2/authorize`, tokenEndpoint: `${issuer}/oauth2/token`,
  jwksUri: `${issuer}/.well-known/jwks.json`, browserBound: false,
  redirectUri: `${webOrigin}/auth/oidc/callback/${name}-1001`, popupRedirectUri: `${webOrigin}/auth/oidc/popup/${name}-1001`,
})
export const fixturePermissions = [
  'yuheng:read', 'yuheng:groups:write', 'yuheng:applications:write', 'yuheng:credentials:write', 'yuheng:catalog:write',
  'yuheng:drafts:write', 'yuheng:releases:write', 'yuheng:exposures:write', 'yuheng:exposures:reopen',
  'yuheng:mcp:read', 'yuheng:mcp:write',
]
const yuheng = registration('yuheng', adminOrigin, fixturePermissions)
const mcpRuntime = registration('mcp-runtime', mcpOrigin, ['yuheng:mcp:runtime:read', 'yuheng:mcp:write', 'yuheng:mcp:approve'])
const tianshu = registration('tianshu', tianshuOrigin, ['TIANSHU_SI_READ'])
const registrations = [yuheng, mcpRuntime, tianshu]
export const publicOAuthFixture = {webOrigin, activeResource: yuheng.id, tianshuConsoleUrl: 'https://tianshu.example.invalid/',
  workspaces: {yuheng: [yuheng], 'mcp-runtime': [mcpRuntime], tianshu: [tianshu]}}

const cors = {'Access-Control-Allow-Origin': webOrigin, 'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'ETag, Retry-After, X-Yuheng-Contract-Version'}
const verifiedTokens = new WeakMap<ReturnType<Page['context']>, Map<string, string>>()

export const replyJson = async (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) => {
  const request = route.request()
  const origin = new URL(request.url()).origin
  const granted = verifiedTokens.get(request.frame().page().context())?.get(origin)
  expect(granted, `Missing local grant for ${origin}`).toBeTruthy()
  const sent = await request.allHeaders()
  expect(sent.authorization).toBe(`Bearer ${granted}`)
  expect(sent.cookie).toBeUndefined()
  expect(sent['x-csrf-token']).toBeUndefined()
  await route.fulfill({status, headers: {...cors, ...headers}, json: body})
}

const permissionFor = (key: string) => {
  if (key.includes('GatewayUrlExposureStateRequestDTO')) return 'yuheng:exposures:write'
  if (key.includes('GatewayGroup')) return 'yuheng:groups:write'
  if (key.includes('Credential')) return 'yuheng:credentials:write'
  if (key.includes('Operation') || key.includes('DomainCreate') || key.includes('InterfaceGroupCreate')) return 'yuheng:catalog:write'
  if (key.includes('GatewayApplication')) return 'yuheng:applications:write'
  if (key.includes('GatewayDraft')) return 'yuheng:drafts:write'
  if (key.includes('GatewayRelease')) return 'yuheng:releases:write'
  return 'yuheng:read'
}

type OAuthOptions = { badClaim?: 'audience' | 'tenant' | 'expired'; permissionCodes?: string[] }
export async function installPublicOAuth(page: Page, options: OAuthOptions = {}) {
  const context = page.context()
  const tokens = new Map<string, string>()
  verifiedTokens.set(context, tokens)
  const keyPair = generateKeyPairSync('rsa', {modulusLength: 2048})
  const key = {...keyPair.publicKey.export({format: 'jwk'}), kid: 'browser-fixture', alg: 'RS256'}
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const jwt = (typ: string, extra: Record<string, unknown>) => {
    const now = Math.floor(Date.now() / 1000)
    const unsigned = `${encode({typ, alg: key.alg, kid: key.kid})}.${encode({iss: issuer, sub: subject, iat: now, exp: now + 300, ...extra})}`
    return unsigned + '.' + sign('sha256', Buffer.from(unsigned), keyPair.privateKey).toString('base64url')
  }
  const transactions = new Map<string, URLSearchParams>()
  const requests: string[] = []
  const forbidden: string[] = []
  let permissionCodes = options.permissionCodes ?? fixturePermissions
  let rejected = false
  const catalogScope = {catalogScopeId: '1', tenantId, businessCode: 'xingyuan', applicationCode: 'yuheng',
    namespaceCode: 'default', environment: 'test'}
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === webOrigin) {
      if (/^\/(?:api|apps|bff)(\/|$)/.test(url.pathname)) {
        forbidden.push(url.pathname)
        await route.fulfill({status: 404})
      } else {
        await route.fulfill({response: await route.fetch({url: fixtureServer + url.pathname + url.search, maxRedirects: 0})})
      }
      return
    }
    if (request.method() === 'OPTIONS' && (url.origin === new URL(issuer).origin
      || registrations.some(value => value.apiBaseUrl === url.origin))) {
      await route.fulfill({status: 204, headers: cors})
    } else if (url.origin + url.pathname === issuer + '/oauth2/authorize') {
      const parameters = url.searchParams
      const selected = registrations.find(value => value.clientId === parameters.get('client_id'))
      if (!selected) throw new Error('Unknown fixture OAuth client')
      expect(parameters.get('resource')).toBe(selected.resource)
      expect(parameters.get('response_type')).toBe('code')
      expect(parameters.get('code_challenge_method')).toBe('S256')
      expect(parameters.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(parameters.get('nonce')).toBeTruthy()
      const redirect = parameters.get('redirect_uri')
      const state = parameters.get('state')
      if (!state || (redirect !== selected.redirectUri && redirect !== selected.popupRedirectUri)) throw new Error('Invalid OAuth callback')
      const code = 'fixture-' + state
      transactions.set(code, parameters)
      const callback = new URL(redirect)
      callback.search = new URLSearchParams({state, code, iss: issuer}).toString()
      await route.fulfill({contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(callback.href)})</script>`})
    } else if (url.href === issuer + '/oauth2/token') {
      const parameters = new URLSearchParams(request.postData() ?? '')
      const selected = registrations.find(value => value.clientId === parameters.get('client_id'))
      const code = parameters.get('code') ?? ''
      const authorization = transactions.get(code)
      if (!selected || !authorization || parameters.has('client_secret')) throw new Error('Invalid fixture OAuth code')
      transactions.delete(code)
      expect(parameters.get('redirect_uri')).toBe(authorization.get('redirect_uri'))
      expect(createHash('sha256').update(parameters.get('code_verifier') ?? '').digest('base64url')).toBe(authorization.get('code_challenge'))
      const accessToken = jwt('at+jwt', {aud: [options.badClaim === 'audience' ? tianshu.resource : selected.resource],
        tenant_id: options.badClaim === 'tenant' ? '2002' : tenantId, client_id: selected.clientId,
        principal_type: 'USER', scope_context: 'TENANT', scope: selected.scopes.join(' '),
        ...(options.badClaim === 'expired' ? {exp: Math.floor(Date.now() / 1000) - 300} : {})})
      tokens.set(selected.apiBaseUrl, accessToken)
      const idToken = jwt('JWT', {aud: [selected.clientId], nonce: authorization.get('nonce')})
      await route.fulfill({headers: cors, json: {id_token: idToken, access_token: accessToken, token_type: 'Bearer', expires_in: 300}})
    } else if (url.href === issuer + '/.well-known/jwks.json') {
      await route.fulfill({headers: cors, json: {keys: [key]}})
    } else if (url.origin === adminOrigin && url.pathname === '/api/v1/authorization/effective-permissions') {
      requests.push(url.pathname)
      await replyJson(route, rejected ? {code: 'AUTHENTICATION_REQUIRED'} : {success: true, data: {
        issuer, subject, catalogScope, catalogVersion: '1', authVersion: '1', policyVersion: '1',
        activeRoleContext: {applicationCode: 'yuheng', rootRoleIds: ['1'], effectiveRoleIds: ['1']},
        snapshotExpiresAt: new Date(Date.now() + 180_000).toISOString(), permissionCodes,
      }}, rejected ? 401 : 200)
    } else if (url.origin === adminOrigin && url.pathname === '/api/v1/authorization/field-catalog') {
      const fields = Object.fromEntries(url.searchParams.getAll('keys').map(key => [key, {
        access: 'PROTECTED', inputBinding: true, fieldPolicy: {valueType: 'STRING', write: {mode: 'ALL', codes: [permissionFor(key)]}},
      }]))
      await replyJson(route, {success: true, data: {catalogScope, catalogVersion: '1', fields}})
    } else {
      forbidden.push(url.origin + url.pathname)
      await route.fulfill({status: 404, headers: cors, json: {code: 'UNEXPECTED_FIXTURE_ROUTE'}})
    }
  })
  // Vite hot updates are outside the browser contract and the fixture never opens an external socket.
  await context.routeWebSocket('**/*', socket => socket.close())
  return {requests, forbidden, setPermissions: (codes: string[]) => {permissionCodes = codes}, revoke: () => {rejected = true}}
}

export async function signIn(page: Page, path: string) {
  await page.goto(path)
  const login = page.getByRole('button', {name: '使用统一身份登录'})
  await expect(login).toBeVisible()
  await login.click()
  await expect(page).toHaveURL(webOrigin + new URL(path, webOrigin).pathname)
}
