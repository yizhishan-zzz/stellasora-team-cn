import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { PieChart } from 'echarts/charts'
import { TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { DpsResult, DpsRow } from '../../lib/dps'
import { DAMAGE_TYPES } from '../../lib/types'
import { f, lang, t } from '../../lib/i18n'
import { amount, damageLabels } from './DpsPanel'

const colors = { normal: '#4396dd', skill: '#0ba69c', ult: '#955cdb', mark: '#e39525', minion: '#e2648c' }
echarts.use([PieChart, TooltipComponent, CanvasRenderer])
const percent = (n: number) => `${(n * 100).toFixed(1)}%`
const ratio = (n: number) => `×${(Number(n) || 0).toFixed(3)}`

function DamageRing({ row }: { row: DpsRow }) {
  const box = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!box.current || !row.dps) return
    let chart: ReturnType<typeof echarts.init> | undefined
    const css = getComputedStyle(document.documentElement)
    const dark = document.documentElement.classList.contains('dark')
    const draw = () => {
      chart?.dispose()
      chart = echarts.init(box.current!, dark ? 'dark' : undefined)
      const data = DAMAGE_TYPES.filter(k => row.parts[k] > 0).map(k => ({ name: t(damageLabels[k]), value: Math.round(row.parts[k]), itemStyle: { color: colors[k] } }))
      chart.setOption({
        backgroundColor: 'transparent',
        animationDuration: 450,
        textStyle: { fontFamily: css.getPropertyValue('--font-sans') || undefined, color: css.getPropertyValue('--ink').trim() || undefined },
        tooltip: {
          trigger: 'item',
          confine: true,
          backgroundColor: css.getPropertyValue('--panel').trim() || undefined,
          borderColor: css.getPropertyValue('--line').trim() || undefined,
          textStyle: { color: css.getPropertyValue('--ink').trim() || undefined },
          formatter: (p: any) => f('{name}：{dps} DPS（{percent}%）', { name: p.name, dps: amount(p.value), percent: Number(p.percent || 0).toFixed(1) }),
        },
        series: [{
          type: 'pie', radius: ['62%', '96%'], center: ['50%', '50%'], silent: false,
          label: { show: false }, labelLine: { show: false }, emphasis: { scale: true, scaleSize: 5 },
          data,
        }],
      })
    }
    draw()
    const ro = new ResizeObserver(() => chart?.resize())
    ro.observe(box.current)
    return () => { ro.disconnect(); chart?.dispose() }
  }, [row])
  if (!row.dps) return null
  return (
    <div className="relative grid size-28 shrink-0 place-items-center">
      <div ref={box} className="absolute inset-0" />
      <div className="pointer-events-none relative grid size-[68px] place-items-center rounded-full bg-panel text-[11px] font-bold">{amount(row.dps)}</div>
    </div>
  )
}

