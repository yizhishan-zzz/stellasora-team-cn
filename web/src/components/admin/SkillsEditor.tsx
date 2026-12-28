import { useEffect, useState } from 'react'
import type { Build, Character } from '../../lib/types'
import { t } from '../../lib/i18n'
import { cx } from '../ui'

const SKILLS = [['normal', '普攻'], ['main', '主控技'], ['support', '援护技'], ['ult', '绝招']] as const
type SkillKey = typeof SKILLS[number][0]
const button = 'rounded-md border border-line px-2.5 py-1.5 text-xs font-semibold hover:border-brand disabled:opacity-50'
const input = 'block w-full rounded-md border border-line bg-panel px-2 py-1.5 text-sm text-ink focus:border-brand focus:outline-none'
const clamp = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(1, Math.min(10, n)) : 1 }
type EditBuild = { name: string; desc: string; skills: Partial<Record<SkillKey, number>> }

export function SkillsEditor({ char, builds, onSave, onDirty }: { char: Character; builds: Build[]; onSave: (list: Build[]) => Promise<void>; onDirty: (v: boolean) => void }) {
  const [rows, setRows] = useState<EditBuild[]>(() => {
    const src = builds.length ? builds : [{ name: t('普攻流'), desc: '', skills: {} }]
    return structuredClone(src).map(b => ({ name: b.name ?? '', desc: b.desc ?? '', skills: { ...(b.skills ?? {}) } }))
  })
  const [dirty, setDirty] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => () => onDirty(false), [onDirty])
  function mark(v: boolean) { setDirty(v); onDirty(v); setMessage(''); setError('') }
  function update(i: number, patch: Partial<EditBuild>) { setRows(rows.map((r, j) => i === j ? { ...r, ...patch } : r)); mark(true) }
  function remove(i: number) { setRows(rows.filter((_, j) => j !== i)); mark(true) }
  function add() { setRows([...rows, { name: '', desc: '', skills: {} }]); mark(true) }
  function copy(i: number) {
    const src = rows[i]
    const next = [...rows]
    next.splice(i + 1, 0, { name: ((src.name || t('加点')) + t('（副本）')).slice(0, 12), desc: src.desc || '', skills: { ...src.skills } })
    setRows(next); mark(true)
  }
  function fill(i: number, v: number) { update(i, { skills: { normal: v, main: v, support: v, ult: v } }) }
  function setSkill(i: number, key: SkillKey, raw: string) {
    const skills = { ...rows[i].skills }
    if (raw.trim() === '') delete skills[key]
    else skills[key] = clamp(raw)
    update(i, { skills })
  }
  async function save() {
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    try {
      const out: Build[] = rows
        .filter(b => (b.name || '').trim() || (b.desc || '').trim() || Object.keys(b.skills || {}).length)
        .map(b => ({ name: (b.name || '').trim() || t('加点'), desc: (b.desc || '').trim().slice(0, 100), skills: Object.fromEntries(Object.entries(b.skills || {}).map(([k, v]) => [k, clamp(v)])) }))
      await onSave(out)
      setRows(out.length ? structuredClone(out).map(b => ({ name: b.name ?? '', desc: b.desc ?? '', skills: { ...(b.skills ?? {}) } })) : [])
      setDirty(false); onDirty(false); setMessage('技能加点已保存，旅人页即时生效')
    } catch (e) { setError(t('保存失败：') + (e instanceof Error ? e.message : String(e))) }
    finally { setBusy(false) }
  }
  return <section aria-label={t('技能加点编辑')}>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <button type="button" className={button} onClick={add}>{t('＋ 添加流派')}</button>
      <span className="text-xs text-dim">{t('流派名最多 12 字，简介最多 100 字；四个技能等级均为 1–10。')}</span>
    </div>
    {!rows.length && <p className="mb-3 rounded border border-dashed border-line py-5 text-center text-xs text-dim">{t('还没有技能加点。点「添加流派」新建，保存后才会写入。')}</p>}
    <div className="space-y-3">
      {rows.map((b, i) => <article key={i} data-build-index={i} className="rounded-lg border border-line bg-sunk/25 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label={t('流派名')} maxLength={12} className={cx(input, 'min-w-36 flex-1 font-semibold')} placeholder={t('流派名（如：普攻流）')} value={b.name} onChange={e => update(i, { name: e.target.value })} />
          <button type="button" className={button} onClick={() => copy(i)}>{t('＋ 复制流派')}</button>
          <button type="button" className={cx(button, '!border-[#d1435b]/40 !text-[#c2324a] dark:!text-[#ff9aab]')} onClick={() => remove(i)}>{t('删除')}</button>
        </div>
        <div className="my-2 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] text-dim">{t('一键设置')}</span>
          {[10, 6, 1].map(v => <button key={v} type="button" className={cx(button, '!px-2 !py-1')} onClick={() => fill(i, v)}>{t('全部')} {v}</button>)}
        </div>
        <input aria-label={t('流派简介')} maxLength={100} className={cx(input, 'mb-2')} placeholder={t('这个流派的简介（100 字以内）')} value={b.desc} onChange={e => update(i, { desc: e.target.value.slice(0, 100) })} />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SKILLS.map(([key, label]) => <label key={key} className="block text-[11px] font-semibold text-dim">{t(label)}
            <input type="number" inputMode="numeric" min={1} max={10} step={1} className={cx(input, 'mt-1 tabular-nums')} placeholder="1–10" value={b.skills[key] ?? ''} onChange={e => setSkill(i, key, e.target.value)} />
          </label>)}
        </div>
      </article>)}
    </div>
    <div className="sticky bottom-0 mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-panel py-2">
      <span role="status" className="mr-auto text-xs text-accent">{message && t(message)}</span>
      {error && <span role="alert" className="mr-auto max-w-full text-xs text-[#d1435b]">{error}</span>}
      <button type="button" className={cx(button, 'border-brand bg-brand !text-white')} disabled={!dirty || busy} onClick={() => void save()}>{t(busy ? '保存中…' : '保存技能加点')}</button>
    </div>
  </section>
}
