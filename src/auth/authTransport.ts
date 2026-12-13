import {ApiError, AuthRequestContext, createHttpClient, createPublicOAuthClient, PublicOAuthError, relayPublicOAuthPopupCode,
  type PublicOAuthClientOptions, type PublicOAuthRegistration, type ResourceRequestAuthority} from '@stellar-enclosure/stellar-enclosure-web-shared'
import type {WorkspaceResource} from './workspaceResource'
import {runtimeOAuthConfig} from '../runtimeConfig'
import {readTianquanAccessToken} from './tianquanSession'

export const LOGIN_CALLBACK = '/auth/oidc/callback/:registrationId'
export const POPUP_CALLBACK = '/auth/oidc/popup/:registrationId'
export const STANDALONE_LOGIN = '/auth/standalone/:registrationId'

const PLATFORM_KEY = 'yuheng'
const workspaces = ['yuheng', 'yaoguang', 'mcp-runtime', 'tianshu'] as const
interface WorkspaceRegistration extends PublicOAuthRegistration {
  readonly embeddedPopupRedirectUri?: string
}
type Registrations = Partial<Record<WorkspaceResource, readonly WorkspaceRegistration[]>>
interface OAuthConfig {
  readonly webOrigin: string
  readonly embeddedOrigin?: string
  readonly activeResource: string
  readonly tianshuConsoleUrl?: string
  readonly workspaces: Registrations
}
type ResourceHint = {readonly resource: string; readonly issuer: string; readonly tenantId: string; readonly subject?: string}
type Runtime = Window & {
  $wujie?: {props?: {embedded?: boolean; resourceContext?: ResourceHint}}
  __POWERED_BY_WUJIE__?: boolean
}

const invalid = () => new PublicOAuthError('INVALID_CONFIGURATION')
const callbackPath = (route: string, id: string) => route.slice(1).replace(':registrationId', encodeURIComponent(id))
const sameRealm = (registration: PublicOAuthRegistration, other: {issuer: string; tenantId: string}) =>
  registration.issuer === other.issuer && registration.tenantId === other.tenantId

function readConfig(text: string | undefined, base: string): OAuthConfig | undefined {
  if (!text) return undefined
  try {
    const config = JSON.parse(text) as OAuthConfig
    const origin = new URL(config.webOrigin)
    const known = config.workspaces
    if (origin.protocol !== 'https:' || origin.origin !== config.webOrigin || !Array.isArray(known.yuheng)
      || !known.yuheng.some(reg => reg.id === config.activeResource)
      || Object.keys(known).some(name => !workspaces.some(workspace => workspace === name))) throw invalid()
    if (config.embeddedOrigin !== undefined) {
      const portalOrigin = new URL(config.embeddedOrigin)
      if (portalOrigin.origin !== config.embeddedOrigin || portalOrigin.protocol !== 'https:') throw invalid()
    }
    const embeddedPopupPath = (id: string) => `${config.embeddedOrigin}/auth/oidc/child-popup/${PLATFORM_KEY}/${encodeURIComponent(id)}`
    if (config.tianshuConsoleUrl !== undefined) {
      const consoleUrl = new URL(config.tianshuConsoleUrl)
      if (consoleUrl.protocol !== 'https:' || consoleUrl.username || consoleUrl.password
        || consoleUrl.search || consoleUrl.hash || !consoleUrl.pathname.endsWith('/')) throw invalid()
    }
    const resources = new Set<string>()
    const apiBases = new Set<string>()
    for (const workspace of workspaces) {
      const registrations = known[workspace]
      if (registrations === undefined) continue
      if (!Array.isArray(registrations) || registrations.length === 0) throw invalid()
      const first = registrations[0]!
      const realms = new Set<string>()
      for (const reg of registrations) {
        const realm = JSON.stringify([reg.issuer, reg.tenantId])
        if (realms.has(realm) || reg.resource !== first.resource || reg.apiBaseUrl !== first.apiBaseUrl
          || reg.redirectUri !== config.webOrigin + base + callbackPath(LOGIN_CALLBACK, reg.id)
          || (reg.popupRedirectUri !== undefined
            && reg.popupRedirectUri !== config.webOrigin + base + callbackPath(POPUP_CALLBACK, reg.id))
          || (reg.embeddedPopupRedirectUri !== undefined
            && (!config.embeddedOrigin || reg.embeddedPopupRedirectUri !== embeddedPopupPath(reg.id)))) throw invalid()
        realms.add(realm)
      }
      const apiBase = first.apiBaseUrl.replace(/\/$/, '')
      if (resources.has(first.resource) || apiBases.has(apiBase)) throw invalid()
      resources.add(first.resource)
      apiBases.add(apiBase)
    }
    return config
  } catch { throw invalid() }
}

