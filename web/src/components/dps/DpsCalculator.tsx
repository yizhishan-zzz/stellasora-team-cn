import { useState } from 'react'
import { useData } from '../../lib/data'
import { f, lang, t } from '../../lib/i18n'
import { DPS_FILES, SKILL_KEYS, calculatorFor, emblemsOf, initialState, saveState, type DpsData, type DpsState } from '../../lib/dps'
import type { Team } from '../../lib/types'
import { DpsTotals } from './DpsPanel'
import { DpsBreakdown } from './DpsBreakdown'
import { Status } from '../ui'

const SKILL_LABEL = { normal: '普攻', main: '主控', support: '援护', ult: '绝招' }
const field = 'h-8 w-full min-w-0 rounded-sm border border-line bg-panel px-2 text-[13px] focus:border-ink focus:outline-none'

export default function DpsCalculator({ team, training }: { team: Team; training: boolean }) {
  const { data, error, retry } = useData(DPS_FILES)
  return data ? <Calculator data={data} team={team} training={training} /> : <Status error={error} onRetry={retry} />
}

/** 失焦或回车才生效，输入过程中不打断 */
function Num({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit: (v: number) => void }) {
  return (
    <label className="block min-w-0 text-xs text-dim">
      <span className="mb-0.5 block truncate" title={label}>{label}</span>
      <input key={value} type="number" inputMode="numeric" min={min} max={max} defaultValue={value} className={field}
        onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={e => {
          const n = parseInt(e.target.value, 10)
          const v = Number.isNaN(n) ? value : Math.max(min, Math.min(max, n))
          e.target.value = String(v)
          if (v !== value) onCommit(v)
        }} />
    </label>
  )
}

