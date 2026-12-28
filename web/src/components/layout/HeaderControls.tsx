import { useEffect, useRef, useState } from 'react'
import { LANGUAGES, chooseLanguage, lang, t, type Lang } from '../../lib/i18n'
import { cx } from '../ui'

const SHORT: Record<Lang, string> = { 'zh-CN': '中', en: 'EN', ja: '日' }
const button = 'flex h-11 items-center justify-center gap-1 rounded-full text-dim transition-colors hover:bg-sunk hover:text-ink sm:h-8'

const Icon = ({ d, className = 'size-4' }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
    <path d={d} />
  </svg>
)
const GLOBE = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9S14.500 18.500 12 21c-2.500-2.500-3.800-5.500-3.800-9S9.500 5.500 12 3Z'
const SUN = 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400'
const MOON = 'M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500Z'

function LanguageMenu() {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t('语言')} className={cx(button, 'px-2.5 text-xs font-medium', open && 'bg-sunk text-ink')}>
        <Icon d={GLOBE} />{SHORT[lang]}
      </button>
      {open && (
        <ul className="absolute top-full right-0 z-30 mt-1.5 w-36 rounded-xl border border-line bg-panel p-1 shadow-lg">
          {(Object.entries(LANGUAGES) as [Lang, string][]).map(([v, label]) => (
            <li key={v}>
              <button type="button" lang={v} aria-current={v === lang} onClick={() => { setOpen(false); chooseLanguage(v) }}
                className={cx('flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[13px] hover:bg-sunk', v === lang && 'font-semibold text-accent')}>
                {label}
                {v === lang && <Icon d="m5 12.500 4.500 4.500L19 7.500" className="size-3.5" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  function toggle() {
    document.documentElement.classList.toggle('dark', !dark)
    try { localStorage.setItem('ss_theme', !dark ? 'dark' : 'light') } catch { /* 隐私模式 */ }
    setDark(!dark)
  }
  const label = t(dark ? '浅色' : '深色')
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label} className={cx(button, 'w-11 sm:w-8')}>
      <Icon d={dark ? SUN : MOON} />
    </button>
  )
}

export function HeaderControls() {
  return (
    <div className="ml-auto flex items-center gap-1">
      <LanguageMenu />
      <ThemeToggle />
    </div>
  )
}
