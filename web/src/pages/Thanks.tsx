import { useState } from 'react'
import type { ThanksEntry } from '../lib/types'
import { t } from '../lib/i18n'
import { updateDataCache, useData } from '../lib/data'
import { useAdmin } from '../lib/useAdmin'
import { saveDocument, uploadImageFile } from '../lib/content-store'
import { resolveUpdateImageSrc } from '../lib/updates'
import { PageHead, Status, cx } from '../components/ui'

const defaultAvatar = '/thanks/default-avatar.svg'
const button = 'rounded-md border border-line px-3 py-1.5 text-xs font-semibold hover:border-brand disabled:opacity-50 disabled:cursor-not-allowed'
const input = 'block w-full min-w-0 rounded-md border border-line bg-panel px-2.5 py-1.5 text-sm text-ink focus:border-brand focus:outline-none'

function blankEntry(): ThanksEntry {
  return { id: 'm_' + crypto.randomUUID(), name: '', intro: '', avatar: defaultAvatar }
}

export function Thanks() {
  const { data, error, retry } = useData(['thanks'])
  const admin = useAdmin()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<ThanksEntry[]>([])
  const [message, setMessage] = useState('')
  const [errorText, setErrorText] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(-1)
  const entries = data?.thanks.entries ?? []
  const selected = entries.find(e => e.id === selectedId)

  function exitEdit() { setEditing(false); setMessage(''); setErrorText(''); setUploading(-1) }
  function beginEdit() {
    setDraft(structuredClone(entries.length ? entries : []))
    setSelectedId(null); setEditing(true); setMessage(''); setErrorText('')
  }
  function updateEntry(i: number, patch: Partial<ThanksEntry>) { setDraft(draft.map((e, j) => i === j ? { ...e, ...patch } : e)); setMessage('') }
  async function uploadAvatar(i: number, file: File) {
    setUploading(i); setErrorText('')
    try {
      const result = await uploadImageFile(file)
      setDraft(prev => prev.map((e, j) => j === i ? { ...e, avatar: result.src } : e))
      setMessage('头像已上传，点击「保存致谢」后生效')
    } catch (e) { setErrorText(e instanceof Error ? e.message : String(e)) }
    finally { setUploading(-1) }
  }
  async function save() {
    if (busy) return
    const clean = draft.map(e => ({ id: e.id || 'm_' + crypto.randomUUID(), name: e.name.trim(), intro: e.intro.trim(), avatar: e.avatar.trim() || defaultAvatar }))
    if (clean.some(e => !e.name)) { setErrorText(t('请填写每位维护人员的昵称')); return }
    setBusy(true); setErrorText(''); setMessage('')
    try {
      const payload = { entries: clean, updatedAt: new Date().toISOString() }
      const result = await saveDocument('thanks', payload)
      payload.updatedAt = result.updatedAt || payload.updatedAt
      updateDataCache('thanks', payload)
      setDraft(clean); setEditing(false); setMessage('致谢名单已保存')
    } catch (e) { setErrorText(t('保存失败：') + (e instanceof Error ? e.message : String(e))) }
    finally { setBusy(false) }
  }

  if (!data) return <Status error={error} onRetry={retry} />
  return (
    <>
      <PageHead title={t('维护人员致谢')} note={t(editing ? '管理员编辑' : '感谢每一位让这个站点变得更好的伙伴')}>
        {admin && !editing && <button type="button" data-testid="thanks-manage" className={cx(button, 'text-accent')} onClick={beginEdit}>{t('管理致谢')}</button>}
        {editing && <button type="button" className={button} onClick={exitEdit}>{t('退出编辑')}</button>}
      </PageHead>
      {message && <p role="status" className="mb-3 rounded-md border border-brand/30 bg-brand/10 px-3 py-2 text-center text-xs text-accent">{t(message)}</p>}
      {!editing ? (
        <section className="rounded-2xl border border-line bg-panel px-4 py-8 shadow-[0_4px_18px_#112f580d] sm:px-8">
          {entries.length ? (
            <ul className="flex flex-wrap justify-center gap-6 py-3" aria-label={t('维护人员头像列表')}>
              {entries.map(entry => (
                <li key={entry.id}>
                  <button type="button" data-thanks-avatar={entry.id} aria-label={entry.name} onClick={() => setSelectedId(entry.id)} className="group block rounded-full outline-offset-4">
                    <img src={resolveUpdateImageSrc(entry.avatar)} alt={entry.name} loading="lazy" decoding="async" className="size-24 rounded-full border-[3px] border-white bg-sunk object-cover shadow-[0_6px_18px_rgb(23_45_87/0.24)] transition-transform duration-200 group-hover:-translate-y-1 group-hover:scale-105 sm:size-28" />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="py-12 text-center text-sm text-dim">{t('还没有维护人员信息')}</p>}
          <p className="mt-5 text-center text-xs text-dim">{t('点击头像查看维护人员信息')}</p>
        </section>
      ) : (
        <div className="space-y-3 rounded-2xl border border-line bg-panel p-3 sm:p-5">
          <p className="text-xs leading-relaxed text-dim">{t('可编辑头像、昵称、介绍三项。头像支持上传 PNG / JPG / WebP（单张 ≤1.5 MB），也可直接填写站内图片路径。')}</p>
          {errorText && <p role="alert" className="rounded-md border border-[#d1435b]/40 bg-[#d1435b]/10 px-3 py-2 text-xs text-[#c2324a] dark:text-[#ff9aab]">{errorText}</p>}
          <div className="space-y-3">
            {draft.map((entry, i) => <article key={entry.id} data-thanks-index={i} className="grid min-w-0 gap-3 rounded-xl border border-line bg-sunk/25 p-3 sm:grid-cols-[6rem_minmax(0,1fr)]">
              <div className="flex flex-col items-center gap-1.5">
                <img src={resolveUpdateImageSrc(entry.avatar)} alt="" loading="lazy" decoding="async" className="size-20 rounded-full border-2 border-white bg-sunk object-cover shadow-md" />
                <label className={cx(button, 'cursor-pointer text-center')}>{t(uploading === i ? '上传中…' : '上传头像')}<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={uploading >= 0} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadAvatar(i, f) }} /></label>
              </div>
              <div className="grid min-w-0 gap-2">
                <label className="block text-xs font-semibold text-dim">{t('昵称')}<input className={cx(input, 'mt-1 font-normal')} maxLength={40} placeholder={t('昵称 / 团队名')} value={entry.name} onChange={e => updateEntry(i, { name: e.target.value })} /></label>
                <label className="block text-xs font-semibold text-dim">{t('介绍')}<textarea rows={3} className={cx(input, 'mt-1 resize-y leading-6 font-normal')} maxLength={300} placeholder={t('负责的工作、贡献或想说的话（300 字以内）')} value={entry.intro} onChange={e => updateEntry(i, { intro: e.target.value })} /></label>
                <label className="block text-xs font-semibold text-dim">{t('头像地址')}<input className={cx(input, 'mt-1 font-mono text-xs font-normal')} value={entry.avatar} onChange={e => updateEntry(i, { avatar: e.target.value })} /></label>
                <div className="flex justify-end"><button type="button" className={cx(button, '!border-[#d1435b]/40 !text-[#c2324a] dark:!text-[#ff9aab]')} onClick={() => setDraft(draft.filter((_, j) => i !== j))}>{t('删除这位维护人员')}</button></div>
              </div>
            </article>)}
            {!draft.length && <p className="rounded border border-dashed border-line py-8 text-center text-xs text-dim">{t('还没有维护人员，点击「新增维护人员」开始。')}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button type="button" className={button} onClick={() => { setDraft([...draft, blankEntry()]); setMessage('') }}>{t('＋ 新增维护人员')}</button>
            <button type="button" className={cx(button, 'ml-auto border-brand bg-brand !text-white')} disabled={busy || uploading >= 0} onClick={() => void save()}>{t(busy ? '保存中…' : '保存致谢')}</button>
          </div>
        </div>
      )}
      {selected && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-slate-950/30 p-4 backdrop-blur-[1px]" onClick={() => setSelectedId(null)}>
          <div role="dialog" aria-label={selected.name} data-testid="thanks-detail" onClick={e => e.stopPropagation()} className="thanks-pop relative w-full max-w-sm rounded-2xl border border-line bg-panel p-5 text-center shadow-2xl">
            <button type="button" aria-label={t('关闭详情')} className="absolute top-2 right-2 grid size-10 place-items-center rounded-full text-lg text-dim hover:bg-sunk hover:text-ink" onClick={() => setSelectedId(null)}>×</button>
            <img src={resolveUpdateImageSrc(selected.avatar)} alt={selected.name} loading="lazy" decoding="async" className="mx-auto size-24 rounded-full border-2 border-white bg-sunk object-cover shadow-lg" />
            <h3 className="mt-3 text-lg font-bold">{selected.name}</h3>
            <p className="mt-2 text-left text-[13px] leading-relaxed whitespace-pre-line text-dim">{selected.intro || t('感谢您的付出。')}</p>
          </div>
        </div>
      )}
    </>
  )
}