function Modifiers({ row, notes, charsName }: { row: DpsRow; notes?: DpsResult['notes']; charsName: (id: string) => string }) {
  const { panel, mods } = row
  const statRows = ([['atk', '攻击'], ['hp', '生命'], ['critRate', '暴击率'], ['critDmg', '暴击伤害']] as const).map(([key, label]) => {
    const stat = panel[key]
    const fmt = key === 'atk' || key === 'hp' ? Math.round : percent
    return { key, label, stat, fmt }
  })
  const activeTalents = row.talentLedger?.filter(x => x.active).length ?? 0
  // 主位协奏只属于对应旅人：其他旅人的明细里不展示、也不参与其 DPS。
  const ownNotes = (notes ?? []).filter(n => !String(n.kind).startsWith('harmony:') || n.target === row.char.id)
  const harmonyNotes = ownNotes.filter(n => String(n.kind).startsWith('harmony:'))
  const statLabel = (stat: string) => ({ critDmg: '暴击伤害', skillCritDmg: '技能暴击伤害', ultCritDmg: '绝招暴击伤害', normalCritDmg: '普攻暴击伤害', normalDmg: '普攻伤害', skillDmg: '技能伤害', ultDmg: '绝招伤害', markDmg: '印记伤害', minionDmg: '召唤物伤害', atkPct: '攻击力', hpPct: '生命', elementDmg: '元素伤害', critRate: '暴击率', skillCritRate: '技能暴击率', ultCritRate: '绝招暴击率', dmgTaken: '受到伤害', dmgReduction: '伤害降低', allDmg: '所有伤害提升', dmgMultiplier: '通用倍率', vuln: '易伤' } as Record<string, string>)[stat] || stat
  const confidenceLabel = (code: string) => t(({ 'text-model': '文本模型估算', 'maygi-talent-uptime': 'Maygi 覆盖率估算', 'maygi-reference': 'Maygi 参考值', 'potential-text-trigger': '潜能文本触发估算', low: '低置信度', medium: '中等置信度', high: '高置信度' } as Record<string, string>)[code] || code)
  const noteKindLabel = (kind: string) => kind.startsWith('harmony:') ? t('协奏效果') : kind.startsWith('main:') ? t('主旋律效果') : kind
  const noteTargetLabel = (target: string) => target === 'enemy' ? t('敌方') : t(charsName(target))
  return (
    <div className="mt-3 grid gap-3 rounded bg-sunk/50 p-2 text-xs lg:grid-cols-2">
      <div className="min-w-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] text-right tabular-nums [&_td]:py-1 [&_th]:px-1 [&_th]:font-normal [&_td]:px-1">
            <thead><tr><th className="text-left">{t('属性值')}</th><th>{t('基础值')}</th><th title={t('总加成包含基础装备、潜能力量、全队效果与队员加成')}>{t('总加成')}</th><th title={t('总加成里来自全队/友方的部分，已包含在总加成。）')}>{t('全队与音符')}</th><th title={t('总加成里来自队友专门提供的部分，已包含在总加成）')}>{t('队友加成')}</th><th title={t('仆从类加成的来源拆分，已包含在总加成）')}>{t('仆从继承')}</th><th>{t('最终值')}</th></tr></thead>
            <tbody>{statRows.map(({ key, label, stat, fmt }) => <tr key={key}>
              <td className="text-left font-medium">{t(label)}</td>
              <td>{fmt(stat.base)}</td><td>{percent(stat.totalPct)}</td><td>{percent(stat.allFriendly ?? 0)}</td><td>{percent(stat.squad ?? 0)}</td><td>{percent(stat.minionPct ?? 0)}</td><td className="font-semibold">{fmt(stat.final)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-dim">{t('后三项是总加成的来源拆分，用于审计，不重复相加。')}</p>
        <p className="mt-2 leading-relaxed text-dim">{t('元素穿透')} {Math.round(mods.PEN)} · {t('防御穿透')} {Math.round((panel as any).defPen?.value ?? 0)} · {t('防御折扣')} {ratio(row.defFactor)} · {t('抗性折扣')} {ratio(row.erAmend)} · {t('剩余抗性')} {Math.round(row.effRes ?? 0)} · {t('易伤')} {percent(mods.VUL ?? 0)} · {t('总暴伤')} {percent(mods.critDmg)}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-panel px-2 py-0.5 text-[11px] text-dim">{t('纪录 31 级')}：{t('攻')} +3136 / {t('血')} +29270</span>
          <span className="rounded-full bg-panel px-2 py-0.5 text-[11px] text-dim">{f('天赋 {n} 档', { n: row.talent ?? 0 })} · {t('命座 0')} · {t('纹章整套计入')}</span>
        </div>
      </div>
      <div className="flex min-w-0 flex-col items-center gap-3 sm:flex-row lg:items-start">
        <DamageRing row={row} />
        <div className="w-full min-w-0">
          {DAMAGE_TYPES.filter(k => row.parts[k] > 0).map(k => {
            const bt = mods.byType?.[k]
            return (
              <div key={k} className="border-b border-line/60 py-1.5 last:border-b-0">
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <b><span className="mr-1 inline-block size-2 rounded-full" style={{ background: colors[k] }} />{t(damageLabels[k])}</b>
                  <span>{amount(row.parts[k])} DPS · {percent(row.parts[k] / row.dps)}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-dim tabular-nums">
                  <span>{t('每秒倍率')} {Number(row.perTypeRate?.[k] ?? 0).toFixed(3)}</span>
                  {bt && <>
                    <span>{t('类型增伤')} {ratio(bt.slotDmg)}</span><span>{t('属性增伤')} {ratio(bt.elementDmg)}</span><span>{t('技能强度')} {ratio(bt.skillIntensity)}</span><span>{t('通用倍率')} {ratio(bt.dmgMultiplier)}</span>
                    <span>{t('类型易伤')} {ratio(bt.slotDmgTaken)}</span><span>{t('属性易伤')} {ratio(bt.elementDmgTaken)}</span><span>{t('该类型暴击率')} {percent(bt.critRate)}</span><span>{t('该类型额外暴伤')} +{percent(bt.slotCritDmg)}</span><span>{t('暴击期望')} {ratio(bt.critExpectation)}</span>
                  </>}
                </div>
              </div>
            )
          })}
          <p className="mt-2 text-dim">{t('元素伤害')} {ratio(mods.elementDmg)} · {t('全伤倍率')} {ratio(mods.dmgMultiplier)} · {t('破韧')} {t('默认关闭')}</p>
          {!!row.extraBreakdown?.length && <details className="mt-2 rounded border border-line bg-panel/60 px-2 py-1">
            <summary className="cursor-pointer font-semibold text-accent">{t('额外倍率机制')}（{row.extraBreakdown.length}）</summary>
            <ul className="mt-1 space-y-1 text-[11px] leading-relaxed text-dim">
              {row.extraBreakdown.map((e, i) => <li key={e.pid + i}><b className="text-ink">{t(e.name)}</b> · {t(damageLabels[e.type])} · {Number(e.rawRate).toFixed(3)} → {Number(e.appliedRate).toFixed(3)}/s{e.capped ? ` · ${t('已按上限截断')} ${Number(e.capRate).toFixed(3)}` : ''}{e.confidence ? ` · ${confidenceLabel(e.confidence)}` : ''}{lang === 'zh-CN' && e.basis ? ` · ${e.basis}` : ''}</li>)}
            </ul>
          </details>}
          <p className="mt-2 text-[11px] leading-relaxed text-dim"><b className="text-ink">{t('主位协奏加成')}：</b>{harmonyNotes.length ? harmonyNotes.map((n, i) => <span key={i} className="mr-1 inline-block rounded bg-panel px-1 text-accent">{t(statLabel(n.stat))} +{Math.round(Number(n.value) * 1000) / 10}% → {n.target === 'enemy' ? t('敌方') : t(charsName(n.target))}</span>) : t('当前未生效（可在参数中手动指定主位协奏等级）')}</p>
          {!!row.talentLedger?.length && <details className="mt-1.5 rounded border border-line bg-panel/60 px-2 py-1">
            <summary className="cursor-pointer font-semibold text-accent">{t('天赋条件审计')}：{row.talent ? <>{activeTalents} / {row.talentLedger.length} {t('已点亮')}</> : t('天赋 0 档（未计天赋）')}</summary>
            <ul className="mt-1 max-h-52 space-y-1 overflow-y-auto text-[11px] leading-relaxed text-dim">
              {row.talentLedger.map((e, i) => <li key={i} className={e.active ? 'text-ink' : 'opacity-60'}>{e.active ? '✓' : '–'} {t(e.name)} · {e.enabled ? t('已点亮') : t('未点亮')}{e.enabled && e.confidence ? ` · ${confidenceLabel(e.confidence)}` : ''}{e.enabled && !e.active && e.condition ? ` · ${t('条件未满足')}` : ''}</li>)}
            </ul>
          </details>}
          {!!ownNotes.length && <details className="mt-1.5 rounded border border-line bg-panel/60 px-2 py-1">
            <summary className="cursor-pointer font-semibold text-accent">{t('已应用音符与状态效果')}（{ownNotes.length}）</summary>
            <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-[11px] text-dim">{ownNotes.map((n, i) => <li key={i}>{noteKindLabel(n.kind)} · {t(statLabel(n.stat))} +{(Number(n.value) * 100).toFixed(1)}% · {noteTargetLabel(n.target)}</li>)}</ul>
          </details>}
        </div>
      </div>
    </div>
  )
}

export function DpsBreakdown({ result }: { result: DpsResult }) {
  const nameMap = new Map(result.rows.map(row => [row.char.id, row.char.name]))
  const charsName = (id: string) => nameMap.get(id) || id
  return (
    <div className="divide-y divide-line rounded border border-line bg-panel tabular-nums">
      {result.rows.map(row => (
        <details key={row.char.id} className="p-3">
          <summary className="flex cursor-pointer items-center gap-3">
            <img src={'/' + row.char.portrait} alt="" loading="lazy" decoding="async" className="size-11 shrink-0 rounded object-cover" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap justify-between gap-x-2"><b>{t(row.char.name)}</b><span>{amount(row.dps)} DPS · {percent(result.dps ? row.dps / result.dps : 0)}</span></div>
              <div className="my-1 flex h-2 overflow-hidden rounded bg-sunk">
                {DAMAGE_TYPES.map(k => <span key={k} title={`${t(damageLabels[k])} ${amount(row.parts[k])}`} style={{ background: colors[k], width: `${result.dps ? 100 * row.parts[k] / result.dps : 0}%` }} />)}
              </div>
              <div className="flex flex-wrap justify-between gap-1 text-xs text-dim"><span>{t(row.isHpScale ? '按生命值结算' : '按攻击力结算')} {amount(row.atk)} · {t('暴击率')} {percent(row.critRate)} · {t('暴击伤害')} {percent(row.critDmg)}</span><span className="text-accent">{t('面板与伤害构成')} ⌄</span></div>
            </div>
          </summary>
          <Modifiers row={row} notes={result.notes} charsName={charsName} />
        </details>
      ))}
    </div>
  )
}
