import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import type { UpdateEntry } from '../../lib/types'
import { f, t } from '../../lib/i18n'
import { updateDataCache } from '../../lib/data'
import { saveDocument, uploadImageFile } from '../../lib/content-store'
import { beijingDateSlash, normalizeUpdateDate, normalizeUpdatesPayload, resolveUpdateImageSrc, sortedUpdates, updateDateInput, updateDateTime } from '../../lib/updates'
import { cx } from '../ui'
import newsIcon from '../../assets/home/news.webp'

const button = 'rounded-md border border-line px-3 py-2 text-xs font-semibold hover:border-brand disabled:opacity-50 disabled:cursor-not-allowed'
const input = 'block w-full rounded-md border border-line bg-panel p-2 text-sm text-ink focus:border-brand focus:outline-none'
type EditImage = { id: string; src: string; caption: string }

function stampId() { return 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }
function insertAt(body: string, marker: string, caret: number) {
  const pos = Math.max(0, Math.min(caret, body.length))
  const before = body.slice(0, pos), after = body.slice(pos)
  const pre = before && !before.endsWith('\n') ? '\n' : ''
  const ins = pre + marker + '\n'
  return { body: before + ins + after, caret: before.length + ins.length }
}
function blankEntry(): UpdateEntry {
  return { id: 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), title: '', date: beijingDateSlash(), body: '', images: [], updatedAt: new Date().toISOString() }
}
function downloadUpdates(entries: UpdateEntry[]) {
  const blob = new Blob([JSON.stringify({ entries, updatedAt: new Date().toISOString() }, null, 2) + '\n'], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = 'updates.json'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function UpdatesEditor({ entries: sourceEntries, onDirty }: { entries: UpdateEntry[]; onDirty: (v: boolean) => void }) {
  const [entries, setEntries] = useState<UpdateEntry[]>(() => sortedUpdates(normalizeUpdatesPayload({ entries: sourceEntries }).entries))
  const [current, setCurrent] = useState<UpdateEntry | null>(null)
  const [creating, setCreating] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'images' | 'none'>('all')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'save' | 'delete' | 'upload' | ''>('')
  const [uploadNote, setUploadNote] = useState('')
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => () => onDirty(false), [onDirty])
  function mark(v: boolean) { setDirty(v); onDirty(v) }
  const visible = useMemo(() => entries.filter(e => {
    const count = e.images?.length ?? 0
    if (filter === 'images' && !count) return false
    if (filter === 'none' && count) return false
    return [e.title, e.body, e.date].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  }), [entries, query, filter])

  function guard() { return !dirty || window.confirm(t('放弃未保存的修改？')) }
  function choose(entry: UpdateEntry) {
    if (!guard()) return
    setCurrent(structuredClone(normalizeUpdatesPayload({ entries: [entry] }).entries[0])); setCreating(false); mark(false); setMessage(''); setError(''); setUploadNote('')
  }
  function startNew() {
    if (!guard()) return
    setCurrent(blankEntry()); setCreating(true); mark(false); setMessage(''); setError(''); setUploadNote('')
  }
  function change(patch: Partial<UpdateEntry>) { if (!current) return; setCurrent({ ...current, ...patch }); mark(true); setMessage(''); setError('') }
  function changeImages(images: EditImage[], patch: Partial<UpdateEntry> = {}) { change({ ...patch, images }) }

  function insertMarker(id: string) {
    if (!current) return
    const el = bodyRef.current
    const body = current.body ?? ''
    const res = insertAt(body, '[图:' + id + ']', el?.selectionStart ?? body.length)
    change({ body: res.body })
    requestAnimationFrame(() => { bodyRef.current?.focus(); try { bodyRef.current?.setSelectionRange(res.caret, res.caret) } catch { /* ignore */ } })
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length || !current || busy) return
    setBusy('upload'); setError(''); setUploadNote(''); setMessage('')
    const images: EditImage[] = (current.images ?? []).map(im => ({ id: String(im.id || stampId()), src: im.src, caption: im.caption ?? '' }))
    let body = current.body ?? ''
    let caret = bodyRef.current?.selectionStart ?? body.length
    const notes: string[] = [], errors: string[] = []
    for (const file of files) {
      try {
        setUploadNote(f('正在上传 {name}…', { name: file.name }))
        const result = await uploadImageFile(file)
        let id = stampId()
        while (images.some(im => im.id === id)) id = stampId()
        images.push({ id, src: result.src, caption: '' })
        const inserted = insertAt(body, '[图:' + id + ']', caret)
        body = inserted.body; caret = inserted.caret
        notes.push(`${file.name}: ${(result.size / 1024).toFixed(0)} KB`)
      } catch (e) { errors.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`) }
    }
    changeImages(images, { body })
    setUploadNote(notes.length ? t('已上传并插入正文：') + notes.join('; ') : '')
    if (errors.length) setError(errors.join('; '))
    setBusy('')
  }

  async function save() {
    if (!current || busy) return
    const title = String(current.title ?? '').trim()
    if (!title) { setError(t('请填写标题')); return }
    const date = normalizeUpdateDate(current.date)
    if (!date) { setError(t('请选择有效的日期')); return }
    const images = (current.images ?? []).filter(im => im?.src).map((im, i) => ({ id: String(im.id || ('i' + i)), src: im.src, caption: String(im.caption ?? '').slice(0, 80) }))
    setBusy('save'); setError(''); setMessage(''); setUploadNote('')
    try {
      const stamp = new Date().toISOString()
      const saved: UpdateEntry = { ...current, title, date, body: current.body ?? '', images, updatedAt: stamp }
      const list = [...entries.filter(e => e.id !== saved.id), saved]
      const payload = { entries: list, updatedAt: stamp }
      const result = await saveDocument('updates', payload)
      payload.updatedAt = result.updatedAt || stamp
      saved.updatedAt = payload.updatedAt
      const next = sortedUpdates(payload.entries)
      setEntries(next); setCurrent(structuredClone(saved)); setCreating(false); mark(false)
      updateDataCache('updates', payload)
      setMessage('已保存更新日志与配图信息')
    } catch (e) { setError(t('保存失败：') + (e instanceof Error ? e.message : String(e))) }
    finally { setBusy('') }
  }

  async function remove(entry = current) {
    if (!entry || creating) return
    if (!window.confirm(f('确定删除更新日志「{name}」？', { name: entry.title || entry.id }))) return
    setBusy('delete'); setError(''); setMessage('')
    try {
      const list = entries.filter(e => e.id !== entry.id)
      const payload = { entries: list, updatedAt: new Date().toISOString() }
      const result = await saveDocument('updates', payload)
      payload.updatedAt = result.updatedAt || payload.updatedAt
      setEntries(sortedUpdates(list)); setCurrent(null); mark(false)
      updateDataCache('updates', payload)
      setMessage('已删除更新日志')
    } catch (e) { setError(t('删除失败：') + (e instanceof Error ? e.message : String(e))) }
    finally { setBusy('') }
  }

  const images: EditImage[] = (current?.images ?? []).map(im => ({ id: String(im.id || stampId()), src: im.src, caption: im.caption ?? '' }))

  return <div className="min-w-0">
    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
      <button type="button" className={button} onClick={startNew}>{t('＋ 新建更新日志')}</button>
      <button type="button" className={button} onClick={() => downloadUpdates(entries)}>{t('导出 JSON')}</button>
      <span className="text-dim">{t('每条日志的日期、正文和配图位置都会保留；图片单张上限 1.5 MB。')}</span>
    </div>
    <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(210px,0.9fr)_minmax(0,2.6fr)]">
      <aside className="min-w-0">
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] md:grid-cols-1">
          <input type="search" className="h-9 rounded-md border border-line bg-panel px-2.5 text-sm" aria-label={t('搜索更新日志')} placeholder={t('搜索标题 / 正文 / 日期')} value={query} onChange={e => setQuery(e.target.value)} />
          <select className="h-9 rounded-md border border-line bg-panel px-2 text-xs" aria-label={t('筛选更新日志')} value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
            <option value="all">{t('全部日志')}</option><option value="images">{t('有配图')}</option><option value="none">{t('无配图')}</option>
          </select>
        </div>
        <p className="my-2 text-xs text-dim">{t('当前')} {visible.length} / {entries.length}</p>
        <div data-testid="admin-update-list" className="max-h-52 overflow-y-auto rounded-lg border border-line bg-panel md:h-[56dvh] md:max-h-[640px]">
          {visible.map(entry => {
            const first = entry.images?.[0]
            return <button key={entry.id} type="button" aria-pressed={current?.id === entry.id && !creating} onClick={() => choose(entry)} className="flex w-full items-center gap-2 border-b border-line p-2 text-left hover:bg-sunk aria-pressed:bg-brand/15">
              {first?.src ? <img src={resolveUpdateImageSrc(first.src)} alt="" loading="lazy" decoding="async" className="size-10 shrink-0 rounded object-cover" /> : <img src={newsIcon} alt="" loading="lazy" className="size-9 shrink-0 object-contain" />}
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{entry.title || entry.id}</span><span className="flex items-center gap-1.5 text-[11px] text-dim"><span>{entry.date}</span>{entry.images?.length ? <span>· {entry.images.length} {t('张配图')}</span> : null}</span></span>
            </button>
          })}
          {!visible.length && <p className="p-3 text-sm text-dim">{t('没有符合条件的结果')}</p>}
        </div>
      </aside>
      <div className="min-w-0 rounded-xl border border-line bg-panel p-2 sm:p-4">
        {current ? <form className="space-y-3" aria-busy={busy === 'upload'} onSubmit={e => { e.preventDefault(); void save() }}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-sunk px-2 py-1 text-xs text-dim">{creating ? t('新建日志') : current.id}</span>
            <strong className="min-w-0 break-words text-base">{current.title || t('编辑更新日志')}</strong>
            {!creating && <button type="button" className={cx(button, 'ml-auto !border-[#d1435b]/40 !text-[#c2324a] dark:!text-[#ff9aab]')} disabled={!!busy} onClick={() => void remove()}>{t('删除日志')}</button>}
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <label className="block text-xs font-semibold text-dim">{t('标题')}<input required maxLength={80} className={cx(input, 'mt-1 font-normal')} value={current.title ?? ''} onChange={e => change({ title: e.target.value })} /></label>
            <label className="block text-xs font-semibold text-dim">{t('日期')}<input required type="date" className={cx(input, 'mt-1 font-normal')} value={updateDateInput(current.date)} onChange={e => change({ date: e.target.value.replaceAll('-', '/') })} /></label>
          </div>
          <label className="block text-xs font-semibold text-dim">{t('正文')}<textarea ref={bodyRef} rows={12} className={cx(input, 'mt-1 min-h-56 resize-y text-[15px] leading-7 font-normal')} placeholder={t('写这次更新了什么（空行分段）。光标放在想放图片的位置，然后点击下方「插入正文」。')} value={current.body ?? ''} onChange={e => change({ body: e.target.value })} /></label>
          <fieldset className="rounded-lg border border-line bg-sunk/35 p-3" disabled={busy === 'upload'}>
            <legend className="px-1 text-xs font-bold text-ink">{t('配图')}</legend>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <button type="button" className={cx(button, 'border-brand bg-brand text-white')} disabled={busy === 'upload'} onClick={() => fileRef.current?.click()}>{t(busy === 'upload' ? '上传中…' : '＋ 插入图片')}</button>
              <input ref={fileRef} data-testid="update-image-input" type="file" accept="image/png,image/jpeg,image/webp" multiple className="hidden" onChange={e => void handleFiles(e)} />
              <span className="text-[11px] text-dim">{t('PNG / JPG / WebP，单张不超过 1.5 MB；上传后图片会直接显示在下方，可编辑图注。')}</span>
            </div>
            {uploadNote && <p role="status" className="mb-2 text-xs text-accent">{uploadNote}</p>}
            {images.length ? <div data-testid="update-image-grid" className="grid gap-3 sm:grid-cols-2">
              {images.map(im => {
                const inBody = (current.body ?? '').includes('[图:' + im.id + ']')
                return <figure key={im.id} data-image-id={im.id} className="min-w-0 overflow-hidden rounded-lg border border-line bg-panel">
                  <img src={resolveUpdateImageSrc(im.src)} alt={im.caption || t('更新日志配图')} loading="lazy" decoding="async" className="aspect-video max-h-64 w-full bg-sunk object-contain" />
                  <figcaption className="space-y-2 p-2">
                    <input aria-label={t('图注')} maxLength={80} className="h-8 w-full rounded border border-line bg-panel px-2 text-xs" placeholder={t('图注（显示在图片下方）')} value={im.caption} onChange={e => changeImages(images.map(x => x.id === im.id ? { ...x, caption: e.target.value } : x))} />
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className={cx('rounded px-1.5 py-0.5', inBody ? 'bg-[#28bda7]/15 text-accent' : 'bg-sunk text-dim')}>{inBody ? t('✓ 已放进正文') : t('未放进正文（保存后排在末尾）')}</span>
                      <button type="button" className={button + ' !px-2 !py-1'} onClick={() => insertMarker(im.id)}>{t('插入正文')}</button>
                      <button type="button" className={button + ' !border-[#d1435b]/40 !px-2 !py-1 !text-[#c2324a] dark:!text-[#ff9aab]'} onClick={() => changeImages(images.filter(x => x.id !== im.id))}>{t('删除')}</button>
                    </div>
                  </figcaption>
                </figure>
              })}
            </div> : <p className="rounded border border-dashed border-line py-5 text-center text-xs text-dim">{t('还没有配图，点击「＋ 插入图片」选择文件。')}</p>}
          </fieldset>
          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-panel py-2">
            <span role="status" className="mr-auto text-xs text-accent">{message && t(message)}</span>
            {error && <span role="alert" className="mr-auto max-w-full text-xs text-[#d1435b]">{error}</span>}
            {dirty && <button type="button" className={button} disabled={!!busy} onClick={() => { if (creating) { setCurrent(null); mark(false) } else { const orig = entries.find(e => e.id === current.id); if (orig) choose(orig) } }}>{t('取消修改')}</button>}
            <button type="submit" disabled={!dirty || !!busy} className={cx(button, 'border-brand bg-brand text-white')}>{t(busy === 'save' ? '保存中…' : '保存日志')}</button>
          </div>
        </form> : <div className="py-16 text-center text-sm text-dim"><p>{t('选择左侧日志开始编辑，或新建一条更新日志。')}</p><p className="mt-2 text-xs">{t('日期、配图与图注保存后会立即显示在更新日志页。')}</p></div>}
      </div>
    </div>
  </div>
}
