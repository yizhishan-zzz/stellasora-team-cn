import { useEffect, useMemo, useState } from 'react'
import type { Build, Character, EmblemAttr, DataFiles } from '../../lib/types'
import { t } from '../../lib/i18n'
import { updateDataCache } from '../../lib/data'
import { saveDocument } from '../../lib/content-store'
import { emblemConfigs } from '../../lib/emblem'
import { SkillsEditor } from './SkillsEditor'
import { EmblemsEditor, type RawEmblemConfig } from './EmblemsEditor'
import { ElIcon, Stars, cx } from '../ui'

type AdminCharacterData = Pick<DataFiles, 'characters' | 'char-builds' | 'char-emblems' | 'emblems' | 'char-meta'>
type Mode = 'skills' | 'emblems'
type Filter = 'all' | 'skills' | 'emblems' | 'unconfigured'

export function CharacterEditor({ data, initialCharId, onDirty }: { data: AdminCharacterData; initialCharId?: string | null; onDirty: (v: boolean) => void }) {
  const chars = data.characters.characters
  const builds = data['char-builds'].builds ?? {}
  const emblems = data['char-emblems'].emblems ?? {}
  const attrs: EmblemAttr[] = data.emblems.attrs ?? []
  const charMeta = data['char-meta']?.chars ?? {}
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (initialCharId && chars.some(c => c.id === initialCharId)) return initialCharId
    return chars[0]?.id ?? null
  })
  const [mode, setMode] = useState<Mode>('skills')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [childDirty, setChildDirty] = useState(false)
  const [metaBusy, setMetaBusy] = useState(false)
  const [metaMessage, setMetaMessage] = useState('')
  const [metaError, setMetaError] = useState('')
  useEffect(() => () => onDirty(false), [onDirty])
  function childMark(v: boolean) { setChildDirty(v); onDirty(v) }
  function guard() { return !childDirty || window.confirm(t('放弃当前旅人未保存的修改？')) }
  const selected = chars.find(c => c.id === selectedId) ?? null

  const visible = useMemo(() => chars.filter(c => {
    const hasSkills = (builds[c.id]?.length ?? 0) > 0
    const hasEmblems = emblemConfigs(emblems[c.id]).length > 0
    if (filter === 'skills' && !hasSkills) return false
    if (filter === 'emblems' && !hasEmblems) return false
    if (filter === 'unconfigured' && (hasSkills || hasEmblems)) return false
    return [c.name, t(c.name), c.id, c.element, c.role].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  }), [chars, builds, emblems, filter, query])

  async function saveSkills(charId: string, list: Build[]) {
    const next = { ...builds }
    if (list.length) next[charId] = list; else delete next[charId]
    const payload = { builds: next, updatedAt: new Date().toISOString() }
    const result = await saveDocument('char-builds', payload)
    payload.updatedAt = result.updatedAt || payload.updatedAt
    updateDataCache('char-builds', payload)
  }
  async function saveEmblems(charId: string, list: RawEmblemConfig[]) {
    const next: Record<string, unknown> = { ...emblems }
    if (list.length) next[charId] = list; else delete next[charId]
    const payload = { emblems: next, updatedAt: new Date().toISOString() }
    const result = await saveDocument('char-emblems', payload)
    payload.updatedAt = result.updatedAt || payload.updatedAt
    updateDataCache('char-emblems', payload)
  }
  async function toggleStrengthened(charId: string) {
    if (metaBusy) return
    setMetaBusy(true); setMetaMessage(''); setMetaError('')
    const next = { ...charMeta, [charId]: { ...(charMeta[charId] ?? {}), strengthened: !charMeta[charId]?.strengthened } }
    try {
      const payload = { chars: next, updatedAt: new Date().toISOString() }
      const result = await saveDocument('char-meta', payload)
      payload.updatedAt = result.updatedAt || payload.updatedAt
      updateDataCache('char-meta', payload)
      setMetaMessage(t(next[charId].strengthened ? '已设为已加强，公开图鉴与详情立即生效' : '已设为未加强，公开图鉴与详情立即生效'))
    } catch (e) { setMetaError(t('保存失败：') + (e instanceof Error ? e.message : String(e))) }
    finally { setMetaBusy(false) }
  }
  function selectChar(id: string) { if (id === selectedId || !guard()) return; setSelectedId(id); setChildDirty(false); onDirty(false) }
  function switchMode(next: Mode) { if (next === mode || !guard()) return; setMode(next); setChildDirty(false); onDirty(false) }

  return <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(220px,0.9fr)_minmax(0,2.7fr)]">
    <aside className="min-w-0">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto] md:grid-cols-1">
        <input type="search" className="h-9 rounded-md border border-line bg-panel px-2.5 text-sm" aria-label={t('搜索旅人')} placeholder={t('搜索旅人名称 / 属性 / ID')} value={query} onChange={e => setQuery(e.target.value)} />
        <select className="h-9 rounded-md border border-line bg-panel px-2 text-xs" aria-label={t('筛选旅人图鉴')} value={filter} onChange={e => setFilter(e.target.value as Filter)}>
          <option value="all">{t('全部旅人')}</option><option value="skills">{t('已有技能加点')}</option><option value="emblems">{t('已有纹章配置')}</option><option value="unconfigured">{t('尚未配置')}</option>
        </select>
      </div>
      <p className="my-2 text-xs text-dim">{t('当前')} {visible.length} / {chars.length}</p>
      <div data-testid="admin-character-list" className="max-h-64 overflow-y-auto rounded-lg border border-line bg-panel md:h-[56dvh] md:max-h-[640px]">
        {visible.map(c => {
          const bc = builds[c.id]?.length ?? 0, ec = emblemConfigs(emblems[c.id]).length
          return <button key={c.id} data-char-id={c.id} type="button" aria-pressed={selectedId === c.id} onClick={() => selectChar(c.id)} className="flex w-full items-center gap-2 border-b border-line p-2 text-left hover:bg-sunk aria-pressed:bg-brand/15">
            {c.portrait ? <img src={'/' + c.portrait} alt="" loading="lazy" decoding="async" className="size-10 shrink-0 rounded-md object-cover" /> : <span className="grid size-10 shrink-0 place-items-center rounded-md bg-sunk text-dim">{t(c.name).slice(0, 1)}</span>}
            <ElIcon el={c.element} size={16} />
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{t(c.name)}</span><span className="block truncate text-[11px] text-dim">{t('技能加点')} {bc} · {t('纹章')} {ec}</span></span>
          </button>
        })}
        {!visible.length && <p className="p-3 text-sm text-dim">{t('没有符合条件的结果')}</p>}
      </div>
    </aside>
    <div className="min-w-0 rounded-xl border border-line bg-panel p-2 sm:p-4">
      {selected ? <>
        <header className="mb-3 flex flex-wrap items-center gap-3 border-b border-line pb-3">
          {selected.portrait ? <img src={'/' + selected.portrait} alt={t(selected.name)} loading="eager" decoding="async" className="size-16 shrink-0 rounded-xl border border-line object-cover sm:size-20" /> : null}
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-center gap-2 text-lg font-bold"><ElIcon el={selected.element} size={20} />{t(selected.name)}<Stars n={selected.rarity} /></h3>
            <p className="mt-1 text-xs text-dim">{selected.id} · {t('以下修改保存后立即显示在公开旅人页')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-dim">{t('加强状态')}</span>
              <button type="button" data-testid="admin-strengthened" title={t('点击切换加强状态，保存后公开图鉴与详情立即生效')} aria-pressed={!!charMeta[selected.id]?.strengthened} disabled={metaBusy} onClick={() => void toggleStrengthened(selected.id)} className={cx('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors disabled:opacity-50', charMeta[selected.id]?.strengthened ? 'border-brand bg-brand text-white' : 'border-line bg-panel text-dim hover:border-brand')}>
                {t(charMeta[selected.id]?.strengthened ? '已加强' : '未加强')}
              </button>
              <span role="status" className="text-[11px] text-accent">{metaMessage}</span>
              {metaError && <span role="alert" className="text-[11px] text-[#d1435b]">{metaError}</span>}
            </div>
          </div>
          <div className="ml-auto flex flex-wrap gap-1.5" role="tablist" aria-label={t('编辑内容')}>
            <button type="button" role="tab" aria-selected={mode === 'skills'} className={cx('rounded-md border px-3 py-1.5 text-xs font-semibold', mode === 'skills' ? 'border-brand bg-brand text-white' : 'border-line hover:border-brand')} onClick={() => switchMode('skills')}>{t('技能加点')} ({builds[selected.id]?.length ?? 0})</button>
            <button type="button" role="tab" aria-selected={mode === 'emblems'} className={cx('rounded-md border px-3 py-1.5 text-xs font-semibold', mode === 'emblems' ? 'border-brand bg-brand text-white' : 'border-line hover:border-brand')} onClick={() => switchMode('emblems')}>{t('纹章配置')} ({emblemConfigs(emblems[selected.id]).length})</button>
          </div>
        </header>
        {mode === 'skills'
          ? <SkillsEditor key={selected.id + ':skills'} char={selected} builds={builds[selected.id] ?? []} onSave={list => saveSkills(selected.id, list)} onDirty={childMark} />
          : <EmblemsEditor key={selected.id + ':emblems'} char={selected} raw={emblems[selected.id]} attrs={attrs} onSave={list => saveEmblems(selected.id, list)} onDirty={childMark} />}
      </> : <p className="py-16 text-center text-sm text-dim">{t('请选择一名旅人开始编辑。')}</p>}
    </div>
  </div>
}
