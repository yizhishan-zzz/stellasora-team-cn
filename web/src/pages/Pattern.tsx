import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useData } from '../lib/data'
import { f, t, tx } from '../lib/i18n'
import { NOTES, elementLabel, noteKey, translateTerm } from '../lib/game'
import type { DataFiles, ElementKey, Harmony, Pattern as P } from '../lib/types'
import { RichText } from '../components/ui/RichText'
import { PatternStat } from '../components/pattern/PatternStat'
import { DiscTier } from '../components/pattern/DiscTier'
import { BackLink, Empty, ElIcon, Slider, Stars, Status } from '../components/ui'
import { NotFound } from './NotFound'

const effectColors: Record<ElementKey | 'none', string> = {
  fire: '#e88167', wind: '#46c1af', earth: '#728ce6', water: '#66abe6',
  light: '#80be61', dark: '#aa79da', none: '#aa79da',
}

export function Pattern() {
  const id = useSearchParams()[0].get('id')
  const { data, error } = useData(['patterns', 'disc-skills', 'dict'], [], 'texts')
  if (!data) return <Status error={error} />
  const p = data.patterns.patterns.find(x => x.id === id)
  if (!p) return <NotFound />
  return <Detail key={p.id} p={p} ds={data['disc-skills'][p.id] ?? {}} dict={data.dict} />
}

function Notes({ row, required = false }: { row?: Record<string, number>; required?: boolean }) {
  const entries = Object.entries(row ?? {})
  if (!entries.length) return <span className="text-xs text-dim">{t('无音符需求')}</span>
  return (
    <div className={required ? 'space-y-1 rounded bg-[#f2f5f7] p-2 font-semibold dark:bg-sunk' : 'flex flex-wrap justify-end gap-x-2'}>
      {required && <h4>{t('解锁条件')}</h4>}
      {entries.map(([n, c]) => {
        const k = noteKey(n)
        const label = t(NOTES[k] ?? n)
        return (
          <div key={n} className={required ? 'flex items-center gap-2 rounded bg-panel px-2 py-1' : 'flex items-center'} title={label}>
            <img src={`/assets/img/ui/note-${k}.png`} alt={required ? '' : label} loading="lazy" decoding="async" className="size-7" />
            {required && <span className="flex-1">{label}</span>}
            <span className="shrink-0 tabular-nums">{required ? f('Lv.{n}以上', { n: c }) : `×${c}`}</span>
          </div>
        )
      })}
    </div>
  )
}

function EffectSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="relative mb-2 flex min-h-9 w-[296px] max-w-full items-center rounded-xs bg-[#16c4cf] pr-4 pl-8 text-xl font-bold text-white [clip-path:polygon(0_0,100%_0,calc(100%-7px)_100%,0_100%)]">
        <svg aria-hidden="true" className="absolute inset-y-0 left-0 h-full w-7" viewBox="0 0 28 36">
          <path fill="#059eaf" opacity=".55" d="M0 0H27L12 36H0Z" />
          <path fill="#029eb4" opacity=".45" d="M0 0H9L24 36H0Z" />
        </svg>
        {title}
      </h2>
      {children}
    </section>
  )
}

function Effect({ icon, color, name, buffs, control, children }: {
  icon?: string; color: string; name?: string; buffs?: string[]; control: ReactNode; children: ReactNode
}) {
  return (
    <article className="min-w-0 space-y-2 rounded-md border border-line bg-panel p-3">
      <header className="flex flex-wrap items-center gap-2">
        {icon && (
          <span className="pattern-effect-icon relative grid size-14 shrink-0 place-items-center rounded-sm" style={{ backgroundColor: color }}>
            <img src={'/' + icon} alt="" loading="lazy" decoding="async" className="relative w-[106%] max-w-none drop-shadow-[0_0_1px_#182442cc]" />
          </span>
        )}
        <h3 className="min-w-20 flex-1 text-base font-bold [overflow-wrap:anywhere] sm:text-lg">{t(name)}</h3>
        <div className="ml-auto">{control}</div>
      </header>
      {children}
      {!!buffs?.length && <div className="flex flex-wrap gap-1">{buffs.map(b => <img key={b} src={'/' + b} alt="" loading="lazy" decoding="async" className="size-6" />)}</div>}
    </article>
  )
}

/** 模板里的 {N} 对应逗号分隔的当级参数 */
function Desc({ tpl, values }: { tpl?: string; values?: string }) {
  const list = (values ?? '').split(',')
  return <p className="rounded bg-[#f2f5f7] p-3 text-[15px] leading-relaxed font-medium whitespace-pre-line dark:bg-sunk"><RichText text={tx(tpl ?? '').replace(/。 +/g, '。\n')} value={n => list[n - 1]} /></p>
}

