import { useEffect, useMemo, useRef, useState } from 'react'
import type { Character, Pattern, PotentialCfg, Team } from '../../lib/types'
import { f, t } from '../../lib/i18n'
import { DEFAULT_HARMONY_LEVELS, normalizeHarmonyLevels, packPatternPresetCode, packPreset, potTotal } from '../../lib/game'
import { createTeam, deleteTeam, importTeams, updateTeam } from '../../lib/teams-store'
import { updateDataCache } from '../../lib/data'
import { beijingDateSlash } from '../../lib/updates'
import { Formation } from './Formation'
import { Stars, cx } from '../ui'

const button = 'rounded-md border border-line px-3 py-2 text-xs font-semibold hover:border-brand disabled:opacity-50 disabled:cursor-not-allowed'
const input = 'mt-1 block w-full rounded-md border border-line bg-panel p-2 text-sm text-ink focus:border-brand focus:outline-none'

function blankTeam(): Team {
  const id = 't_' + crypto.randomUUID()
  return {
    id, name: '', description: '', presetCode: '', patternPresetCode: '', harmonyLevels: [...DEFAULT_HARMONY_LEVELS], sourceUrl: '', date: beijingDateSlash(), updatedAt: Date.now(), isRecommended: false,
    tags: { element: '', style: '', power: '', scene: [] },
    chars: [null, null, null], pots: [{}, {}, {}],
    mainPatterns: Array(3).fill(null), subPatterns: Array(3).fill(null), mainBackup: Array(5).fill(null), subBackup: Array(5).fill(null),
  }
}
function downloadTeams(rows: Team[]) {
  const blob = new Blob([JSON.stringify({ teams: rows, updatedAt: new Date().toISOString() }, null, 2) + '\n'], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = 'preset-teams.json'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function TeamsEditor({ teams, chars, patterns, cfg, teamId, onDirty, source }: {
  teams: Team[]; chars: Character[]; patterns: Pattern[]; cfg: PotentialCfg; teamId: string | null
  onDirty: (v: boolean) => void; source?: string
}) {
  const initial = teamId ? teams.find(x => x.id === teamId) : undefined
  const [rows, setRows] = useState<Team[]>(() => structuredClone(teams))
  const [current, setCurrent] = useState<Team | null>(() => initial ? structuredClone(initial) : null)
  const [creating, setCreating] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'preset' | 'missing'>('all')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => { setRows(structuredClone(teams)) }, [teams])
  useEffect(() => () => onDirty(false), [onDirty])
  function mark(v: boolean) { setDirty(v); onDirty(v) }

  const visible = useMemo(() => rows.filter(team => {
    const has = !!(team.presetCode?.trim() || (team.chars?.filter(Boolean).length === 3))
    if (filter === 'preset' && !has) return false
    if (filter === 'missing' && has) return false
    const hay = [team.name, team.description, team.tags?.element, team.tags?.style, team.id, ...(team.chars ?? []).filter(Boolean)].join(' ').toLowerCase()
    return hay.includes(query.trim().toLowerCase())
  }), [rows, filter, query])

  function guard() { return !dirty || window.confirm(t('放弃未保存的修改？')) }
  function choose(team: Team) {
    if (!guard()) return
    setCurrent(structuredClone(team)); setCreating(false); mark(false); setMessage(''); setError('')
  }
  function startNew() {
    if (!guard()) return
    setCurrent(blankTeam()); setCreating(true); mark(false); setMessage(''); setError('')
  }
  function change(next: Team) { setCurrent(next); mark(true); setMessage(''); setError('') }

  async function save() {
    if (!current || busy) return
    const title = String(current.name ?? '').trim()
    if (!title) { setError(t('标题不能为空')); return }
    const chosen = current.chars ?? []
    if (chosen.filter(Boolean).length !== 3 || new Set(chosen).size !== 3) { setError(t('请选择三名不同的旅人（主控 + 两名援护）')); return }
    setBusy('save'); setError(''); setMessage('')
    try {
      const next: Team = { ...structuredClone(current), name: title, description: current.description ?? '', presetCode: current.presetCode?.trim() || packPreset(current, chars, cfg), date: beijingDateSlash(), updatedAt: Date.now(), isRecommended: !!current.isRecommended }
      next.harmonyLevels = normalizeHarmonyLevels(current.harmonyLevels)
      // 保存时总是按当前六张秘纹与六位协奏等级生成并持久化，不保存过期码。
      next.patternPresetCode = packPatternPresetCode(next.presetCode ?? '', next.mainPatterns ?? [], next.subPatterns ?? [], patterns, next.harmonyLevels)
      const saved = creating ? await createTeam(next) : await updateTeam(next)
      const list = creating ? [...rows, saved] : rows.map(x => x.id === saved.id ? saved : x)
      setRows(list); setCurrent(structuredClone(saved)); setCreating(false); mark(false)
      updateDataCache('preset-teams', { teams: list, updatedAt: new Date().toISOString(), source: 'd1' })
      setMessage('已保存到 D1（SQLite）')
    } catch (e) { setError(t('保存失败：') + (e instanceof Error ? e.message : String(e))) }
    finally { setBusy('') }
  }
  async function remove(team = current) {
    if (!team || creating) return
    if (!window.confirm(f('确定删除配队「{name}」？此操作会立即写入 D1。', { name: team.name || team.id }))) return
    setBusy('delete'); setError(''); setMessage('')
    try {
      await deleteTeam(team.id)
      const list = rows.filter(x => x.id !== team.id)
      setRows(list); setCurrent(null); mark(false)
      updateDataCache('preset-teams', { teams: list, updatedAt: new Date().toISOString(), source: 'd1' })
      setMessage('已从 D1 删除')
    } catch (e) { setError(t('删除失败：') + (e instanceof Error ? e.message : String(e))) }
    finally { setBusy('') }
  }
  async function importJson(file: File) {
    setBusy('import'); setError(''); setMessage('')
    try {
      const raw = JSON.parse(await file.text())
      const incoming = Array.isArray(raw) ? raw : raw?.teams
      if (!Array.isArray(incoming) || !incoming.length) throw new Error(t('JSON 中没有 teams 数组'))
      if (!window.confirm(f('导入 {n} 支配队到 D1（按 id 合并/覆盖）？', { n: incoming.length }))) return
      const result = await importTeams(incoming)
      const byId = new Map(rows.map(x => [x.id, x]))
      result.teams.forEach(x => byId.set(x.id, x))
      const list = [...byId.values()]
      setRows(list); mark(false)
      updateDataCache('preset-teams', { teams: list, updatedAt: new Date().toISOString(), source: 'd1' })
      setMessage(f('已导入 {n} 支配队到 D1', { n: result.count }))
    } catch (e) { setError(t('导入失败：') + (e instanceof Error ? e.message : String(e))) }
    finally { setBusy(''); if (fileRef.current) fileRef.current.value = '' }
  }

  return <div className="min-w-0">
    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
      <span className="rounded-full bg-sunk px-2 py-1 text-dim">{t('数据源：')}{source === 'json' ? t('静态 JSON 兜底（只读）') : 'D1 SQLite API'}</span>
      <button type="button" className={button} onClick={startNew}>{t('＋ 新建配队')}</button>
      <button type="button" className={button} disabled={!!busy} onClick={() => fileRef.current?.click()}>{t('导入 preset JSON 到 D1')}</button>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void importJson(f) }} />
      <button type="button" className={button} onClick={() => downloadTeams(rows)}>{t('导出 JSON')}</button>
    </div>
    {source === 'json' && <p className="mb-2 rounded border border-[#e2a23b]/60 bg-[#ffc13d]/10 px-3 py-2 text-xs">{t('当前显示静态兜底数据。写入前请确认 Pages Function 与 D1 绑定可用；本地 Vite 使用 SQLite mock。')}</p>}
    <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(200px,0.9fr)_minmax(0,2.6fr)]">
      <aside className="min-w-0">
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] md:grid-cols-1">
          <input type="search" className="h-9 rounded-md border border-line bg-panel px-2.5 text-sm" aria-label={t('搜索配队')} placeholder={t('搜索配队名 / 旅人 / 标签')} value={query} onChange={e => setQuery(e.target.value)} />
          <select className="h-9 rounded-md border border-line bg-panel px-2 text-xs" aria-label={t('筛选配队')} value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
            <option value="all">{t('全部配队')}</option><option value="preset">{t('已有预设码')}</option><option value="missing">{t('缺少预设码')}</option>
          </select>
        </div>
        <p className="my-2 text-xs text-dim">{t('当前')} {visible.length} / {rows.length}</p>
        <div data-testid="admin-team-list" className="max-h-52 overflow-y-auto rounded-lg border border-line bg-panel md:h-[56dvh] md:max-h-[640px]">
          {visible.map(team => {
            const lead = chars.find(c => c.id === team.chars?.[0])
            return <button key={team.id} type="button" aria-pressed={current?.id === team.id && !creating} onClick={() => choose(team)} className="flex w-full items-center gap-2 border-b border-line p-2 text-left hover:bg-sunk aria-pressed:bg-brand/15">
              {lead?.portrait ? <img src={'/' + lead.portrait} alt="" loading="lazy" decoding="async" className="size-9 shrink-0 rounded object-cover" /> : <span className="grid size-9 shrink-0 place-items-center rounded bg-sunk text-dim">{t('队')}</span>}
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{team.name || team.id}</span><span className="block truncate text-[11px] text-dim">{team.tags?.element ? t(team.tags.element) : '—'} · {team.date || '—'} · {t('潜能')} {potTotal(team)}</span></span>
            </button>
          })}
          {!visible.length && <p className="p-3 text-sm text-dim">{t('没有符合条件的结果')}</p>}
        </div>
      </aside>
      <div className="min-w-0 rounded-xl border border-line bg-panel p-2 sm:p-4">
        {current ? <form className="space-y-3" onSubmit={e => { e.preventDefault(); void save() }}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-sunk px-2 py-1 text-xs text-dim">{creating ? t('新建配队') : current.id}</span>
            <strong className="min-w-0 break-words text-base">{current.name || t('未命名配队')}</strong>
            {!creating && <button type="button" className={cx(button, 'ml-auto !border-[#d1435b]/40 !text-[#c2324a] dark:!text-[#ff9aab]')} disabled={!!busy} onClick={() => void remove()}>{t('删除配队')}</button>}
          </div>
          <label className="block text-xs font-semibold text-dim">{t('标题')}<input required maxLength={80} className={input} value={current.name ?? ''} onChange={e => change({ ...current, name: e.target.value })} /></label>
          <Formation key={current.id} team={current} chars={chars} discs={patterns} cfg={cfg} update={change} />
          <label className="block text-xs font-semibold text-dim">{t('队伍简介')}<textarea rows={7} className={cx(input, 'min-h-28 resize-y leading-7')} value={current.description ?? ''} onChange={e => change({ ...current, description: e.target.value })} /></label>
          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-panel py-2">
            <span role="status" className="mr-auto text-xs text-accent">{message && t(message)}</span>
            {error && <span role="alert" className="mr-auto max-w-full text-xs text-[#d1435b]">{error}</span>}
            {dirty && <button type="button" className={button} disabled={!!busy} onClick={() => { if (creating) { setCurrent(null); mark(false) } else { const orig = rows.find(x => x.id === current.id); if (orig) choose(orig) } }}>{t('取消修改')}</button>}
            <button type="submit" disabled={!dirty || !!busy || source === 'json'} className={cx(button, 'border-brand bg-brand text-white')}>{t(busy === 'save' ? '保存中…' : '保存到 D1')}</button>
          </div>
        </form> : <div className="py-16 text-center text-sm text-dim"><p>{t('选择左侧配队开始编辑，或新建一支队伍。')}</p><p className="mt-2 text-xs">{t('保存直接调用 /api/teams（Cloudflare D1 / 本地 SQLite）。')}</p></div>}
      </div>
    </div>
  </div>
}
