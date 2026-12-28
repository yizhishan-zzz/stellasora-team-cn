import { useEffect, useRef } from 'react'
import { t, tx } from '../../lib/i18n'
import { RichText } from '../ui/RichText'
import { potRarity } from '../../lib/game'
import type { Potential } from '../../lib/types'
import { FitText } from '../ui/FitText'
import { cx } from '../ui'

// 标记的描边色
const EDGE = { core: '#e0399f', rare: '#6a48d8', common: '#d17800' }

const MARKS: Record<string, { shape: string; dot?: string }> = {
  Round: { shape: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z' },
  Diamond: { shape: 'M12 2 19 12 12 22 5 12Z', dot: 'M12 8 15 12 12 16 9 12Z' },
  Triangle: { shape: 'M12 4 21 19.500H3Z' },
}

function Mark({ pot, className }: { pot: Potential; className: string }) {
  const m = pot.corner ? MARKS[pot.corner] : undefined
  if (!m) return null
  const edge = EDGE[potRarity(pot)]
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" strokeLinejoin="round" className={cx('absolute left-1/2 -translate-x-1/2 -translate-y-1/2', className)}>
      <path d={m.shape} stroke={edge} strokeWidth="4.600" fill={edge} />
      <path d={m.shape} stroke="#fff" strokeWidth="2.200" />
      {m.dot && <path d={m.dot} fill="#fff" />}
    </svg>
  )
}

const Icon = ({ pot, className }: { pot?: Potential; className: string }) =>
  pot?.icon ? <img src={'/' + pot.icon} alt={t(pot.name)} loading="lazy" decoding="async" className={cx('object-contain drop-shadow-[0_1px_2px_rgb(0_0_0/0.3)]', className)} /> : null

/** 方形图标 + 底图 */
export function PotIcon({ pot, className = 'size-16 rounded-lg' }: { pot?: Potential; className?: string }) {
  return (
    <span className={cx('pot-art relative block shrink-0 overflow-hidden', `pot-${potRarity(pot)}`, className)}>
      <Icon pot={pot} className="size-full p-[3%]" />
      {pot && <Mark pot={pot} className="top-[84%] w-[24%]" />}
    </span>
  )
}

interface EffectProps {
  pot: Potential
  params?: string[][]
  term: (v: unknown) => string
}

export function PotentialEffect({ pot, params, term, level }: EffectProps & { level: number }) {
  const pick = (list?: string[]) => {
    const value = list?.[Math.min(level, list.length) - 1]
    return value == null ? undefined : term(value)
  }
  // 「1%/2%/3%」序列依次对应数值型参数
  const numeric = (params ?? []).filter(a => a.length > 1 && /^[0-9.]+%?$/.test(a[0]))
  return <RichText text={tx(pot.desc)} value={n => pick(params?.[n - 1])} series={i => pick(numeric[i])} />
}

export function PotentialPreview({ pot, bonus, params, term, onClose }: EffectProps & { bonus: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} aria-label={t(pot.name)} onClose={onClose} onClick={() => dialog.current?.close()}
      className="m-auto max-h-[98dvh] w-[min(22rem,90vw,60dvh)] overflow-y-auto overscroll-contain bg-transparent backdrop:bg-slate-900/35 backdrop:backdrop-blur-sm">
      <div className="flex aspect-[5/7] flex-col overflow-hidden rounded-lg border-2 border-white bg-white text-center font-bold text-[#284574] shadow-[0_6px_0_#26365a66,0_12px_35px_#19274b55]">
        <div className={cx('pot-art relative aspect-[1.42] shrink-0 overflow-hidden', `pot-${potRarity(pot)}`)}>
          <Icon pot={pot} className="absolute top-[4%] left-[17%] aspect-square w-[66%]" />
          <Mark pot={pot} className="top-[78%] w-[14%]" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain border-x-2 border-b-2 border-[#ddd9fc] bg-linear-to-b from-white to-[#f6f7ff] px-4 pb-3">
          <h3 className="py-2 text-xl leading-tight wrap-anywhere">{t(pot.name)}</h3>
          <div className="bg-[#dce3e8] text-lg">{t('等级')} 1<span className="text-[#5077de]">+{bonus}</span></div>
          <div className="mt-2 flex min-h-16 flex-1 flex-col overflow-y-auto overscroll-contain">
            <p className="my-auto text-left text-base leading-relaxed wrap-anywhere whitespace-pre-line text-[#506489] [&_b]:text-[#e86c10] [&_span]:text-[#5279d8] [&_span]:underline">
              <PotentialEffect pot={pot} params={params} term={term} level={1 + bonus} />
            </p>
          </div>
        </div>
      </div>
      <button type="button" className="mt-5 w-full text-lg font-bold text-white drop-shadow-md [@media(max-height:480px)]:mt-2">{t('点击关闭')}</button>
    </dialog>
  )
}

export function PotCard({ pot, name, level }: { pot?: Potential; name: string; level: number }) {
  const rarity = potRarity(pot)
  const core = rarity === 'core'
  return (
    <div className={cx('pot-art relative aspect-[2/3] overflow-hidden rounded-lg bg-white shadow-[0_1px_4px_rgb(30_40_80/0.3)]', core && 'pot-full border-2 border-[#9d7bea]', `pot-${rarity}`)}>
      {!core && <div className="absolute inset-x-0 top-[68%] bottom-0 bg-white" />}
      <Icon pot={pot} className="absolute top-[3%] left-[-1%] aspect-square w-[102%]" />
      {pot && <Mark pot={pot} className="top-[62%] w-[20%]" />}
      <span className="absolute top-0 left-0 h-[12%] w-[36%] bg-white text-center text-sm leading-[1.3] font-bold text-[#2b3a5c] tabular-nums [clip-path:polygon(0_0,100%_0,82%_100%,0_100%)]">{level}</span>
      <span className={cx('absolute inset-x-0 bottom-0 flex h-[28%] items-center px-1 text-center leading-tight font-bold',
        core ? 'text-[#1c2650] [paint-order:stroke_fill] [-webkit-text-stroke:3.5px_#fff]' : 'text-[#1c2650]')}>
        <FitText text={t(name)} max={13} />
      </span>
    </div>
  )
}