export function createWorkspaceAuth(text: string | undefined, base: string, browser: Runtime,
  options: Omit<PublicOAuthClientOptions, 'registrations' | 'activeResource'> = {}) {
  const config = readConfig(text, base)
  const embedded = () => browser.__POWERED_BY_WUJIE__ === true || browser.$wujie?.props?.embedded === true
  const registrations = workspaces.flatMap(workspace => config?.workspaces[workspace] ?? [])
  const usePortalSession = Boolean(config?.embeddedOrigin && embedded() && browser.origin === config.embeddedOrigin)
  const effectiveRegistrations = registrations.map(reg => {
    const {embeddedPopupRedirectUri, ...baseReg} = reg
    if (usePortalSession && embeddedPopupRedirectUri && config?.embeddedOrigin) {
      return {
        ...baseReg,
        redirectUri: `${config.embeddedOrigin}/auth/oidc/child-callback/${PLATFORM_KEY}/${encodeURIComponent(reg.id)}`,
        popupRedirectUri: embeddedPopupRedirectUri,
      }
    }
    return baseReg
  })
  const client = config && createPublicOAuthClient({...options, registrations: effectiveRegistrations, activeResource: config.activeResource,
    browserWindow: options.browserWindow ?? browser})
  let realm = registrations.find(reg => reg.id === config?.activeResource)
  let lastSubject: string | undefined
  let callback: {url: string; popup: boolean; result: Promise<string | undefined>} | undefined
  const selection = (workspace: WorkspaceResource) => {
    if (!config) return undefined
    const hint = browser.$wujie?.props?.resourceContext
    const selected = embedded()
      ? config.workspaces.yuheng?.find(reg => hint && reg.resource === hint.resource && sameRealm(reg, hint))
      : browser.location.origin === config.webOrigin ? realm : undefined
    return selected && config.workspaces[workspace]?.find(reg => sameRealm(reg, selected))
  }
  const authorizeEmbedded = async (reg: WorkspaceRegistration, signal?: AbortSignal) => {
    const subject = browser.$wujie?.props?.resourceContext?.subject
    if (!client || !usePortalSession || !reg.embeddedPopupRedirectUri || !subject) throw invalid()
    client.selectResource(reg.id)
    const renewed = await client.authorizeSilently(reg.id, signal, subject)
    lastSubject = renewed.subject
    return renewed
  }
  const takeGrant = (workspace: WorkspaceResource) => {
    const context = new AuthRequestContext()
    for (const reg of config?.workspaces[workspace] ?? []) {
      client?.authority(reg.id).context.subscribe(() => context.invalidate())
    }
    return {
      context,
      isEmbedded: embedded,
      isConfigured: () => Boolean(selection(workspace)),
      identity: async (signal?: AbortSignal) => {
        const reg = selection(workspace)
        const current = reg ? (embedded() ? await authorizeEmbedded(reg, signal) : client?.identity(reg.id)) : undefined
        if (current) lastSubject = current.subject
        return current
      },
      recoverUnauthorized: async (signal?: AbortSignal): Promise<boolean> => {
        const reg = selection(workspace)
        if (!client || !reg) return false
        const expectedSubject = embedded()
          ? browser.$wujie?.props?.resourceContext?.subject
          : lastSubject ?? client.identity(reg.id)?.subject
        if (!expectedSubject) return false
        try {
          const renewed = await client.authorizeSilently(reg.id, signal, expectedSubject)
          lastSubject = renewed.subject
          return true
        } catch (error) {
          if (error instanceof PublicOAuthError && error.code === 'AUTHORITY_UNAVAILABLE') {
            throw new ApiError('授权服务暂不可用，请稍后重试', 503, 'AUTHORITY_UNAVAILABLE', {retryable: true})
          }
          return false
        }
      },
      authority: (): ResourceRequestAuthority => {
        const reg = selection(workspace)
        if (!client || !reg || (!embedded() && !client.identity(reg.id))) {
          throw new ApiError('需要当前工作区的资源授权', 401, 'AUTHENTICATION_REQUIRED', {retryable: false})
        }
        return {...client.authority(reg.id), context}
      },
      hasScope: (scope: string) => {
        const reg = selection(workspace)
        return Boolean(reg && client?.identity(reg.id) && reg.scopes.includes(scope))
      },
      standaloneUrl: () => {
        const reg = selection(workspace)
        return embedded() && config && reg
          ? config.webOrigin + base + callbackPath(STANDALONE_LOGIN, reg.id) : undefined
      },
      login: async (returnTo: string, signal?: AbortSignal): Promise<boolean> => {
        const reg = selection(workspace)
        if (!client || !reg) throw invalid()
        if (embedded()) {
          await authorizeEmbedded(reg, signal)
          return true
        }
        client.selectResource(reg.id)
        realm = reg
        if (workspace === 'mcp-runtime' || workspace === 'tianshu') {
          if (browser.origin !== config?.webOrigin) throw new PublicOAuthError('POPUP_UNAVAILABLE')
          await client.authorizeInPopup(reg.id, signal)
          return true
        }
        await client.login(returnTo)
        return false
      },
    }
  }
  const authorization = {yuheng: takeGrant('yuheng'), yaoguang: takeGrant('yaoguang'),
    'mcp-runtime': takeGrant('mcp-runtime'), tianshu: takeGrant('tianshu')}
  return {
    authorization,
    tianshuConsoleLink: (resourceId?: string) => {
      if (!config?.tianshuConsoleUrl) return undefined
      if (resourceId !== undefined && !/^[1-9][0-9]{0,18}$/.test(resourceId)) return undefined
      return new URL(resourceId ? 'si/resources/' + resourceId : 'si/catalog', config.tianshuConsoleUrl).href
    },
    loginStandalone: async (id: string) => {
      const reg = registrations.find(entry => entry.id === id)
      if (!client || !reg || embedded() || browser.location.origin !== config?.webOrigin) throw invalid()
      realm = reg
      client.selectResource(id)
      await client.login('/dashboard')
    },
    completeCallback: (url: string, popup: boolean): Promise<string | undefined> => {
      if (callback?.url === url && callback.popup === popup) return callback.result
      const result = (async () => {
        if (!client || embedded() || browser.location.origin !== config?.webOrigin) throw invalid()
        if (popup) {
          const address = new URL(url)
          const reply = registrations.find(reg => reg.popupRedirectUri === address.origin + address.pathname)?.popupRedirectUri
          if (!reply) throw invalid()
          relayPublicOAuthPopupCode(reply, browser)
          return undefined
        }
        const completed = await client.completeRedirect(url)
        realm = registrations.find(reg => sameRealm(reg, completed.identity) && reg.clientId === completed.identity.clientId
          && reg.resource === completed.identity.resource)
        lastSubject = completed.identity.subject
        if (realm) client.enableSilentRenewal(realm.id)
        return completed.returnTo
      })()
      callback = {url, popup, result}
      const release = () => { if (callback?.result === result) callback = undefined }
      void result.then(release, release)
      return result
    },
    logout: (sso = false) => {
      callback = undefined
      lastSubject = undefined
      if (client) client.logout({sso})
      else for (const workspace of workspaces) authorization[workspace].context.invalidate()
    },
  }
}