function HarmonyCard({ h, color, max }: { h: Harmony; color: string; max: number }) {
  const [lv, setLv] = useState(1)
  return (
    <Effect icon={h.skillImg} color={color} name={h.name} buffs={h.buffs} control={
      <div role="group" aria-label={t('协奏等级')} className="flex items-center font-bold text-[#365da8] dark:text-ink">
        <button type="button" aria-label={t('上一级')} disabled={lv <= 1} onClick={() => setLv(lv - 1)} className="size-8 disabled:opacity-25">◀</button>
        <span className="rounded-full bg-sunk px-2 py-1 tabular-nums" aria-live="polite">Lv.{lv}</span>
        <button type="button" aria-label={t('下一级')} disabled={lv >= (h.params?.length || h.levels?.length || max)} onClick={() => setLv(lv + 1)} className="size-8 disabled:opacity-25">▶</button>
      </div>
    }>
      <Desc tpl={h.tpl} values={h.params?.[lv - 1] ?? h.params?.[0]} />
      <Notes required row={h.levels?.[Math.min(lv, h.levels.length) - 1]} />
    </Effect>
  )
}

function Detail({ p, ds, dict }: { p: P; ds: DataFiles['disc-skills'][string]; dict: Record<string, string> }) {
  const [lv, setLv] = useState(1)
  const [tier, setTier] = useState(1)
  const color = effectColors[p.element as ElementKey] ?? effectColors.none
  const stat = ds.stat ?? []
  const noteRows = ds.supportNote ?? []
  const tierMax = p.maxLevel || p.melody?.params?.length || 5
  const row = stat[Math.min(lv, stat.length) - 1] ?? []
  // 阶数加成只加攻击：dupe[0] 对应 2 阶
  const bonus = tier < 2 ? 0 : p.melody?.dupe?.[Math.min(tier - 2, p.melody.dupe.length - 1)] ?? 0
  const harmony = p.harmony ?? []
  return (
    <>
      <BackLink to="/patterns" label="返回秘纹图鉴" />
      <div className="mt-2 flex flex-wrap items-start gap-4">
        {p.portrait && <img data-vt-detail-media="pattern" src={'/' + p.portrait} alt={t(p.name)} loading="eager" decoding="async" fetchPriority="high" className="size-40 rounded border border-line bg-panel object-cover sm:size-52" />}
        <div data-vt-detail-copy="pattern" className="min-w-60 flex-1">
          <h1 className="text-2xl font-bold">{t(p.name)}</h1>
          <dl className="mt-3 grid max-w-md grid-cols-[6rem_1fr] border-t border-line [&>*]:border-b [&>*]:border-line [&>*]:py-1.5 [&>dt]:text-dim">
            <dt>{t('品质')}</dt><dd><Stars n={p.rarity} /></dd>
            <dt>{t('属性')}</dt><dd className="flex items-center gap-1.5"><ElIcon el={p.element} />{elementLabel(p.element)}</dd>
            {!!p.funcs?.length && <><dt>{t('功能')}</dt><dd>{p.funcs.map(x => t(x)).join('、')}</dd></>}
          </dl>
        </div>
        {p.melody?.name && (
          <div className="w-full max-w-md space-y-1 self-center [&_input]:min-w-0">
            <Slider label={t('秘纹等级')} value={lv} max={stat.length || 90} onChange={setLv} />
            <Slider label={t('秘纹阶数')} value={tier} max={tierMax} onChange={setTier} />
            <dl className="grid gap-1.5 py-1">
              {ds.statKeys?.map((k, i) => row[i] != null && row[i] !== '' && (
                <PatternStat key={k} stat={k} dict={dict} value={k === 'ATK' && bonus ? Number(row[i]) + bonus : translateTerm(row[i], dict)} />
              ))}
            </dl>
            {noteRows.length > 0 && (
              <div className="flex min-h-8 items-center justify-between gap-1 rounded-2xl border border-[#06babc] bg-white pr-3 pl-2 text-sm font-bold text-[#23427e] sm:min-h-9 sm:text-base">
                <span>{t('副位初始音符')}</span>
                <Notes row={noteRows[Math.min(Math.floor(lv / 10), noteRows.length - 1)]} />
              </div>
            )}
          </div>
        )}
      </div>

      <EffectSection title={t('主效果')}>
        {!p.melody?.name ? <Empty>{t('暂无数据')}</Empty> : (
          <Effect icon={p.melody.skillImg} color={color} name={p.melody.name} buffs={p.melody.buffs}
            control={<DiscTier rarity={p.rarity} tier={tier} />}>
            <Desc tpl={p.melody.tpl} values={p.melody.params?.[tier - 1]} />
          </Effect>
        )}
      </EffectSection>

      {/* 3 星秘纹本来就没有协奏效果 */}
      {(harmony.length > 0 || p.rarity > 3) && (
        <EffectSection title={t('协奏效果')}>
          {!harmony.length ? <Empty>{t('暂无数据')}</Empty> : <div className="grid items-start gap-3 lg:grid-cols-2">{harmony.map((h, i) => <HarmonyCard key={i} h={h} color={color} max={tierMax} />)}</div>}
        </EffectSection>
      )}
    </>
  )
}
