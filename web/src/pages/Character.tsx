import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useData } from '../lib/data'
import { f, t, tx } from '../lib/i18n'
import { ELEMENTS, ROLES, ascensionGains, characterStatsAt, isCore, potMax, sumAscensionGains, translateTerm } from '../lib/game'
import { EMB_LEVELS, describeEmblem, emblemConfigs } from '../lib/emblem'
import type { Character as Char, DataFiles, Potential, Skill } from '../lib/types'
import { PotIcon, PotentialEffect, PotentialPreview } from '../components/character/Potential'
import { RichText } from '../components/ui/RichText'
import { SKILL_ORDER, SkillIcon } from '../components/character/SkillIcon'
import { BackLink, Empty, ElIcon, Section, Slider, Stars, Status, cx } from '../components/ui'
import { NotFound } from './NotFound'

const BUILD_SKILLS = [['normal', '普攻'], ['main', '主控技'], ['support', '援护技'], ['ult', '绝招']] as const
const at = <T,>(list: T[] | undefined, lv: number) => list?.[Math.max(0, Math.min(lv - 1, list.length - 1))]

export function Character() {
  const id = useSearchParams()[0].get('id')
  const { data, error } = useData(
    ['characters', 'character-skills', 'character-stats', 'potential-levels', 'dict'],
    ['char-meta', 'char-builds', 'emblems', 'char-emblems'],
    'texts',
  )
  if (!data) return <Status error={error} />
  const char = data.characters.characters.find(c => c.id === id)
  if (!char) return <NotFound />
  return <Detail key={char.id} char={char} data={data} />
}

type Data = Pick<DataFiles, 'char-meta' | 'character-skills' | 'character-stats' | 'potential-levels' | 'char-builds' | 'emblems' | 'char-emblems' | 'dict'>

