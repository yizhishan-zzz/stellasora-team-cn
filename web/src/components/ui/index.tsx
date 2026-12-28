import fireIcon from '../../assets/elements/fire.webp'
import earthIcon from '../../assets/elements/earth.webp'
import lightIcon from '../../assets/elements/light.webp'
import darkIcon from '../../assets/elements/dark.webp'
import waterIcon from '../../assets/elements/water.webp'
import windIcon from '../../assets/elements/wind.webp'
import noneIcon from '../../assets/elements/none.webp'
import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { f, t } from '../../lib/i18n'
import { elementLabel } from '../../lib/game'

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')

const elementIcons: Record<string, string> = {
  fire: fireIcon,
  earth: earthIcon,
  light: lightIcon,
  dark: darkIcon,
  water: waterIcon,
  wind: windIcon,
  none: noneIcon,
}

export function ElIcon({ el, size = 16 }: { el?: string; size?: number }) {
  return <img src={elementIcons[el || 'none']} width={size} height={size} alt={elementLabel(el)} title={elementLabel(el)} loading="lazy" decoding="async" className="inline-block shrink-0" />
}

/** 稀有度统一使用线上旧版静态星图（已合并在 PNG 中的整组星星），不再用 SVG / ★ 字符渲染。 */
export function Stars({ n, className = 'h-4 w-auto sm:h-[1.15rem]' }: { n: number; className?: string }) {
  const count = Math.trunc(Number(n) || 0)
  if (count <= 0 || count > 5) return null
  return (
    <img src={`/assets/img/ui/star-${count}.png`} alt={f('{n}星', { n: count })} loading="lazy" decoding="async"
      className={cx('inline-block w-auto shrink-0 align-middle object-contain', className)} />
  )
}

/** 站内跳进来的就原路返回（保留筛选和滚动位置），直接打开的链接回到列表页 */
export function BackLink({ to, label }: { to: string; label: string }) {
  const inApp = useLocation().key !== 'default'
  const kind = to === '/characters' ? 'character' : to === '/patterns' ? 'pattern' : to === '/teams' ? 'team' : undefined
  return (
    <Link to={to} data-vt-back={inApp ? kind : undefined}
      className="inline-flex h-11 items-center gap-2 rounded-sm border border-ink/40 bg-panel px-4 text-[13px] font-semibold shadow-[0_3px_0_rgb(31_53_96/0.25)] hover:border-brand hover:text-brand active:translate-y-px sm:h-9">
      <span aria-hidden className="text-base leading-none">←</span>{t(inApp ? '返回' : label)}
    </Link>
  )
}

export function Section({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-8">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 border-b border-brand/45 pb-1.5">
        <h2 className="border-l-4 border-brand pl-2 leading-tight text-[15px] font-semibold">{title}</h2>
        {extra && <div className="text-xs text-dim">{extra}</div>}
      </div>
      {children}
    </section>
  )
}

export function PageHead({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="station-title mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-baseline gap-3">
        <h1 className="text-xl font-bold">{title}</h1>
        {note && <span className="text-xs text-dim tabular-nums">{note}</span>}
      </div>
      {children}
    </div>
  )
}

export interface Option { value: string; label: ReactNode; title?: string }

/** 一行筛选：分段按钮 */
export function FilterRow({ label, options, value, onChange }: { label: string; options: Option[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-start gap-2 border-b border-line px-3 py-1.5 last:border-b-0">
      <span className="w-12 shrink-0 py-2 text-[11px] whitespace-nowrap text-dim sm:w-16 sm:py-1 sm:text-xs">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1">
        {[{ value: '', label: t('全部') }, ...options].map(o => (
          <button
            key={o.value}
            type="button"
            title={o.title}
            aria-pressed={value === o.value}
            onClick={() => onChange(value === o.value ? '' : o.value)}
            className={cx('flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-sm px-2.5 text-xs whitespace-nowrap sm:h-6 sm:min-w-6 sm:px-2', value === o.value ? 'bg-brand font-semibold text-white' : 'hover:bg-sunk')}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}
export const FilterBox = ({ children }: { children: ReactNode }) => <div className="station-filters mb-5 rounded-xl border border-line bg-panel">{children}</div>

export function CopyButton({ text, label = '复制预设码' }: { text: string; label?: string }) {
  const [state, setState] = useState<'' | 'ok' | 'fail'>('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setState('ok')
    } catch {
      // 非安全上下文（http）下没有 clipboard API
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      setState(ok ? 'ok' : 'fail')
    }
    setTimeout(() => setState(''), 1600)
  }
  return (
    <button type="button" disabled={!text} onClick={copy} aria-live="polite"
      className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md border border-brand/35 bg-brand/10 px-3.5 text-[13px] font-medium text-accent enabled:hover:border-brand/55 enabled:hover:bg-brand/15 enabled:active:bg-brand/20 disabled:cursor-default disabled:border-line disabled:bg-sunk disabled:text-dim">
      {text && !state && (
        <svg aria-hidden="true" className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="8" y="8" width="13" height="13" rx="2" />
          <path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2" />
        </svg>
      )}
      {!text ? t('暂无预设码') : state === 'ok' ? `✓ ${t('已复制')}` : state === 'fail' ? t('复制失败') : t(label)}
    </button>
  )
}

export function Slider({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-3 py-1.5 text-xs">
      <span className="w-20 shrink-0 text-dim">{label}</span>
      <input type="range" min={1} max={max} value={value} onChange={e => onChange(Number(e.target.value))} className="max-w-xs flex-1" />
      <b className="w-14 tabular-nums">{value}<span className="font-normal text-dim"> / {max}</span></b>
    </label>
  )
}

export function Status({ error, onRetry }: { error?: string; onRetry?: () => void }) {
  return (
    <div className="py-24 text-center text-dim">
      {error ? <><p className="font-semibold text-ink">{t('数据加载失败')}</p><p className="mt-1 text-xs">{error}</p></> : `${t('加载中')}…`}
      {error && onRetry && <button type="button" className="mt-3 rounded bg-brand px-4 py-2 text-white" onClick={onRetry}>{t('重试')}</button>}
    </div>
  )
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-10 text-center text-dim">{children}</p>
