import { useEffect, useMemo, useState } from 'react'
import type { Character, EmblemAttr, EmblemEntry } from '../../lib/types'
import { emblemConfigs } from '../../lib/emblem'
import { f, t } from '../../lib/i18n'
import { cx } from '../ui'

const LEVELS = [{ key: 'lv70', label: 'Lv70' }, { key: 'lv80', label: 'Lv80' }, { key: 'lv90', label: 'Lv90' }] as const
type LevelKey = typeof LEVELS[number]['key']
type EditEntry = { id: string; tier?: number; pot?: string; lv?: number }
type EditConfig = { name: string; desc: string; levels: Record<LevelKey, (EditEntry | null)[]> }
export type RawEmblemConfig = { name: string; desc: string; levels: Partial<Record<LevelKey, EmblemEntry[]>> }
const GROUPS = ['基础', '大基础', '暴击', '伤害', '特殊', '其他']
const MAX_CONFIGS = 8
const MAX_SLOTS = 4
const button = 'rounded-md border border-line px-2.5 py-1.5 text-xs font-semibold hover:border-brand disabled:opacity-50 disabled:cursor-not-allowed'
const input = 'block w-full min-w-0 rounded-md border border-line bg-panel px-2 py-1.5 text-sm text-ink focus:border-brand focus:outline-none'
const small = 'h-8 min-w-0 w-full rounded border border-line bg-panel px-1.5 text-xs text-ink focus:border-brand focus:outline-none disabled:opacity-45'

const blankLevels = (): Record<LevelKey, (EditEntry | null)[]> => ({ lv70: [null, null, null, null], lv80: [null, null, null, null], lv90: [null, null, null, null] })
const blankConfig = (): EditConfig => ({ name: '', desc: '', levels: blankLevels() })
function toEdit(e: EmblemEntry): EditEntry | null {
  if (typeof e === 'string') return e ? { id: e, tier: 1 } : null
  if (!e || typeof e !== 'object' || !e.id) return null
  return e.id === 'potential' ? { id: e.id, pot: e.pot ?? '', lv: Number(e.lv) || 0 } : { id: e.id, tier: Number(e.tier) || 0 }
}
function fromConfigs(raw: unknown): EditConfig[] {
  const cfgs = emblemConfigs(raw)
  if (!cfgs.length) return [blankConfig()]
  return cfgs.map(c => ({
    name: c.name || '', desc: c.desc || '',
    levels: Object.fromEntries(LEVELS.map(b => {
      const list = (c.levels[b.key] || []).map(toEdit).slice(0, MAX_SLOTS)
      return [b.key, [...list, ...Array(Math.max(0, MAX_SLOTS - list.length)).fill(null)]]
    })) as Record<LevelKey, (EditEntry | null)[]>,
  }))
}

