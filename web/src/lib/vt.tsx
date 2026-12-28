import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { preloadData } from './data'

/**
 * 线上原生站同款的显式转场（WAAPI FLIP + 临时 CSS 类），保证真实可见：
 * - 点击任意旅人 / 秘纹 / 配队卡片：卡片文字淡出、图片放大浮起 → 新详情图片从原卡片位置飞入。
 * - 点击返回 / 系统返回：详情图缩小淡出、信息文字下移 → 列表目标卡片图片从详情位置飞回、文字淡入。
 * - 页头/模块切换：旧页头与 main 向下渐隐，新页头与 main 上浮渐入。
 * 数据在 hover/focus 和点击时预热，动画开始后只等很短的离场时间，不会阻塞加载。
 */
const PENDING_KEY = 'ss_vt_pending_v2'
const MODULE_KEY = 'ss_vt_module_v2'
const DURATION = { leave: 170, fly: 470, module: 360 }
const CLASSES = ['vt-leave', 'vt-leave-text', 'vt-leave-img', 'vt-target', 'vt-back-in', 'vt-module-leave', 'vt-module-enter', 'vt-header-leave', 'vt-header-enter', 'vt-detail-enter']
const ROUTES: Record<string, [string[], string[], 'names' | 'texts']> = {
  '/': [['characters', 'patterns', 'preset-teams', 'potential-cfg'], ['updates', 'char-meta'], 'names'],
  '/characters': [['characters'], ['char-meta'], 'names'],
  '/character': [['characters', 'character-skills', 'character-stats', 'potential-levels', 'dict'], ['char-meta', 'char-builds', 'emblems', 'char-emblems'], 'texts'],
  '/patterns': [['patterns'], [], 'names'],
  '/pattern': [['patterns', 'disc-skills', 'dict'], [], 'texts'],
  '/teams': [['characters', 'patterns', 'preset-teams', 'potential-cfg'], [], 'names'],
  '/dps-report': [['characters', 'patterns', 'preset-teams', 'potential-cfg'], [], 'names'],
  '/team': [['characters', 'patterns', 'preset-teams', 'potential-cfg'], [], 'names'],
  '/updates': [['updates'], [], 'names'],
  '/stats': [['characters', 'patterns'], ['preset-teams'], 'names'],
  '/thanks': [['thanks'], [], 'names'],
}
type Kind = 'character' | 'pattern' | 'team'
interface Rect { x: number; y: number; w: number; h: number }
interface CardPending { dir: 'forward' | 'back'; kind: Kind; id: string; rect: Rect; scrollY?: number; t: number }

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
function attrEscape(value: string) { return value.replace(/["\\]/g, '\\$&') }
function rectOf(el: Element | null): Rect | null {
  if (!el) return null
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null
}
async function waitForElement(find: () => Element | null, timeout = 2400): Promise<Element | null> {
  const start = performance.now()
  while (performance.now() - start < timeout) {
    const el = find()
    if (el) return el
    await nextFrame()
  }
  return null
}
function readJson<T>(key: string): T | null {
  try { const raw = sessionStorage.getItem(key); return raw ? JSON.parse(raw) as T : null } catch { return null }
}
function storeJson(key: string, value: unknown) { try { sessionStorage.setItem(key, JSON.stringify(value)) } catch { /* ignore */ } }
function takeJson<T>(key: string): T | null { const v = readJson<T>(key); try { sessionStorage.removeItem(key) } catch { /* ignore */ } return v }

/** 清理全部临时离场/入场类，防 bfcache/异常/返回后文字一直隐藏。 */
export function vtClearLeaveState() {
  if (typeof document === 'undefined') return
  for (const cls of CLASSES) document.querySelectorAll('.' + cls).forEach(el => el.classList.remove(cls))
  document.documentElement.classList.remove('vt-going-back')
}

async function prepareRoute(pathname: string) {
  const spec = ROUTES[pathname]
  if (!spec) return
  try { await preloadData(spec[0] as any, spec[1] as any, spec[2] || 'names') }
  catch (error) { console.warn('转场数据预热失败，不影响普通导航', { pathname, error }) }
}

function animateFly(img: Element | null, from: Rect | null, duration = DURATION.fly): Promise<void> {
  if (reducedMotion()) return Promise.resolve()
  if (!img || !from || typeof (img as HTMLElement).animate !== 'function') return Promise.resolve()
  const to = img.getBoundingClientRect()
  if (!to.width || !to.height) return Promise.resolve()
  const dx = from.x - to.left, dy = from.y - to.top
  const sx = from.w / to.width, sy = from.h / to.height
  try {
    const anim = (img as HTMLElement).animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.86, transformOrigin: '0 0' },
      { transform: 'translate(0, 0) scale(1, 1)', opacity: 1, transformOrigin: '0 0' },
    ], { duration, easing: 'cubic-bezier(.2,.8,.2,1)' })
    return anim.finished ? anim.finished.then(() => undefined).catch(() => undefined) : Promise.resolve()
  } catch { return Promise.resolve() }
}
function animateIn(el: Element | null, duration = 300, delay = 0, distance = 10) {
  if (reducedMotion()) return
  if (!el || typeof (el as HTMLElement).animate !== 'function') return
  try {
    const anim = (el as HTMLElement).animate([
      { opacity: 0, transform: `translateY(${distance}px)` },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration, delay, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' })
    anim.finished?.catch(() => {})
  } catch { /* ignore */ }
}
function animateHeaderLeave() { document.querySelector('header.station-head')?.classList.add('vt-header-leave') }
function restartClass(el: Element | null, cls: string) {
  if (!el) return
  el.classList.remove(cls)
  void (el as HTMLElement).offsetWidth
  el.classList.add(cls)
}
function animateHeaderEnter() { restartClass(document.querySelector('header.station-head'), 'vt-header-enter') }

function cardSelector(kind: Kind, id: string) { return `[data-vt-card][data-vt-kind="${kind}"][data-vt-id="${attrEscape(id)}"]` }
function detailSelector(kind: Kind) { return `[data-vt-detail-media="${kind}"]` }

export function useRouteTransitions() {
  const navigate = useNavigate()
  const location = useLocation()
  const navRef = useRef(navigate); navRef.current = navigate
  const locRef = useRef(location); locRef.current = location
  const busy = useRef(false)
  const internalBack = useRef(false)
  const warmTimer = useRef<number | undefined>(undefined)

  // 到达新路由：消费 pending，播放飞入/飞回/页头与模块渐入。
  useEffect(() => {
    let cancelled = false
    const pending = takeJson<CardPending>(PENDING_KEY)
    const moduleRecord = takeJson<{ t: number }>(MODULE_KEY)
    const now = Date.now()
    busy.current = false

    const runArrival = async () => {
      vtClearLeaveState()
      if (pending && now - pending.t <= 10000) {
        busy.current = true
        try {
          if (pending.dir === 'forward') {
            const img = await waitForElement(() => document.querySelector(detailSelector(pending.kind)))
            if (cancelled) return
              animateHeaderEnter()
              restartClass(document.querySelector('main.station-main'), 'vt-detail-enter')
            const info = document.querySelector(`[data-vt-detail-copy="${pending.kind}"]`)
            animateIn(info, 310, 140, 10)
            await animateFly(img, pending.rect)
          } else {
            const card = await waitForElement(() => document.querySelector(cardSelector(pending.kind, pending.id)))
            if (cancelled) return
            if (typeof pending.scrollY === 'number') {
              window.scrollTo(0, pending.scrollY)
              await nextFrame()
            }
            animateHeaderEnter()
            if (card) {
              card.classList.add('vt-target', 'vt-back-in')
              const img = card.querySelector('[data-vt-media]')
              animateIn(card.querySelector('[data-vt-copy]'), 280, 120, 6)
              await animateFly(img, pending.rect)
              card.classList.remove('vt-target', 'vt-back-in')
            }
          }
        } finally {
          if (!cancelled) {
            vtClearLeaveState()
            busy.current = false
          }
        }
        return
      }
      if (moduleRecord && now - moduleRecord.t <= 4000) {
        busy.current = true
        const main = document.querySelector('main.station-main')
        const header = document.querySelector('header.station-head')
        animateHeaderEnter()
        restartClass(main, 'vt-module-enter')
        await sleep(620)
        main?.classList.remove('vt-module-enter')
        header?.classList.remove('vt-header-enter')
        busy.current = false
        return
      }
      vtClearLeaveState()
    }
    void runArrival()
    return () => { cancelled = true; window.clearTimeout(warmTimer.current) }
  }, [location.key])

  useEffect(() => {
    function kindOf(pathname: string): Kind | null {
      return pathname === '/character' ? 'character' : pathname === '/pattern' ? 'pattern' : pathname === '/team' ? 'team' : null
    }
    async function warm(url: URL) {
      if (url.origin !== window.location.origin) return
      const here = locRef.current
      if (url.pathname === here.pathname && url.search === here.search) return
      await prepareRoute(url.pathname)
    }
    async function runCard(opts: { to: string | number; kind: Kind; id: string; dir: 'forward' | 'back'; card?: HTMLElement | null; targetPath: string }) {
      if (busy.current) return
      busy.current = true
      if (reducedMotion()) { busy.current = false; navRef.current(opts.to as any); return }
      const here = locRef.current
      try {
        if (opts.dir === 'forward') {
          const sourceImg = opts.card?.querySelector('[data-vt-media]') || null
          const rect = rectOf(sourceImg)
          if (!rect || !opts.card) { busy.current = false; navRef.current(opts.to as any); return }
          const pending: CardPending = { dir: 'forward', kind: opts.kind, id: opts.id, rect, scrollY: window.scrollY, t: Date.now() }
          storeJson(PENDING_KEY, pending)
          vtClearLeaveState()
          opts.card.classList.add('vt-leave')
          animateHeaderLeave()
          // 离场动画与目标路由数据预热并行，点击立即有反馈，也不会被网络耗时拉长等待。
          const prefetch = prepareRoute(opts.targetPath)
          await sleep(DURATION.leave); await prefetch
          navRef.current(opts.to as any)
        } else {
          const img = document.querySelector(detailSelector(opts.kind))
          const rect = rectOf(img)
          if (!img || !rect) { busy.current = false; internalBack.current = true; navRef.current(-1); return }
          const pending: CardPending = { dir: 'back', kind: opts.kind, id: opts.id, rect, t: Date.now() }
          storeJson(PENDING_KEY, pending)
          vtClearLeaveState()
          document.documentElement.classList.add('vt-going-back')
          img.classList.add('vt-leave-img')
          document.querySelector(`[data-vt-detail-copy="${opts.kind}"]`)?.classList.add('vt-leave-text')
          animateHeaderLeave()
          const prefetch = prepareRoute(opts.targetPath)
          await sleep(DURATION.leave); await prefetch
          internalBack.current = true
          navRef.current(-1)
        }
      } catch (error) {
        console.warn('卡片飞入/飞出失败，执行普通导航', error)
        vtClearLeaveState(); busy.current = false; navRef.current(opts.to as any)
      }
      void here
    }

    async function runModule(url: URL) {
      if (busy.current) return
      busy.current = true
      if (reducedMotion()) { busy.current = false; navRef.current(url.pathname + url.search + url.hash); return }
      try {
        vtClearLeaveState()
        storeJson(MODULE_KEY, { t: Date.now() })
        const main = document.querySelector('main.station-main')
        main?.classList.add('vt-module-leave')
        animateHeaderLeave()
        const prefetch = prepareRoute(url.pathname)
        await sleep(DURATION.module); await prefetch
        navRef.current(url.pathname + url.search + url.hash)
      } catch (error) {
        console.warn('模块转场失败，执行普通导航', error)
        vtClearLeaveState(); busy.current = false; navRef.current(url.pathname + url.search + url.hash)
      }
    }

    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = event.target as Element | null
      const a = target?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.hasAttribute('download') || a.dataset.noVt !== undefined) return
      if (a.target && a.target !== '_self') return
      const href = a.getAttribute('href') || ''
      if (!href || href.startsWith('#') || /^(mailto:|tel:|javascript:)/i.test(href)) return
      let url: URL
      try { url = new URL(a.href, window.location.href) } catch { return }
      if (url.origin !== window.location.origin) return
      const here = locRef.current
      if (url.pathname === here.pathname && url.search === here.search && !a.dataset.vtBack) return
      // 转场进行中不吞掉点击：交回 React Router 普通导航，避免快速切换页面时“点了没反应”。
      if (busy.current) return

      const backKind = a.dataset.vtBack as Kind | undefined
      if (backKind) {
        const id = new URLSearchParams(here.search).get('id')
        if (id) {
          event.preventDefault(); event.stopPropagation()
          void runCard({ to: -1, kind: backKind, id, dir: 'back', targetPath: url.pathname })
          return
        }
      }
      const kind = kindOf(url.pathname)
      const id = kind ? url.searchParams.get('id') : null
      if (kind && id) {
        let card = a.closest('[data-vt-card]') as HTMLElement | null
        if (!card) {
          const host = a.closest('li')
          const inner = host?.querySelector('[data-vt-card]') as HTMLElement | null
          if (inner && inner.dataset.vtId === id && inner.dataset.vtKind === kind) card = inner
        }
        if (card) {
          event.preventDefault(); event.stopPropagation()
          void runCard({ to: url.pathname + url.search, kind, id: decodeURIComponent(id), dir: 'forward', card, targetPath: url.pathname })
          return
        }
      }
      event.preventDefault(); event.stopPropagation()
      void runModule(url)
    }

    // 系统返回 / 鼠标侧键：popstate 在 React Router 重绘前捕获旧详情图坐标，新列表到达后飞回。
    function onPopState() {
      if (internalBack.current) { internalBack.current = false; return }
      if (reducedMotion()) return
      const here = locRef.current
      const kind = kindOf(here.pathname)
      const id = kind ? new URLSearchParams(here.search).get('id') : null
      if (!kind || !id) return
      const rect = rectOf(document.querySelector(detailSelector(kind)))
      if (rect) {
        busy.current = true
        storeJson(PENDING_KEY, { dir: 'back', kind, id, rect, t: Date.now() } satisfies CardPending)
      }
    }
    function onWarm(event: Event) {
      const target = event.target as Element | null
      const a = target?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return
      let url: URL
      try { url = new URL(a.href, window.location.href) } catch { return }
      if (url.origin !== window.location.origin) return
      window.clearTimeout(warmTimer.current)
      warmTimer.current = window.setTimeout(() => { void warm(url) }, 40)
    }
    document.addEventListener('click', onClick, true)
    document.addEventListener('pointerover', onWarm, { capture: true, passive: true })
    document.addEventListener('focusin', onWarm, true)
    window.addEventListener('popstate', onPopState, true)
    const onShow = () => vtClearLeaveState()
    window.addEventListener('pageshow', onShow)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('pointerover', onWarm, true)
      document.removeEventListener('focusin', onWarm, true)
      window.removeEventListener('popstate', onPopState, true)
      window.removeEventListener('pageshow', onShow)
      window.clearTimeout(warmTimer.current)
      busy.current = false
      vtClearLeaveState()
    }
  }, [])
}
