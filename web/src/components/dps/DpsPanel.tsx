import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router'
import { lang, t } from '../../lib/i18n'
import type { DamageType, DpsSummary, Team } from '../../lib/types'
import { Section, Status } from '../ui'

const FullCalculator = lazy(() => import('./DpsCalculator'))
const LivePreview = lazy(() => import('./DpsPreview'))
export const damageLabels: Record<DamageType, string> = { normal: '普攻', skill: '技能', ult: '绝招', mark: '印记', minion: '召唤物' }
const num = new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 2 })
export const amount = (v: number) => num.format(Math.round(v))

export function DpsTotals({ result, calibration, training }: { result: Pick<DpsSummary, 'dps' | 'dmg60' | 'dmg180'>; calibration: number; training?: boolean }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1fr_1fr]">
        {([['综合参考 DPS', result.dps], ['1 分钟伤害期望', result.dmg60], ['3 分钟伤害期望', result.dmg180]] as const).map(([label, v], i) => (
          <div key={label} className={i ? 'rounded border border-line bg-panel px-3 py-2' : 'col-span-2 rounded border border-brand bg-brand px-3 py-2 text-white sm:col-span-1'}>
            <div className="text-xs opacity-90">{t(label)}</div>
            <div className="text-lg font-bold tabular-nums min-[360px]:text-2xl" title={Math.round(v).toLocaleString(lang)}>{amount(v)}</div>
          </div>
        ))}
      </div>
      {training ? <p className="my-2 text-xs text-dim">{t('稳态估算，不含社区校准和起步折减。')}</p> :
        <p className="my-2 text-xs text-dim">{t('倍率推算 DPS')} {amount(result.dps / calibration)} × {t('社区校准')} {calibration.toFixed(2)}</p>}
    </>
  )
}

function Preview({ team }: { team: Team }) {
  return <Suspense fallback={<Status />}><LivePreview team={team} /></Suspense>
}

export function DpsPanel({ team }: { team: Team }) {
  const [open, setOpen] = useState(false)
  const [training, setTraining] = useState(false)
  return (
    <Section title={t('DPS 估算（理论推测）')} extra={t(open ? '调整仅保存在本机' : '当前计算参数')}>
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        {['配队估算', '训练木桩'].map((name, i) => (
          <button key={name} type="button" aria-pressed={training === Boolean(i)}
            className="rounded border border-line px-3 py-1.5 aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white"
            onClick={() => { setTraining(i === 1); setOpen(true) }}>{t(name)}</button>
        ))}
      </div>
      {open ? <Suspense fallback={<Status />}><FullCalculator team={team} training={training} /></Suspense> : <Preview team={team} />}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {!open && <button type="button" className="rounded bg-brand px-3 py-2 font-semibold text-white" onClick={() => setOpen(true)}>{t('调整参数与查看伤害明细')}</button>}
        <Link className="text-accent underline" to="/dps-report">{t('DPS 总览')}</Link>
      </div>
      {!training && <p className="mt-2 text-xs leading-relaxed text-dim">{t('社区校准是对部分队伍的近似修正，仅供比较，实际伤害以游戏为准。')}</p>}
    </Section>
  )
}