export function EmblemsEditor({ char, raw, attrs, onSave, onDirty }: {
  char: Character; raw: unknown; attrs: EmblemAttr[]; onSave: (list: RawEmblemConfig[]) => Promise<void>; onDirty: (v: boolean) => void
}) {
  const [cfgs, setCfgs] = useState<EditConfig[]>(() => fromConfigs(raw))
  const [dirty, setDirty] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pots = useMemo(() => char.potentials.filter(p => p?.name && p.type !== '核心潜能'), [char])
  const attrMap = useMemo(() => new Map(attrs.map(a => [a.id, a])), [attrs])
  useEffect(() => () => onDirty(false), [onDirty])
  function mark(v: boolean) { setDirty(v); onDirty(v); setMessage(''); setError('') }
  function mutate(fn: (draft: EditConfig[]) => void) {
    const draft = structuredClone(cfgs)
    fn(draft)
    setCfgs(draft); mark(true)
  }
  function attrsFor(lv: LevelKey) { return attrs.filter(a => (a.brackets ?? []).includes(lv)) }
  function grouped(lv: LevelKey) {
    const available = attrsFor(lv), groups: Record<string, EmblemAttr[]> = {}
    available.forEach(a => { const g = GROUPS.includes(a.group || '') ? a.group! : '其他'; (groups[g] ??= []).push(a) })
    return GROUPS.filter(g => groups[g]?.length).map(g => [g, groups[g]] as const)
  }
  function setEntry(ci: number, lv: LevelKey, slot: number, entry: EditEntry | null) {
    mutate(draft => { draft[ci].levels[lv][slot] = entry })
  }
  function pickAttr(ci: number, lv: LevelKey, slot: number, id: string) {
    const list = cfgs[ci].levels[lv]
    if (!id) { setEntry(ci, lv, slot, null); return }
    if (id !== 'potential' && list.some((x, i) => i !== slot && x?.id === id)) { setError(t('这个词条已经选过了')); return }
    const attr = attrMap.get(id)
    if (id === 'potential') setEntry(ci, lv, slot, { id: 'potential', pot: '', lv: 1 })
    else setEntry(ci, lv, slot, { id, tier: attr?.values?.length ? 1 : 0 })
  }
  function setPot(ci: number, lv: LevelKey, slot: number, name: string) {
    const list = cfgs[ci].levels[lv]
    if (name && list.some((x, i) => i !== slot && x?.id === 'potential' && (x.pot || '') === name)) { setError(t('该潜能已经选过了，换个潜能')); return }
    const e = list[slot]; if (!e || e.id !== 'potential') return
    setEntry(ci, lv, slot, { ...e, pot: name })
  }
  function setTier(ci: number, lv: LevelKey, slot: number, value: number) {
    const e = cfgs[ci].levels[lv][slot]; if (!e) return
    setEntry(ci, lv, slot, e.id === 'potential' ? { ...e, lv: value } : { ...e, tier: value })
  }
  function addConfig() { if (cfgs.length >= MAX_CONFIGS) { setError(t('最多 8 套纹章配置')); return } setCfgs([...cfgs, blankConfig()]); mark(true) }
  function cloneConfig(ci: number) {
    if (cfgs.length >= MAX_CONFIGS) { setError(t('最多 8 套纹章配置')); return }
    const copy = structuredClone(cfgs[ci]); copy.name = ((copy.name || t('配置')) + t('（副本）')).slice(0, 16)
    const next = [...cfgs]; next.splice(ci + 1, 0, copy); setCfgs(next); mark(true)
  }
  function copyLevel(ci: number, fromLv: LevelKey) {
    const src = cfgs[ci].levels[fromLv].filter((x): x is EditEntry => !!x)
    if (!src.length) { setError(t('这一级还没有词条，无法复制到其它等级')); return }
    let skipped = 0
    mutate(draft => {
      for (const b of LEVELS) {
        if (b.key === fromLv) continue
        const avail = attrsFor(b.key)
        const out: EditEntry[] = []
        for (const e of src) {
          if (out.length >= MAX_SLOTS) break
          if (e.id === 'potential') { out.push({ ...e }); continue }
          const a = avail.find(x => x.id === e.id)
          if (!a) { skipped++; continue }
          const tiers = (a.values || []).length || 1
          out.push({ id: e.id, tier: Math.min(Math.max(e.tier || 1, 1), tiers) })
        }
        draft[ci].levels[b.key] = [...out, ...Array(Math.max(0, MAX_SLOTS - out.length)).fill(null)] as (EditEntry | null)[]
      }
    })
    setMessage(skipped ? f('已应用到其它等级（{n} 个词条在该等级不可用，已跳过）', { n: skipped }) : t('已把该等级的纹章应用到其它等级'))
  }
  async function save() {
    if (busy) return
    setError(''); setMessage('')
    for (let ci = 0; ci < cfgs.length; ci++) {
      for (const b of LEVELS) {
        for (const e of cfgs[ci].levels[b.key]) {
          if (!e) continue
          if (e.id === 'potential' && (!e.pot || !e.lv || e.lv < 1 || e.lv > 3)) { setError(f('配置 {n} {level}：请补全潜能及 +1/+2/+3 等级', { n: ci + 1, level: b.label })); return }
          if (e.id !== 'potential' && !attrMap.has(e.id)) { setError(f('配置 {n} {level}：包含未知词条 {id}', { n: ci + 1, level: b.label, id: e.id })); return }
        }
      }
    }
    const out: RawEmblemConfig[] = cfgs.map(c => {
      const levels: Partial<Record<LevelKey, EmblemEntry[]>> = {}
      for (const b of LEVELS) {
        const list = c.levels[b.key].filter((x): x is EditEntry => !!x).slice(0, MAX_SLOTS)
        if (list.length) levels[b.key] = list.map(e => e.id === 'potential' ? { id: 'potential', pot: e.pot || '', lv: Number(e.lv) || 0 } : { id: e.id, tier: Number(e.tier) || 0 })
      }
      return { name: c.name.trim(), desc: c.desc.trim(), levels }
    }).filter(c => Object.keys(c.levels).length || c.name || c.desc)
    setBusy(true)
    try {
      await onSave(out)
      setCfgs(fromConfigs(out)); setDirty(false); onDirty(false); setMessage('纹章配置已保存，旅人页即时生效')
    } catch (e) { setError(t('保存失败：') + (e instanceof Error ? e.message : String(e))) }
    finally { setBusy(false) }
  }

  return <section aria-label={t('纹章配置编辑')}>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <button type="button" className={button} onClick={addConfig}>{t('＋ 新建配置')}</button>
      <span className="text-xs text-dim">{t('每套含 Lv70 / Lv80 / Lv90，每级最多 4 个词条；同一级普通词条不可重复，潜能可多个但不可同名。')}</span>
    </div>
    <div className="space-y-4">
      {cfgs.map((cfg, ci) => <article key={ci} data-emblem-config={ci} className="min-w-0 rounded-xl border border-line bg-sunk/25 p-2 sm:p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label={t('配置名')} maxLength={16} className={cx(input, 'min-w-36 flex-1 font-semibold')} placeholder={t('配置名（如：普攻流）')} value={cfg.name} onChange={e => mutate(d => { d[ci].name = e.target.value })} />
          <button type="button" className={button} onClick={() => cloneConfig(ci)}>{t('复制配置')}</button>
          <button type="button" className={cx(button, '!border-[#d1435b]/40 !text-[#c2324a] dark:!text-[#ff9aab]')} onClick={() => mutate(d => { d.splice(ci, 1) })}>{t('删除')}</button>
        </div>
        <input aria-label={t('配置说明')} maxLength={100} className={cx(input, 'mt-2')} placeholder={t('这套纹章的说明（100 字以内）')} value={cfg.desc} onChange={e => mutate(d => { d[ci].desc = e.target.value.slice(0, 100) })} />
        <div className="mt-3 grid gap-3 xl:grid-cols-3">
          {LEVELS.map(b => <div key={b.key} className="min-w-0 rounded-lg border border-line bg-panel p-2">
            <div className="mb-2 flex items-center justify-between gap-2">
              <b className="text-sm">{b.label}</b>
              <button type="button" className={cx(button, '!px-2 !py-1')} title={t('把这一级的词条复制到其它等级（其它等级不可用的词条会跳过）')} onClick={() => copyLevel(ci, b.key)}>{t('应用到其它等级')}</button>
            </div>
            <div className="space-y-2">
              {cfg.levels[b.key].map((entry, slot) => {
                const attr = entry ? attrMap.get(entry.id) : undefined
                const usedPots = cfg.levels[b.key].map((x, i) => i !== slot && x?.id === 'potential' ? (x.pot || '') : '').filter(Boolean)
                return <div key={slot} className="grid min-w-0 grid-cols-[1.4rem_minmax(0,1fr)_minmax(6.5rem,0.95fr)] items-center gap-1.5" data-emblem-slot={slot}>
                  <span className="grid size-6 place-items-center rounded-full bg-sunk text-[11px] font-bold text-dim">{slot + 1}</span>
                  <select aria-label={`${b.label} ${t('词条')} ${slot + 1}`} className={small} value={entry?.id || ''} onChange={e => pickAttr(ci, b.key, slot, e.target.value)}>
                    <option value="">—</option>
                    {grouped(b.key).map(([group, list]) => <optgroup key={group} label={t(group)}>{list.map(a => <option key={a.id} value={a.id}>{t(a.cn)}</option>)}</optgroup>)}
                  </select>
                  {!entry ? <select disabled className={small} aria-label={`${b.label} ${t('档位')} ${slot + 1}`}><option>—</option></select>
                    : entry.id === 'potential' ? <span className="grid min-w-0 grid-cols-[minmax(0,1fr)_3.4rem] gap-1">
                      <select aria-label={t('选择潜能')} className={small} value={entry.pot || ''} onChange={e => setPot(ci, b.key, slot, e.target.value)}>
                        <option value="">{t('选择潜能')}</option>
                        {pots.map(p => { const used = usedPots.includes(p.name); return <option key={p.potId} value={p.name} disabled={used && p.name !== entry.pot}>{t(p.name)}{used && p.name !== entry.pot ? t('（已选）') : ''}</option> })}
                      </select>
                      <select aria-label={t('潜能加成等级')} className={small} value={entry.lv || 1} onChange={e => setTier(ci, b.key, slot, Number(e.target.value))}>{[1, 2, 3].map(v => <option key={v} value={v}>+{v}</option>)}</select>
                    </span>
                    : <select aria-label={`${b.label} ${t('档位')} ${slot + 1}`} className={small} value={entry.tier || 1} onChange={e => setTier(ci, b.key, slot, Number(e.target.value))}>
                      {(attr?.values || []).map((v, i) => <option key={i} value={i + 1}>{v}</option>)}
                    </select>}
                </div>
              })}
            </div>
          </div>)}
        </div>
      </article>)}
    </div>
    <div className="sticky bottom-0 mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-panel py-2">
      <span role="status" className="mr-auto text-xs text-accent">{message && t(message)}</span>
      {error && <span role="alert" className="mr-auto max-w-full text-xs text-[#d1435b]">{error}</span>}
      <button type="button" className={cx(button, 'border-brand bg-brand !text-white')} disabled={!dirty || busy} onClick={() => void save()}>{t(busy ? '保存中…' : '保存纹章配置')}</button>
    </div>
  </section>
}
