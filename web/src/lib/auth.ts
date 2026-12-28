/**
 * 管理员登录，与旧版 assets/js/auth.js 一致：PBKDF2-SHA256 对照 auth.json 里的哈希，
 * 状态存 sessionStorage。只在浏览器里判断，不能当作安全边界。
 */
const KEY = 'ss_admin_session'

export const isAdmin = () => { try { return sessionStorage.getItem(KEY) === '1' } catch { return false } }
export function setAdmin(v: boolean) {
  try { if (v) sessionStorage.setItem(KEY, '1'); else sessionStorage.removeItem(KEY) } catch { /* 隐私模式 */ }
  try { window.dispatchEvent(new Event('ss-admin-change')) } catch { /* 非浏览器环境 */ }
}

export async function verifyPassword(password: string): Promise<'ok' | 'wrong' | 'error'> {
  try {
    const cfg = await (await fetch('/assets/data/auth.json', { cache: 'no-cache' })).json()
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
    const salt = Uint8Array.from(atob(cfg.salt), c => c.charCodeAt(0))
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: cfg.iterations, hash: 'SHA-256' }, key, 256)
    return btoa(String.fromCharCode(...new Uint8Array(bits))) === cfg.hash ? 'ok' : 'wrong'
  } catch {
    return 'error'
  }
}
