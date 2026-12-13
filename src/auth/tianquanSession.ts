import type {PermissionSnapshot} from '@stellar-enclosure/stellar-enclosure-web-shared/permissions'

export const TIANQUAN_SESSION_ISSUER = 'https://tianquan.stellar.internal/session'
export const TIANQUAN_TOKEN_KEY = 'stellar.tianquan.access_token'
export const TIANQUAN_YUHENG_PERMS = [
  'yuheng:applications:write',
  'yuheng:catalog:write',
  'yuheng:credentials:write',
  'yuheng:drafts:write',
  'yuheng:exposures:reopen',
  'yuheng:exposures:write',
  'yuheng:groups:write',
  'yuheng:llm:read',
  'yuheng:llm:write',
  'yuheng:mcp:approve',
  'yuheng:mcp:read',
  'yuheng:mcp:runtime:read',
  'yuheng:mcp:test',
  'yuheng:mcp:write',
  'yuheng:read',
  'yuheng:releases:write',
] as const

export function readTianquanAccessToken(): string | null {
  try {
    const direct = localStorage.getItem(TIANQUAN_TOKEN_KEY)
    if (direct) return direct
  } catch {
    // Ignore storage restrictions
  }
  try {
    if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      return window.parent.localStorage.getItem(TIANQUAN_TOKEN_KEY)
    }
  } catch {
    // Ignore cross-origin parent restrictions
  }
  return null
}

export function isTianquanSessionSnapshot(snapshot?: PermissionSnapshot | null): boolean {
  return snapshot?.issuer === TIANQUAN_SESSION_ISSUER
}