const fetchCurrent: typeof fetch = (...args) => globalThis.fetch(...args)
export const workspaceOAuth = createWorkspaceAuth(runtimeOAuthConfig(import.meta.env.VITE_YUHENG_OAUTH_CONFIG), import.meta.env.BASE_URL, window, {
  fetch: fetchCurrent,
  replaceLocation: url => window.history.replaceState(window.history.state, '', url),
})
export const workspaceAuth = workspaceOAuth.authorization
export const tianshuConsoleLink = workspaceOAuth.tianshuConsoleLink

const invalidation = new Map<WorkspaceResource, Set<(status: 401 | 403) => void>>()
export const subscribeAuthorizationFailure = (resource: WorkspaceResource, listener: (status: 401 | 403) => void) => {
  const listeners = invalidation.get(resource) ?? new Set()
  invalidation.set(resource, listeners)
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

let tianquanSessionActive = false
export const setTianquanSessionActive = (active: boolean): void => {
  tianquanSessionActive = active
}
export const isTianquanSessionActive = (): boolean => tianquanSessionActive

function tianquanApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_BASE_PATH ?? import.meta.env.BASE_URL ?? '/').replace(/\/$/, '')
  return configured === '' || configured === '/' ? '' : configured
}

export const createWorkspaceTransport = (resource: WorkspaceResource, fetcher = fetchCurrent) => ({
  async request<T>(path: string, init?: RequestInit): Promise<T> {
    if (resource === 'yuheng' && tianquanSessionActive) {
      const token = readTianquanAccessToken()
      if (!token) {
        invalidation.get(resource)?.forEach(listener => listener(401))
        throw new ApiError('请先登录星垣工作台', 401, 'AUTHENTICATION_REQUIRED', {retryable: false})
      }
      const headers = new Headers(init?.headers)
      headers.set('Authorization', `Bearer ${token}`)
      if (!headers.has('Accept')) headers.set('Accept', 'application/json')
      const response = await fetcher(`${tianquanApiBaseUrl()}${path}`, {
        ...init,
        headers,
        credentials: 'same-origin',
      })
      if (!response.ok) {
        if (response.status === 401) {
          invalidation.get(resource)?.forEach(listener => listener(401))
        }
        throw new ApiError(
          `HTTP ${response.status}`,
          response.status,
          `HTTP_${response.status}`,
          {retryable: response.status === 429 || response.status >= 500},
        )
      }
      if (response.status === 204) {
        return undefined as T
      }
      const text = await response.text()
      return (text ? JSON.parse(text) : undefined) as T
    }
    const grant = workspaceAuth[resource]
    const authority = grant.authority()
    const fetchWithRecovery: typeof fetch = async (input, options) => {
      const response = await fetcher(input, options)
      if (response.status === 401 && grant.recoverUnauthorized) {
        const recovered = await grant.recoverUnauthorized(options?.signal ?? undefined)
        options?.signal?.throwIfAborted()
        if (recovered) {
          void response.body?.cancel()
          const retryHeaders = new Headers(options?.headers)
          retryHeaders.set('Authorization', grant.authority().authorizationHeader())
          return fetcher(input, {...options, headers: retryHeaders})
        }
      }
      return response
    }
    const transport = createHttpClient({baseUrl: authority.apiBaseUrl, authority, fetch: fetchWithRecovery,
      onAuthError: status => invalidation.get(resource)?.forEach(listener => listener(status))})
    return transport.request<T>(path, init)
  },
})
export const workspaceTransport = {yuheng: createWorkspaceTransport('yuheng'), yaoguang: createWorkspaceTransport('yaoguang'),
  'mcp-runtime': createWorkspaceTransport('mcp-runtime'), tianshu: createWorkspaceTransport('tianshu')}