function Detail({ char, data }: { char: Char; data: Data }) {
  const stats = data['character-stats'][char.id] ?? []
  const [level, setLevel] = useState(1)
  const [preview, setPreview] = useState<{ pot: Potential; bonus: number }>()
  const row = characterStatsAt(stats, level)
  const gains = ascensionGains(stats)
  const activeGains = gains.filter(g => g.level <= level)
  const gainTotal = sumAscensionGains(activeGains)
  const builds = data['char-builds'].builds?.[char.id] ?? []
  const emblems = emblemConfigs(data['char-emblems'].emblems?.[char.id])
  const term = (v: unknown) => translateTerm(v, data.dict)

  return (
    <>
      <BackLink to="/characters" label="返回旅人图鉴" />
      <div className="mt-2 flex flex-wrap gap-4">
        {char.portrait && <img data-vt-detail-media="character" src={'/' + char.portrait} alt={t(char.name)} loading="eager" decoding="async" fetchPriority="high" className="size-36 rounded border border-line bg-panel object-cover sm:size-48" />}
        <div data-vt-detail-copy="character" className="min-w-60 flex-1">
          <h1 className="text-2xl font-bold">{t(char.name)}</h1>
          <dl className="mt-3 grid max-w-md grid-cols-[6rem_1fr] border-t border-line [&>*]:border-b [&>*]:border-line [&>*]:py-1.5 [&>dt]:text-dim">
            <dt>{t('属性')}</dt><dd className="flex items-center gap-1.5"><ElIcon el={char.element} />{t(ELEMENTS[char.element]?.name)}</dd>
            <dt>{t('职业')}</dt><dd>{t(ROLES[char.role || 'balanced'])}</dd>
            <dt>{t('星级')}</dt><dd><Stars n={char.rarity} /></dd>
            {char.affiliation && <><dt>{t('所属')}</dt><dd>{term(char.affiliation)}</dd></>}
            {char.attackType && <><dt>{t('攻击距离')}</dt><dd>{t(char.attackType)}</dd></>}
            <dt>{t('加强')}</dt><dd>{t(data['char-meta'].chars?.[char.id]?.strengthened ? '已加强' : '未加强')}</dd>
          </dl>
        </div>
      </div>

      <Section title={t('基础数值')}>
        {row ? (
          <>
            <Slider label={t('等级')} value={level} max={90} onChange={setLevel} />
            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="rounded-full bg-brand px-3 py-1 text-xs font-bold text-white">Lv.{row[0]}</span>
              <span className="text-xs text-dim">{t('拖动等级条查看各等级数值；Lv.10、20…80 的突破加值已自动并入对应等级及之后的数值。')}</span>
            </div>
            <div className="grid max-w-md grid-cols-2 divide-line rounded border border-line bg-panel text-center min-[420px]:grid-cols-4 min-[420px]:divide-x">
              {[['等级', row[0]], ['生命', row[1]], ['攻击', row[2]], ['防御', row[3]]].map(([k, v]) => (
                <div key={k} className="py-2"><div className="text-xs text-dim">{t(String(k))}</div><div className="text-lg font-semibold tabular-nums">{v}</div></div>
              ))}
            </div>
            {gains.length > 0 && (
              <div data-testid="ascension-summary" className="mt-3 max-w-2xl rounded border border-line bg-panel p-3 text-xs leading-relaxed">
                {activeGains.length > 0 ? <>
                  <p className="font-semibold text-ink">{f('截至当前等级已累计突破加值（共 {n} 次）：生命 +{hp} · 攻击 +{atk} · 防御 +{def}', { n: activeGains.length, hp: gainTotal.hp, atk: gainTotal.atk, def: gainTotal.def })}</p>
                  <p className="mt-1 text-dim">{f('当前等级的无突破基础：生命 {hp} · 攻击 {atk} · 防御 {def}，与已累计的突破加值合计即为上方当前等级数值。', { hp: row[1] - gainTotal.hp, atk: row[2] - gainTotal.atk, def: row[3] - gainTotal.def })}</p>
                </> : <p className="text-dim">{t('尚未到达突破等级；继续拖动等级条到 Lv.10、20…80 时会自动计入每次突破加值。')}</p>}
                <details className="mt-2">
                  <summary className="cursor-pointer text-accent">{t('查看每次突破的具体加值')}</summary>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[300px] text-left tabular-nums">
                      <thead className="border-b border-line text-dim"><tr><th className="py-1 pr-3 font-normal">{t('突破等级')}</th><th className="py-1 pr-3 font-normal">{t('生命')}</th><th className="py-1 pr-3 font-normal">{t('攻击')}</th><th className="py-1 font-normal">{t('防御')}</th></tr></thead>
                      <tbody className="divide-y divide-line">
                        {gains.map(g => <tr key={g.level} className={g.level <= level ? '' : 'opacity-45'}><td className="py-1 pr-3">Lv.{g.level}{g.level <= level ? ' ✓' : ''}</td><td className="py-1 pr-3 text-accent">+{g.hp}</td><td className="py-1 pr-3 text-accent">+{g.atk}</td><td className="py-1 text-accent">+{g.def}</td></tr>)}
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>
            )}
          </>
        ) : <Empty>{t('暂无数据')}</Empty>}
      </Section>

      <Skills char={char} skills={data['character-skills'][char.id]} term={term} />

      {builds.length > 0 && (
        <Section title={t('技能加点')}>
          <div className="overflow-x-auto rounded border border-line bg-panel">
            <table className="w-full text-left">
              <thead className="border-b border-line text-xs text-dim">
                <tr><th className="px-3 py-1.5 font-normal">{t('流派')}</th>{BUILD_SKILLS.map(([k, l]) => <th key={k} className="w-20 px-2 text-center font-normal">{t(l)}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {builds.map((b, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2"><div className="font-medium">{t(b.name)}</div>{b.desc && <div className="text-xs text-dim">{b.desc}</div>}</td>
                    {BUILD_SKILLS.map(([k]) => {
                      const n = Math.max(1, Math.min(10, Math.round(Number(b.skills?.[k])) || 1))
                      return <td key={k} className={cx('px-2 text-center text-base tabular-nums', n >= 8 ? 'font-bold' : n <= 1 && 'text-dim')}>{n}</td>
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {emblems.length > 0 && (
        <Section title={t('纹章')}>
          <div className="grid gap-3 lg:grid-cols-2">
            {emblems.map((c, i) => (
              <div key={i} className="flex min-w-0 flex-col overflow-hidden rounded border border-line bg-panel">
                <h3 className="border-b border-line px-3 py-2 font-bold last:border-0">{t(c.name) || `#${i + 1}`}</h3>
                {EMB_LEVELS.filter(l => c.levels[l].length).map(l => (
                  <div key={l} className="grid gap-1 px-2 py-2 sm:grid-cols-[2rem_1fr] sm:gap-2 sm:px-3">
                    <span className="text-xs font-semibold text-dim sm:leading-7">{l.replace('lv', 'Lv')}</span>
                    <div className="grid min-w-0 gap-1">
                      {c.levels[l].map((e, j) => {
                        const d = describeEmblem(e, data.emblems.attrs ?? [], char)
                        if (!d) return null
                        const target = d.preview
                        return (
                          <div key={j} className="emblem-row text-left" data-tone={d.tone}>
                            <span className="emblem-label">{d.label}</span>
                            <span className="min-w-0 py-1 wrap-anywhere">
                              {target ? (
                                <button type="button" aria-haspopup="dialog" onClick={() => setPreview(target)}
                                  className="max-w-full text-left text-[#547be2] underline underline-offset-2 dark:text-[#98baff]">
                                  {d.potential}
                                </button>
                              ) : d.potential}
                              {d.potential && ' '}{d.name}
                            </span>
                            <span className="pr-3 tabular-nums">{d.value}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
                {c.desc && (
                  <div className="flex flex-1 items-center border-t border-line bg-sunk/40 px-3 py-2">
                    <p className="flex gap-2 text-[13px] leading-relaxed wrap-anywhere whitespace-pre-line text-dim before:mt-2 before:size-1.5 before:shrink-0 before:rotate-45 before:bg-brand">
                      {tx(c.desc)}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      {preview && <PotentialPreview {...preview} params={data['potential-levels'][char.id]?.[preview.pot.potId]?.params} term={term} onClose={() => setPreview(undefined)} />}
      <Potentials char={char} levels={data['potential-levels'][char.id] ?? {}} term={term} />
    </>
  )
}

function Skills({ char, skills, term }: { char: Char; skills: Record<string, Skill>; term: (v: unknown) => string }) {
  const kinds = SKILL_ORDER.filter(k => skills?.[k])
  const max = Math.max(1, ...kinds.flatMap(k => (skills[k].params ?? []).map(p => p.length)))
  const [lv, setLv] = useState(1)
  return (
    <Section title={t('技能')}>
      {!kinds.length ? <Empty>{t('暂无数据')}</Empty> : <Slider label={t('技能等级')} value={lv} max={max} onChange={setLv} />}
      <div className="divide-y divide-line rounded border border-line bg-panel empty:hidden">
        {kinds.map(kind => {
          const s = skills[kind]
          return <div key={kind} className="flex gap-3 p-3">
            {s.icon && <SkillIcon kind={kind} icon={s.icon} element={char.element} level={lv} />}
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-xs text-dim">{t(s.label)}</span><b className="sm:text-base">{t(s.name)}</b>
                {s.cd && <span className="text-xs text-dim">CD {s.cd}</span>}
              </div>
              <p className="mt-1 leading-relaxed whitespace-pre-line">
                <RichText text={tx(s.desc)} value={n => { const v = at(s.params?.[n - 1], lv); return v == null ? undefined : term(v) }} />
              </p>
            </div>
          </div>
        })}
      </div>
    </Section>
  )
}

function Potentials({ char, levels, term }: { char: Char; levels: Record<string, { params: string[][] }>; term: (v: unknown) => string }) {
  const [side, setSide] = useState<'前排' | '后排'>('前排')
  const [lv, setLv] = useState<Record<number, number>>({})
  // 满级预设：核心 10 / 其他 6（滑条上限是 13 / 9）
  const preset = (max: boolean) => setLv(Object.fromEntries(char.potentials.map(p => [p.potId, max ? (isCore(p) ? 10 : 6) : 1])))
  const groups = [[`${side}核心`, '核心潜能'], [`${side}特有`, '特有潜能'], ['通用', '通用潜能']]
    .map(([flow, label]) => ({ label, items: char.potentials.filter(p => p.flow === flow) }))
    .filter(g => g.items.length)
  const btn = 'h-7 rounded-sm border border-line px-3 text-xs hover:border-ink'

  const card = (p: Potential) => {
    const params = levels[p.potId]?.params
    const cur = lv[p.potId] ?? 1
    return (
      <div key={p.potId} className="flex gap-3 rounded border border-line bg-panel p-3 sm:p-4">
        <PotIcon pot={p} className="size-16 self-start rounded-lg sm:size-20 lg:size-24" />
        <div className="min-w-0 flex-1">
          <b className="sm:text-base">{t(p.name)}</b>
          {params && (
            <div className="my-1 flex items-center gap-2 text-xs">
              <input type="range" min={1} max={potMax(p)} value={cur} aria-label={t('等级')} onChange={e => setLv({ ...lv, [p.potId]: Number(e.target.value) })} className="w-32 min-w-0" />
              <span className="tabular-nums">Lv <b>{cur}</b><span className="text-dim">/{potMax(p)}</span></span>
            </div>
          )}
          <p className="leading-relaxed whitespace-pre-line">
            <PotentialEffect pot={p} params={params} term={term} level={cur} />
          </p>
        </div>
      </div>
    )
  }

  return (
    <Section title={t('潜能')}>
      {!char.potentials.length ? <Empty>{t('暂无数据')}</Empty> : (
        <>
          <div className="mb-3 flex flex-wrap justify-between gap-2">
            <div className="flex gap-1">
              {(['前排', '后排'] as const).map(s => (
                <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={cx(btn, side === s && 'border-ink bg-ink text-bg')}>{t(s === '前排' ? '主控' : '援护')}</button>
              ))}
            </div>
            <div className="flex gap-1">
              <button type="button" onClick={() => preset(false)} className={btn}>{t('初始')}</button>
              <button type="button" onClick={() => preset(true)} className={btn}>{t('满级')}</button>
            </div>
          </div>
          {groups.map(g => (
            <div key={g.label} className="mb-4">
              <h3 className="mb-1.5 text-xs text-dim">{t(g.label)}</h3>
              <div className="grid gap-2 lg:grid-cols-2">{g.items.map(card)}</div>
            </div>
          ))}
        </>
      )}
    </Section>
  )
}
