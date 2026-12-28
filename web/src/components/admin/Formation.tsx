import { PotCard } from '../character/Potential'
import { useState } from 'react'
import type { Character, Pattern, PotentialCfg, Team } from '../../lib/types'
import { isCore, ELEMENTS, ELEMENT_KEYS, STYLES, POWERS, SCENES, powerLabel, packPreset, unpackPreset, potTotal, normPots, HARMONY_SLOTS, normalizeHarmonyLevels, packPatternPresetCode, solveHarmonyNotes } from '../../lib/game'
import { f, t, tx } from '../../lib/i18n'
import { cx } from '../ui'

const groups = ['mainPatterns','mainBackup','subPatterns','subBackup'] as const
const names = ['主位秘纹','备选','辅位秘纹','备选']
type Group = typeof groups[number]
type Slot = { group: Group | 'chars'; index: number }
const option = 'rounded-md border border-line bg-panel p-2 text-sm hover:border-brand aria-pressed:border-brand aria-pressed:bg-brand/15'
const grid = 'grid grid-cols-3 gap-2 mx-auto w-full'

export function Formation({ team, chars, discs, cfg, update }: {
  team: Team; chars: Character[]; discs: Pattern[]; cfg: PotentialCfg; update: (v: Team) => void
}) {
  const [slot, pick] = useState<Slot>()
  const [query, search] = useState('')
  const [element, filter] = useState('')
  const [active, focus] = useState(0)
  const members = [0,1,2].map(i => chars.find(c => c.id === team.chars?.[i]))
  const member = members[active]
  const tags = team.tags ?? {}
  const chosen = slot?.group === 'chars' ? team.chars : groups.flatMap(k => team[k] ?? [])
  const options = slot?.group === 'chars' ? chars : discs
  function change(patch: Partial<Team>) {
    if (patch.chars || patch.pots) { setInput(null); report('') }
    const next = { ...team, ...patch }
    if (patch.chars || patch.pots) next.presetCode = next.chars?.filter(Boolean).length === 3 ? packPreset(next, chars, cfg) : ''
    next.harmonyLevels = normalizeHarmonyLevels(next.harmonyLevels)
    // 主位/辅位秘纹、协奏等级、旅人/潜能任一改变，都立即刷新有秘纹预设码。
    if (patch.chars || patch.pots || patch.harmonyLevels || patch.mainPatterns || patch.subPatterns) {
      next.patternPresetCode = packPatternPresetCode(next.presetCode ?? '', next.mainPatterns ?? [], next.subPatterns ?? [], discs, next.harmonyLevels)
    }
    update(next)
  }
  function assign(id: string | null) {
    if (!slot) return
    const { group, index } = slot
    const values = Array.from({length: group.endsWith('Backup') ? 5 : 3}, (_,i) => team[group]?.[i] ?? null)
    if (id !== values[index]) {
      values[index] = id
      if (group === 'chars') {
        const pots = [0,1,2].map(i => i === index ? {} : team.pots?.[i] ?? {})
        const main = chars.find(c => c.id === id)
        change({ chars: values, pots, ...(index === 0 && main ? { tags: { ...tags, element: ELEMENTS[main.element].name } } : {}) })
        focus(index)
      } else change({ [group]: values })
    }
    pick(undefined)
  }
  function tile(group: Slot['group'], index: number, item?: Character | Pattern) {
    return <button key={index} type="button" className={cx(option,'min-w-0 text-center font-semibold', group === 'chars' ? 'text-sm' : 'text-xs')} onClick={() => { search(''); filter(''); pick({group,index}) }}>
      {group === 'chars' && <span className="block text-accent">{t(index ? '援护' : '主控')}</span>}
      {item?.portrait ? <img className="mx-auto my-1 aspect-square w-full rounded-md object-cover" style={{ maxWidth: group === 'chars' ? 144 : 64 }} src={'/'+item.portrait} alt="" loading="lazy" decoding="async" /> : <span className="block py-4 text-xl text-dim">+</span>}
      <span className="block truncate">{item ? t(item.name) : t('选择')}</span>
    </button>
  }
  const spec = member && cfg.chars[member.sid]
  const oppositeFlow = active === 0 ? '后排' : '前排'
  const ids = spec ? [...(active ? spec.assistCore : spec.mainCore), ...(active ? spec.assistNormal : spec.mainNormal), ...spec.common] : []
  const levels = normPots(team.pots?.[active],member)
  const [input, setInput] = useState<string | null>(null)
  const [message, report] = useState('')
  const code = team.presetCode || packPreset(team, chars, cfg)
  const harmonyLevels = normalizeHarmonyLevels(team.harmonyLevels)
  const generatedPatternCode = packPatternPresetCode(code, team.mainPatterns ?? [], team.subPatterns ?? [], discs, harmonyLevels)
  const harmonySolution = solveHarmonyNotes(team.mainPatterns ?? [], discs, harmonyLevels)
  const patternCode = team.patternPresetCode?.trim() || generatedPatternCode
  function generatePatternCode() {
    if (!generatedPatternCode) {
      if (!harmonySolution.ok && harmonySolution.reason === 'conflict') report(f('这六位协奏目标无法同时达到：按所需音符反算实际为 {actual}，请调整等级组合', { actual: (harmonySolution.actual ?? []).join('') }))
      else if (!harmonySolution.ok && harmonySolution.reason === 'missing-harmony-table') report('所选主位秘纹缺少协奏效果数据（三星秘纹没有协奏），无法达到指定等级')
      else report('生成有秘纹预设码需要完整的六张主位/辅位秘纹')
      return
    }
    change({ patternPresetCode: generatedPatternCode })
    report('已生成有秘纹预设码')
  }
  function importCode() {
    const result = unpackPreset(input ?? code, chars, cfg)
    if (!result) { report('预设码无效或旅人数据不匹配'); return }
    const { element, ...formation } = result
    change({ ...formation, tags: { ...tags, element } })
    focus(0)
    setInput(null)
    report('已导入旅人与潜能，秘纹保持不变')
  }
  return <section className="space-y-4">
    <div className="grid gap-2 sm:grid-cols-3">
      {(['element','style','power'] as const).map((key,i) => <label key={key} className="text-xs font-semibold text-dim">{t(['属性','流派','强度'][i])}
        <select className="mt-1 block w-full rounded-md border border-line bg-panel p-2 text-sm font-normal text-ink" value={tags[key] ?? ''} onChange={e => change({tags:{...tags,[key]:e.target.value}})}>
          <option value="">—</option>{[ELEMENT_KEYS.map(k=>ELEMENTS[k].name),STYLES,POWERS][i].map(v=><option key={v} value={v}>{t(key==='power'?powerLabel(v):v)}</option>)}
        </select></label>)}
    </div>
    <div className="flex flex-wrap gap-2">{SCENES.map(s=>{
      const list = tags.scene ?? []
      return <button key={s} type="button" className={option} aria-pressed={list.includes(s)} onClick={()=>change({tags:{...tags,scene:list.includes(s)?list.filter(x=>x!==s):[...list,s]}})}>{t(s)}</button>
    })}</div>
    <label className="block text-xs font-semibold text-dim">{t('原攻略链接')}<input type="url" pattern="https?://.+" className="mt-1 block w-full rounded-md border border-line bg-panel p-2 text-sm font-normal text-ink" value={team.sourceUrl ?? ''} onChange={e=>change({sourceUrl:e.target.value})} /></label>
    <div className="rounded-lg border border-line bg-sunk p-3">
      <label className="block font-bold" htmlFor="formation-code">{t('无秘纹预设码')}</label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input id="formation-code" className="min-w-0 flex-1 basis-52 rounded border border-line bg-panel px-2 py-2 font-mono text-sm" value={input ?? code} onFocus={e=>e.target.select()} onChange={e=>{setInput(e.target.value); report('')}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();importCode()}}} />
        <button type="button" className="rounded-md bg-brand px-4 py-2 font-semibold text-white" onClick={importCode}>{t('一键导入')}</button>
        {input !== null && <button type="button" className={option} onClick={()=>{setInput(null); report('')}}>{t('取消')}</button>}
      </div>
      {message && <p className="mt-1 text-xs" role="status">{t(message)}</p>}
    </div>
    <div className="rounded-lg border border-brand/35 bg-sunk p-3" data-testid="pattern-preset-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="font-bold" htmlFor="formation-pattern-code">{t('有秘纹预设码')}</label>
        <button type="button" data-testid="generate-pattern-code" className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-white" onClick={generatePatternCode}>{t('生成有秘纹预设码')}</button>
      </div>
      <input id="formation-pattern-code" data-testid="admin-pattern-preset-code" readOnly className="mt-2 block w-full rounded border border-line bg-panel px-2 py-2 font-mono text-sm break-all" value={patternCode} placeholder={t('请先选好三名旅人与六张秘纹')} />
      <p className="mt-1 text-[11px] leading-relaxed text-dim">{t('官方布局：原有无秘纹码 27 字节 + 秘纹扩展段（六张秘纹 SID）+ 音符目标段。六个目标协奏等级会换算成最小目标音符数量，由官方规则反算得到；不写入自定义等级字节。')}</p>
    </div>
    <h3 className="font-bold">{t('上场旅人与潜能')} · {t('潜能总等级')} {potTotal(team)}</h3>
    <div className={grid} style={{ maxWidth: 780 }}>{members.map((m,i)=>tile('chars',i,m))}</div>
    <div className={grid} style={{ maxWidth: 780 }}>{members.map((m,i)=><button type="button" key={i} disabled={!m} aria-pressed={i===active} className={cx(option, i === active && 'font-bold text-accent ring-2 ring-inset ring-brand')} onClick={()=>focus(i)}>{m && t(m.name)} · {t('潜能')}  {potTotal({id:team.id,pots:[team.pots?.[i] ?? {}]})}</button>)}</div>
    {member && <div className="grid justify-center gap-2 rounded-lg bg-sunk p-2"
      style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 116px), 1fr))' }}>{member.potentials.filter(p => ids.includes(p.potId) && !p.flow?.startsWith(oppositeFlow)).map(p=>{
      const level = Number(levels[p.name] ?? 0)
      const set = (value:number) => {
        const next = {...levels}
        if (value) next[p.name] = value
        else delete next[p.name]
        change({pots:[0,1,2].map(i=>i===active?next:team.pots?.[i] ?? {})})
      }
      return <div key={p.potId} className="w-full min-w-0 justify-self-center rounded-md border border-line bg-panel p-1 text-center" style={{ maxWidth: 128 }} title={tx(p.desc)}>
        <div className="mx-auto mb-1 w-full" style={{ maxWidth: 104 }}><PotCard pot={p} name={p.name} level={level} /></div>
        <div className="flex items-center justify-center gap-1"><button type="button" className={option} disabled={!level} onClick={()=>set(level-1)}>−</button><b className="w-6 text-accent">{level}</b><button type="button" className={option} disabled={level >= (isCore(p) ? 1 : 6)} onClick={()=>set(level+1)}>+</button></div>
      </div>
    })}</div>}

    <div className="grid gap-4 md:grid-cols-2">{[0,2].map(n=><div key={n} className="space-y-2">{groups.slice(n,n+2).map((group,i)=><div key={group}>
      <h3 className="mb-2 font-bold">{t(names[n+i])}</h3><div className={i?'grid grid-cols-5 gap-1 mx-auto':grid} style={{ maxWidth: 400 }}>{Array.from({length:i?5:3},(_,j)=>tile(group,j,discs.find(x=>x.id===team[group]?.[j])))}</div>
    </div>)}</div>)}</div>
    <div className="rounded-lg border border-line bg-sunk p-3" data-testid="harmony-level-editor">
      <h3 className="font-bold">{t('秘纹协奏效果 · 有秘纹预设码')}</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-dim">{t('管理员可设定六个目标协奏等级（1–5），有秘纹预设码会立即更新。顺序固定为：主位1的第一个协奏、主位2的第一个协奏、主位3的第一个协奏、主位1的第二个协奏、主位2的第二个协奏、主位3的第二个协奏。默认 333222；生成时换算为能达到目标的最低音符数量。')}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {HARMONY_SLOTS.map((slot, index) => {
          const pat = discs.find(p => p.id === team.mainPatterns?.[slot.mainIndex])
          const hn = pat?.harmony?.[slot.hk === 'h1' ? 0 : 1]?.name
          return <label key={index} className="block min-w-0 rounded-md border border-line bg-panel p-2 text-xs text-dim">
            <span className="block font-semibold text-ink">{f('协奏 {n}', { n: index + 1 })} · {slot.hk.toUpperCase()}</span>
            <span className="block truncate" title={pat ? t(pat.name) : ''}>{f('主位 {n}', { n: slot.mainIndex + 1 })} · {pat ? t(pat.name) : t('未选择')}</span>
            <span className="mb-1 block truncate text-[11px]">{hn ? t(hn) : '—'}</span>
            <select data-testid={`harmony-level-${index}`} className="h-8 w-full rounded border border-line bg-sunk px-2 text-sm text-ink" value={harmonyLevels[index]} onChange={e => { report(''); const next = harmonyLevels.slice(); next[index] = Number(e.target.value); change({ harmonyLevels: next }) }}>
              {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{f('{n} 档', { n })}</option>)}
            </select>
          </label>
        })}
      </div>
      <p className="mt-2 text-xs">{t('当前目标协奏等级序列：')}<code data-testid="harmony-level-sequence" className="font-mono font-bold text-accent">{harmonyLevels.join('')}</code></p>
    </div>
    {slot && <dialog ref={el=>{if(el&&!el.open)el.showModal()}} onCancel={()=>pick(undefined)} style={{ width: 'min(860px, 94vw)', maxHeight: '82dvh', overflowY: 'auto' }} className="m-auto rounded-xl border border-line bg-panel text-ink backdrop:bg-black/50">
      <div className="sticky top-0 space-y-2 bg-panel p-3">
        <h3 className="font-bold">{t(slot.group === 'chars' ? '选择旅人' : '选择秘纹')}</h3>
        <div className="flex gap-2"><input autoFocus className="min-w-0 flex-1 rounded border border-line bg-sunk px-2" placeholder={t('搜索')} value={query} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} onChange={e=>search(e.target.value)} />
          <button type="button" className={option} onClick={()=>assign(null)}>{t('清空')}</button><button type="button" className={option} onClick={()=>pick(undefined)}>{t('关闭')}</button></div>
        <div className="flex flex-wrap gap-1">{['',...ELEMENT_KEYS,...(slot.group==='chars'?[]:['none'])].map(k=><button key={k} type="button" className={option} aria-pressed={element===k} onClick={()=>filter(k)}>{t(k===''?'全部':k==='none'?'无':ELEMENTS[k as keyof typeof ELEMENTS].name)}</button>)}</div>
      </div>
      <div className="grid gap-2 p-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 84px), 1fr))' }}>{options.filter(x=>(!element||x.element===element)&&(x.name+t(x.name)).toLowerCase().includes(query.trim().toLowerCase())).map(x=><button key={x.id} type="button" className={cx(option,'min-w-0 disabled:opacity-40')} style={{ padding: 4, fontSize: 12, overflowWrap: 'anywhere' }} disabled={chosen?.includes(x.id)} onClick={()=>assign(x.id)}>
        {x.portrait && <img className="mx-auto mb-1 aspect-square w-full rounded object-cover" style={{ maxWidth: 80 }} src={'/'+x.portrait} alt="" loading="lazy" />}{t(x.name)}</button>)}</div>
    </dialog>}
  </section>
}
