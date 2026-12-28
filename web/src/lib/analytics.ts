import { isAdmin } from './auth'
const QUEUE = 'ss_stats_q'
const SENT = 'ss_stats_sent'
const LOCAL = 'ss_stats_local'
const GAP = 12 * 3600_000

const day = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) || '{}') || {} } catch { return {} } }

function record(cat: string, id: string, view: boolean) {
  if (isAdmin()) return
  try {
    const q = read(QUEUE)
    const d = (q[day()] ??= { pv: 0, clk: 0, page: {}, items: {} })
    d.page ??= {}; d.items ??= {}
    if (view) { d.pv++; d.page[id] = (d.page[id] || 0) + 1 }
    else { d.clk++; d.items[`${cat}:${id}`] = (d.items[`${cat}:${id}`] || 0) + 1 }
    for (const k of Object.keys(q).sort().slice(0, -14)) delete q[k]
    localStorage.setItem(QUEUE, JSON.stringify(q))

    const s = read(LOCAL)
    s.days ??= {}; s.items ??= {}; s.page ??= {}
    s.days[day()] ??= { pv: 0, clk: 0 }
    s.days[day()][view ? 'pv' : 'clk']++
    if (cat === 'page') s.page[id] = (s.page[id] || 0) + 1
    else s.items[`${cat}:${id}`] = (s.items[`${cat}:${id}`] || 0) + 1
    localStorage.setItem(LOCAL, JSON.stringify(s))
  } catch { /* 存储不可用就不统计 */ }
}

function flush(beacon: boolean) {
  try {
    if (isAdmin()) return localStorage.removeItem(QUEUE)
    const last = Number(localStorage.getItem(SENT)) || 0
    const days = read(QUEUE)
    if ((last && Date.now() - last < GAP) || !Object.keys(days).length) return
    const body = JSON.stringify({ v: 2, days })
    if (beacon) {
      if (!navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }))) return
    } else {
      fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {})
    }
    localStorage.setItem(SENT, String(Date.now()))
    localStorage.removeItem(QUEUE)
  } catch { /* 忽略 */ }
}

const PAGES: Record<string, string> = { '/': 'home' }
export function trackView(pathname: string) {
  record('page', PAGES[pathname] ?? pathname.slice(1), true)
}

export function startAnalytics() {
  document.addEventListener('click', e => {
    const href = (e.target as Element).closest?.('a[href]')?.getAttribute('href')
    if (!href?.startsWith('/')) return
    const url = new URL(href, location.origin)
    const kind = url.pathname.slice(1)
    const id = url.searchParams.get('id')
    if (id && ['character', 'pattern', 'team'].includes(kind)) record(kind, id, false)
    else if (['', 'teams', 'characters', 'patterns', 'updates'].includes(kind)) record('nav', kind || 'home', false)
  }, true)
  setTimeout(() => flush(false))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush(true))
  window.addEventListener('pagehide', () => flush(true))
}
