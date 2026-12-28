import { TeamsEditor } from './TeamsEditor'
import { UpdatesEditor } from './UpdatesEditor'
import { CharacterEditor } from './CharacterEditor'
import type { DataFiles } from '../../lib/types'
import { createPortal } from 'react-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useData } from '../../lib/data'
import { t } from '../../lib/i18n'
import { Status, cx } from '../ui'
import { normalizeUpdatesPayload } from '../../lib/updates'
import { getAdminToken, setAdminToken } from '../../lib/api'
import teamIcon from '../../assets/home/team.webp'
import newsIcon from '../../assets/home/news.webp'
import trekkerIcon from '../../assets/home/trekker.webp'

export type AdminKind = 'preset-teams' | 'updates' | 'characters'
const button = 'rounded-md border border-line px-3 py-2 text-xs font-semibold hover:border-brand disabled:opacity-50 disabled:cursor-not-allowed'
const input = 'block w-full rounded-md border border-line bg-panel p-2 text-sm text-ink focus:border-brand focus:outline-none'

export default function AdminPanel({ close, initialKind, teamId, charId }: { close: () => void; initialKind: AdminKind; teamId: string | null; charId?: string | null }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [kind, setKind] = useState<AdminKind>(initialKind)
  const { data, error, retry } = useData(['preset-teams', 'updates', 'characters', 'patterns', 'potential-cfg'], ['char-builds', 'char-emblems', 'emblems', 'char-meta'])
  const [dirty, setDirty] = useState(false)
  const [token, setToken] = useState(getAdminToken)
  const [tokenSaved, setTokenSaved] = useState(false)
  const markDirty = useCallback((v: boolean) => setDirty(v), [])
  const leave = () => !dirty || window.confirm(t('放弃未保存的修改？'))
  useEffect(() => {
    ref.current!.showModal()
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const tabs: { k: AdminKind; label: string; icon: string; count: number | string }[] = data ? [
    { k: 'characters', label: '旅人图鉴', icon: trekkerIcon, count: data.characters.characters.length },
    { k: 'preset-teams', label: '配队方案', icon: teamIcon, count: data['preset-teams'].teams.length },
    { k: 'updates', label: '更新日志', icon: newsIcon, count: normalizeUpdatesPayload(data.updates).entries.length },
  ] : []
  return createPortal(
    <dialog ref={ref} aria-labelledby="admin-heading" onCancel={e => { e.preventDefault(); if (leave()) close() }}
      style={{ width: 'min(1240px, 96vw)', maxWidth: '96vw', maxHeight: '95dvh' }} className="m-auto overflow-y-auto whitespace-normal rounded-2xl border border-line bg-bg text-sm text-ink shadow-xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-sm">
      <div className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-line bg-panel px-4 py-3">
        <div><h2 id="admin-heading" className="text-lg font-bold">{t('站内编辑台')}</h2>
          <p className="mt-1 text-xs text-dim">{t('保存即写入数据源：配队走 D1，图鉴 / 日志走站内数据 API，公开页面即时更新。')}</p></div>
        <button type="button" className={button + ' shrink-0'} onClick={() => { if (leave()) close() }}>{t('关闭')}</button>
      </div>
      {data ? <div className="p-3 sm:p-5">
        <details className="mb-3 rounded-lg border border-line bg-panel p-3 text-xs">
          <summary className="cursor-pointer font-bold text-accent">{t('管理 API 令牌')}{token && ' · ' + t('已配置本机令牌')}</summary>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 basis-60">{t('生产环境 ADMIN_API_TOKEN（仅存本机）')}<input className={input} type="password" autoComplete="off" placeholder={t('本地 mock 可留空')} value={token} onChange={e => { setToken(e.target.value); setTokenSaved(false) }} /></label>
            <button type="button" className={button} onClick={() => { setAdminToken(token.trim()); setTokenSaved(true) }}>{t(tokenSaved ? '已保存至本机' : '保存令牌')}</button>
          </div>
          <p className="mt-2 text-dim">{t('Cloudflare Pages 绑定 ADMIN_API_TOKEN 后，写接口要求请求头 X-Admin-Token；此令牌只保存在当前浏览器 localStorage。')}</p>
        </details>
        <div className="mb-4 grid grid-cols-1 gap-2 min-[480px]:grid-cols-3">
          {tabs.map(x => <button key={x.k} data-admin-tab={x.k} type="button" aria-pressed={kind === x.k} onClick={() => {
            if (x.k !== kind && leave()) { setDirty(false); setKind(x.k) }
          }} className="flex min-w-0 items-center gap-2 rounded-xl border border-line bg-panel p-2 font-bold aria-pressed:border-brand aria-pressed:bg-brand/10 sm:px-4">
            <img src={x.icon} alt="" className="size-8 shrink-0 object-contain" />
            <span className="truncate">{t(x.label)}</span><span className="ml-auto text-accent tabular-nums">{x.count}</span>
          </button>)}
        </div>
        {kind === 'preset-teams' && <TeamsEditor key="teams" teams={data['preset-teams'].teams} chars={data.characters.characters} patterns={data.patterns.patterns} cfg={data['potential-cfg']} teamId={teamId} source={data['preset-teams'].source} onDirty={markDirty} />}
        {kind === 'updates' && <UpdatesEditor key="updates" entries={normalizeUpdatesPayload(data.updates).entries} onDirty={markDirty} />}
        {kind === 'characters' && <CharacterEditor key="characters" data={{
          characters: data.characters,
          'char-builds': data['char-builds'],
          'char-emblems': data['char-emblems'],
          emblems: data.emblems,
          'char-meta': data['char-meta'],
        }} initialCharId={charId} onDirty={markDirty} />}
      </div> : <div className="p-5"><Status error={error} onRetry={retry} /></div>}
    </dialog>, document.body
  )
}