function Calculator({ data, team, training }: { data: DpsData; team: Team; training: boolean }) {
  const [calc] = useState(() => calculatorFor(data))
  const [st, setSt] = useState(() => initialState(calc, team))
  const [unsaved, setUnsaved] = useState(false)
  const patterns = data.patterns.patterns
  const persist = (state?: DpsState) => {
    setSt(state ?? calc.defaultsFor(team))
    try {
      saveState(team.id, state)
      setUnsaved(false)
    } catch (error) {
      console.warn('无法保存 DPS 参数，本次修改仅在当前页面生效', { teamId: team.id, error })
      setUnsaved(true)
    }
  }
  const update = (mutate: (draft: DpsState) => void) => {
    const next = structuredClone(st)
    mutate(next)
    persist(next)
  }
  const r = calc.compute(team, st, training)
  const sc = st.scenario

  const lead = r.rows[0]
  const cadence = lead && calc.attackCycle(lead.char.id, st.chars[lead.char.id].cycle, training)
  const discSelect = (kind: 'main' | 'sub', i: number) => (
    <label key={kind + i} className="block min-w-0 text-xs text-dim">
      <span className="mb-0.5 block">{f(kind === 'main' ? '主位 {n}' : '辅位 {n}', { n: i + 1 })}</span>
      <select value={st[kind][i] ?? ''} onChange={e => update(s => { s[kind][i] = e.target.value; if (kind === 'main') s.secLv[i] = [0, 0] })} className={field}>
        <option value="">—</option>
        {patterns.map(p => <option key={p.id} value={p.id}>{t(p.name)}</option>)}
      </select>
    </label>
  )

  return (
    <>
      {training && <p className="mb-2 text-sm">{t('训练木桩 · 防御 500 · 全属性抗性 250 · 六属性弱点')}</p>}
      <DpsTotals result={r} calibration={r.rows[0]?.calibration ?? 1} training={training} />
      <p className="mt-2 rounded border border-line bg-sunk/40 px-3 py-2 text-xs leading-relaxed text-dim">{t('默认口径：90 级 · 天赋 0 档不计 · 命座 0 不计 · 整套纹章 9 件全部计入 · 纪录 31 级（+3136 攻 / +29270 血）· 破韧默认关闭。秘纹主属性与音符自动读取六张秘纹，队友拐按作用对象分别结算。')}</p>
      {lead && cadence && lead.basicDps > 0 && (
        <p className="my-2 text-xs leading-relaxed text-dim">
          {t(lead.char.name)} · {t(({ estimate: '普攻周期暂用通用估值', animation: '按游戏包完整动画估算普攻周期', measured: '已自动采用角色实测周期', custom: '已使用自定义普攻周期' })[cadence.source])}
          {r.dps > 0 && <> · {t('基础普攻占全队')} {(100 * lead.basicDps / r.dps).toFixed(1)}%</>}
        </p>
      )}
      <DpsBreakdown result={r} />
      {unsaved && <p role="status">{t('无法保存，修改仅在当前页面生效')}</p>}
      <details open className="mt-2 rounded border border-line bg-panel">
        <summary className="cursor-pointer px-3 py-2 font-semibold">{t('调整计算参数')}</summary>
        <div className="space-y-4 border-t border-line p-3">
          {r.rows.map(({ char }) => {
            const cs = st.chars[char.id]
            const cycle = calc.attackCycle(char.id, cs.cycle, training)
            const setCycle = (ms: number, casts: number) => update(s => { s.chars[char.id].cycle = { ms, casts } })
            const i = team.chars!.indexOf(char.id)
            const cfgs = emblemsOf(data, char.id)
            const pots = Object.keys(team.pots?.[i] ?? {})
            return (
              <fieldset key={char.id} className="min-w-0 border-b border-line pb-4">
                <legend className="mb-1.5 font-bold">{t(char.name)}</legend>
                <div className="grid grid-cols-3 gap-2 sm:max-w-xl sm:grid-cols-6">
                  <Num label={t('等级')} value={cs.level} min={1} max={90} onCommit={v => update(s => { s.chars[char.id].level = v })} />
                  <label className="block min-w-0 text-xs text-dim"><span className="mb-0.5 block truncate">{t('天赋')}</span>
                    <select value={cs.talent ?? 0} aria-label={`${t('天赋')} · ${t(char.name)}`} onChange={e => update(s => { s.chars[char.id].talent = Number(e.target.value) })} className={field}>
                      {[0, 1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{f('{n} 档', { n })}</option>)}
                    </select>
                  </label>
                  {SKILL_KEYS.map(k => <Num key={k} label={t(SKILL_LABEL[k])} value={cs.skills[k]} min={1} max={13} onCommit={v => update(s => { s.chars[char.id].skills[k] = v })} />)}
                </div>
                <p className="mt-1.5 max-w-xl text-[11px] leading-relaxed text-dim">{t('天赋按旅人独立选择 0–5 档，默认 0 档不计任何天赋效果。每提升 1 档，按顺序完整点亮 1 项天赋：立即获得该项的主动效果及 10 个被动节点（基础攻防血、攻击%、属性伤、技能/绝招伤害等）。')}</p>
                {i === 0 && <details className="mt-3 space-y-1 text-xs">
                  <summary className="cursor-pointer text-dim">{t('高级设置：覆盖自动普攻周期')}</summary>
                  <div className="flex flex-wrap items-center gap-2">
                    <b>{t('普攻周期')}</b>
                    <span>{t(({ custom: '手动设置', animation: '游戏包完整动画', measured: '实测估计', estimate: '通用估值，未实测' })[cycle.source])}</span>
                    <span>{(cycle.casts * 1000 / cycle.ms).toFixed(2)} {t('次/秒')}</span>
                    {cs.cycle && <button type="button" className="text-accent underline" onClick={() => update(s => { delete s.chars[char.id].cycle })}>{t('恢复默认周期')}</button>}
                  </div>
                  <div className="grid max-w-md grid-cols-2 gap-2">
                    <Num label={t('完整周期（毫秒）')} value={cycle.ms} min={1} max={600000} onCommit={v => setCycle(v, cycle.casts)} />
                    <Num label={t('周期内普攻次数')} value={cycle.casts} min={1} max={1000} onCommit={v => setCycle(cycle.ms, v)} />
                  </div>
                  <p className="text-dim">{t('按无攻速加成的完整循环填写，含换弹和收招。一次普攻多段命中只计一次。')}</p>
                </details>}
                <label className="mt-2 block text-xs text-dim sm:max-w-md">
                  <span className="mb-0.5 block">{t('纹章配置')}</span>
                  <select value={cs.emblemCfg} onChange={e => update(s => { s.chars[char.id].emblemCfg = Number(e.target.value) })} className={field}>
                    <option value={-1}>{t(cfgs.length ? '不使用纹章（无流派推荐）' : '不使用纹章（无推荐）')}</option>
                    {cfgs.map((c, j) => <option key={j} value={j}>{t(c.name) || `#${j + 1}`}</option>)}
                  </select>
                </label>
                {pots.length > 0 && (
                  <div className="mt-2">
                    <div className="mb-1 text-xs font-semibold">{t('潜能等级')}</div>
                    <p className="mb-1.5 max-w-xl text-[11px] leading-relaxed text-dim">{t('普通潜能可选 1–9 档；核心潜能固定为 1 档，不随潜能等级成长。技能成长型核心的数值由对应技能（主控技或援护技）等级决定，技能等级上限为 13。')}</p>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {pots.map(name => {
                        const pot = char.potentials?.find(p => p.name === name)
                        const meta = pot ? data['potential-levels'][char.id]?.[String(pot.potId)] as ({ group?: string; max?: number } | undefined) : undefined
                        const core = pot?.type === '核心潜能' || /Core$/.test(String(meta?.group || ''))
                        const skillGrowth = core && Number(meta?.max) > 1
                        const current = core ? 1 : Math.max(1, Math.min(9, Number(st.pots[i]?.[name]) || Number(team.pots![i]?.[name]) || 1))
                        return <label key={name} className="block min-w-0 text-xs text-dim">
                          <span className="mb-0.5 block truncate" title={skillGrowth ? f('{name}（核心 · 随技能等级）', { name: t(name) }) : t(name)}>{t(name)}</span>
                          <select className={field} disabled={core} aria-label={f('潜能等级 · {name}', { name: t(name) })} value={current} onChange={e => update(s => { (s.pots[i] ??= {})[name] = Number(e.target.value) })}>
                            {Array.from({ length: core ? 1 : 9 }, (_, n) => n + 1).map(n => <option key={n} value={n}>{skillGrowth ? t('1 档 · 随技能') : f('{n} 档', { n })}</option>)}
                          </select>
                        </label>
                      })}
                    </div>
                  </div>
                )}
              </fieldset>
            )
          })}
          <div>
            <div className="mb-1.5 font-bold">{t('推荐秘纹（主属性 / 音符 / 协奏常驻）')}</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[0, 1, 2].map(i => discSelect('main', i))}
              {[0, 1, 2].map(i => discSelect('sub', i))}
            </div>
          </div>
          <div>
            <p className="mb-1 font-semibold">{t('主位秘纹 · 协奏效果加成')}</p>
            <p className="mb-2 text-xs leading-relaxed text-dim">{t('三个主位各有两套独立协奏，主旋律与主位协奏在没有特殊说明时都是给全队的效益，按文本描述作用于全队或指定的元素、职业、站位等对象；只有明确写「自身」的词条才仅归该主位对应的旅人。自动档固定为 Lv.0，所有主位协奏默认也是 Lv.0，不计任何协奏加成；需要计入时请手动指定 1 级到满级，全部已解析的协奏加成（含触发/叠层型词条）都会计入符合对象的面板与 DPS。')}</p>
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
              {[0, 1, 2].map(i => {
                const pid = st.main[i] || ''
                const pat = patterns.find(p => p.id === pid)
                return <fieldset key={i} className="min-w-0 rounded-md border border-line bg-sunk/30 p-2">
                  <legend className="px-1 text-xs font-bold text-ink">{f('主位 {n}', { n: i + 1 })} · {pat ? t(pat.name) : t('未选择')}</legend>
                  <div className="mt-1 space-y-2">
                    {[0, 1].map(j => {
                      const hk = j === 0 ? 'h1' : 'h2'
                      const status = r.harmony?.find(h => h.mainIdx === i && h.hk === hk)
                      const harmonyName = pat?.harmony?.[j]?.name
                      const current = st.secLv[i]?.[j] ?? 0
                      return <label key={hk} className="block min-w-0 text-xs">
                        <span className="mb-0.5 flex items-center justify-between gap-2 text-dim"><span className="truncate" title={harmonyName ? t(harmonyName) : hk}>{harmonyName ? t(harmonyName) : hk.toUpperCase()}</span><span className={status?.active ? 'shrink-0 font-semibold text-accent' : 'shrink-0 text-[11px]'}>{!status ? t('无此协奏') : status.active ? `${t('已生效')} Lv.${status.level}` : t('未生效')}</span></span>
                        <select className={field} aria-label={`${t('协奏等级')} ${i + 1}-${j + 1}`} value={current} disabled={!status}
                          onChange={e => update(s => { s.secLv[i][j] = Number(e.target.value) })}>
                          <option value={0}>{t('自动')} · Lv.0</option>
                          {Array.from({ length: status?.maxLevel ?? 5 }, (_, n) => n + 1).map(n => <option key={n} value={n}>{`Lv.${n}`}</option>)}
                        </select>
                      </label>
                    })}
                  </div>
                </fieldset>
              })}
            </div>
          </div>
          <fieldset className="min-w-0 border-t border-line pt-2">
            <legend className="pr-2 font-bold">{t('战斗条件')}</legend>
            {!training && <div className="mb-3 flex flex-wrap gap-2 text-xs">
              {(['首领', '无额外状态', '满条件'] as const).map(mode => <button key={mode} type="button" className="rounded border border-line px-2 py-1 hover:border-brand"
                onClick={() => update(s => {
                  if (mode === '无额外状态') Object.assign(s.scenario, { enemyShield: false, teamShield: 'no', assumeTeamStatuses: false, assumeSelfStates: false })
                  else {
                    s.scenario = calc.defaultsFor(team).scenario
                    if (mode === '满条件') Object.assign(s.scenario, { enemyHpPct: 20, enemyShield: true, teamShield: 'yes' })
                  }
                })}>{t(mode)}</button>)}
            </div>}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {!training && <>
              <Num label={t('敌方防御（默认 500）')} value={st.def} min={0} max={2900} onCommit={v => update(s => { s.def = v })} />
              <Num label={t('敌方属性抗性')} value={st.res} min={0} max={2000} onCommit={v => update(s => { s.res = v })} />
              <Num label={t('敌方生命 %')} value={sc.enemyHpPct} min={0} max={100} onCommit={v => update(s => { s.scenario.enemyHpPct = v })} />
              </>}
              <Num label={t('我方生命 %')} value={sc.teamHpPct} min={0} max={100} onCommit={v => update(s => { s.scenario.teamHpPct = v })} />
              {([['enemyTier', '敌人类型', { normal: '普通', elite: '精英', boss: '首领' }], ['teamShield', '我方护盾', { auto: '自动', yes: '有', no: '无' }]] as const).map(([key, label, options]) => training && key === 'enemyTier' ? null : (
                <label key={key} className="text-xs text-dim">{t(label)}
                  <select className={field + ' mt-0.5'} value={sc[key]} onChange={e => update(s => { s.scenario[key] = e.target.value })}>
                    {Object.entries(options).map(([v, text]) => <option key={v} value={v}>{t(text)}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-3 text-xs">
              {([['brk', '破韧 ×1.5'], ['enemyShield', '敌方护盾'], ['assumeTeamStatuses', '计入队伍施加的状态'], ['assumeSelfStates', '计入自身状态']] as const).map(([key, label]) => training && (key === 'brk' || key === 'enemyShield') ? null : (
                <label key={key} className="flex items-center gap-1">
                  <input type="checkbox" checked={key === 'brk' ? st.brk : sc[key]} onChange={e => update(s => {
                    if (key === 'brk') s.brk = e.target.checked
                    else s.scenario[key] = e.target.checked
                  })} />{t(label)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-dim">{f('当前防御区系数：×{n}', { n: (lead?.defFactor ?? r.defFactor).toFixed(3) })}</span>
            <button type="button" onClick={() => persist()} className="rounded border border-line px-3 py-2 hover:border-ink">{t('恢复队伍默认')}</button>
          </div>
        </div>
      </details>
      <details className="mt-2 text-xs leading-relaxed text-dim">
        <summary className="cursor-pointer underline">{t('伤害期望是怎么算的？（点开看说明）')}</summary>
        <div className="mt-2 space-y-3 rounded border border-line bg-panel p-3 text-[13px] leading-6 tabular-nums">
          <p className="font-semibold text-ink">{t('分类 DPS ≈ 计算属性 × 每秒倍率 × 增伤与易伤系数 × 暴击期望系数 × 敌方减伤系数')}</p>
          <ol className="list-decimal space-y-2 pl-5">
            <li>{t('先算角色面板。把角色、秘纹、记录等提供的固定数值相加，再乘以百分比加成。多数角色按攻击力计算，部分角色按生命值计算。')}</li>
            <li>
              {t('再算每秒倍率。多段攻击先合计各段倍率，再乘每秒施放次数。连招按整套计一次，弹匣武器按每次射击计数并计入换弹时间。完整动画估算不扣除提前衔接的时间。技能与绝招按冷却估算。')}
              {cadence && lead.basicDps > 0 && <p className="text-ink">{f('{name} 的基础频率为 {casts} 次 ÷ {seconds} 秒 ≈ 每秒 {rate} 次，之后再计入攻速加成。', {
                name: t(lead.char.name), casts: cadence.casts, seconds: cadence.ms / 1000, rate: (1000 * cadence.casts / cadence.ms).toFixed(2),
              })}</p>}
            </li>
            <li>{t('按伤害类型应用潜能、天赋和协奏。相同增伤项先相加，不同乘区再相乘。例如地伤从 201.5% 增至 206.5%，实际伤害提升约 2.48%。')}</li>
            <li>{t('暴击按概率加权。若暴击率为 10%、暴击伤害为 150%，每次普通命中为 1,000，则平均每次伤害为 1,000 × 90% + 1,500 × 10% = 1,050。')}</li>
            <li>
              {t('扣除穿透后，分别计算防御和属性抗性系数。破韧时额外乘 1.5。')}
              {lead && <p className="text-ink">{f('{name} 当前防御系数 {def} × 抗性系数 {res} ≈ {ratio}。', {
                name: t(lead.char.name), def: lead.defFactor.toFixed(3), res: lead.erAmend.toFixed(3), ratio: (lead.defFactor * lead.erAmend).toFixed(3),
              })}</p>}
            </li>
            <li>
              {t('将每位角色的普攻、技能、绝招、印记和召唤物 DPS 相加，得到全队输出。')}
              {training ? <p>{t('木桩持续攻击若有明确时长和间隔，按时长除以间隔向上取整，限制变体的最大命中次数。稳定输出直接乘 60 或 180 秒。游戏面板用累计伤害除以经过整秒并向下取整，开场移动和停手也会计时。')}</p> : <>
                <p>{f('当前队伍的社区校准系数为 ×{factor}，用于修正全队估算值。', { factor: (lead?.calibration ?? 1).toFixed(2) })}</p>
                <p>{t('前 30 秒从 25% 线性升到满输出，1 分钟和 3 分钟分别按 48.75 秒和 168.75 秒满输出估算。')}</p>
              </>}
              <p className="text-ink">{f('当前 1 分钟伤害约为 {dps} × {time} ≈ {damage}。', {
                dps: Math.round(r.dps).toLocaleString(lang), time: training ? 60 : 48.75, damage: Math.round(r.dmg60).toLocaleString(lang),
              })}</p>
            </li>
          </ol>
          <p className="border-t border-line pt-2">{t('估算未模拟走位、能量积累和增益覆盖时间。缺少角色周期数据时暂按每 3 秒一次普攻估算。仅作参考实际以游戏内为准')}</p>
        </div>
      </details>
    </>
  )
}
