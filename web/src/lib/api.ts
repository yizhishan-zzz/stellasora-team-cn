import { t } from './i18n'
/** 站内管理 API 的公共请求工具。生产部署可设 ADMIN_API_TOKEN，本地 mock 无需令牌。 */
export const ADMIN_TOKEN_KEY = 'ss_admin_api_token'
export function getAdminToken(): string {
  try { return localStorage.getItem(ADMIN_TOKEN_KEY) ?? '' } catch { return '' }
}
export function setAdminToken(value: string) {
  try { if (value) localStorage.setItem(ADMIN_TOKEN_KEY, value); else localStorage.removeItem(ADMIN_TOKEN_KEY) } catch { /* 隐私模式 */ }
}
export function adminHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getAdminToken()
  return token ? { ...extra, 'X-Admin-Token': token } : extra
}
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  const token = getAdminToken()
  if (token) headers.set('X-Admin-Token', token)
  return fetch(input, { ...init, headers, credentials: 'same-origin' })
}
export async function readApiError(res: Response, fallback = '请求失败'): Promise<string> {
  try {
    const data = await res.json()
    if (data && typeof data.error === 'string' && data.error) return data.error
  } catch { /* ignore */ }
  return `${t(fallback)} (HTTP ${res.status})`
}
export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.name = 'ApiError'; this.status = status }
}
export function assertOk(res: Response, fallback?: string) {
  if (res.ok) return
  throw new ApiError(fallback ? `${t(fallback)} (HTTP ${res.status})` : `${t('请求失败')} (HTTP ${res.status})`, res.status)
}
