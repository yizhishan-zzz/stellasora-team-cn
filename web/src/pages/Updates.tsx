import { useEffect, useRef, useState } from 'react'
import { useData } from '../lib/data'
import { f, t } from '../lib/i18n'
import { teamDate } from '../lib/game'
import type { UpdateEntry } from '../lib/types'
import { normalizeUpdatesPayload, resolveUpdateImageSrc, sortedUpdates, updateDateTime } from '../lib/updates'
import { Empty, PageHead, Status } from '../components/ui'

type Preview = { src: string; alt: string; caption: string }
type ZoomImage = (image: Preview, trigger: HTMLElement) => void

/** 正文里的 [图:id] 决定图片位置；没引用到的图片排在最后。图片可点击在本页放大。 */
function Body({ entry, onZoom }: { entry: UpdateEntry; onZoom: ZoomImage }) {
  const images = (entry.images ?? []).filter(im => im?.src).map((im, i) => ({ ...im, key: String(im.id ?? 'i' + i) }))
  const parts = String(entry.body ?? '').split(/\[图:([^\]]+)\]/)
  const used = new Set(parts.filter((_, i) => i % 2))
  const fig = (im: (typeof images)[number]) => {
    const src = resolveUpdateImageSrc(im.src) + (im.src.startsWith('data:') ? '' : (im.src.startsWith('/api/') ? '' : `?v=${encodeURIComponent(entry.updatedAt || entry.id)}`))
    const caption = im.caption ?? ''
    return (
      <figure key={im.key} className="my-2">
        {/* 带版本号，避免坏图被长缓存 */}
        <button type="button" data-update-zoom="" aria-label={caption ? f('放大查看：{name}', { name: caption }) : t('放大图片')} onClick={e => onZoom({ src, alt: caption, caption }, e.currentTarget)}
          className="group relative block max-w-full cursor-zoom-in rounded border border-line bg-sunk p-0 text-left shadow-sm transition-shadow duration-200 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
          <img src={src} alt={caption} loading="lazy" decoding="async" className="block max-h-[70vh] max-w-full rounded object-contain transition-transform duration-200 group-hover:scale-[1.01]" />
          <span aria-hidden="true" className="pointer-events-none absolute top-2 right-2 grid size-8 place-items-center rounded-full border border-white/30 bg-[#10223d]/75 text-white opacity-85 shadow backdrop-blur-sm transition-opacity group-hover:opacity-100">
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 4.5 4.5M10.5 7.5v6M7.5 10.5h6" /></svg>
          </span>
        </button>
        {caption && <figcaption className="mt-1 text-xs text-dim">{caption}</figcaption>}
      </figure>
    )
  }
  return (
    <div className="max-w-3xl leading-relaxed">
      {parts.map((s, i) => {
        if (i % 2) { const im = images.find(x => x.key === s); return im ? fig(im) : null }
        return s.split(/\n{2,}/).filter(x => x.trim()).map((x, j) => <p key={`${i}-${j}`} className="my-2 whitespace-pre-line">{x.trim()}</p>)
      })}
      {images.filter(im => !used.has(im.key)).map(fig)}
    </div>
  )
}

export function Updates() {
  const { data, error } = useData(['updates'])
  const [preview, setPreview] = useState<Preview | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!preview) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setPreview(null) } }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', onKey) }
  }, [preview])
  useEffect(() => { if (!preview) returnFocus.current?.focus() }, [preview])
  if (!data) return <Status error={error} />
  const entries = sortedUpdates(normalizeUpdatesPayload(data.updates).entries)
  return (
    <>
      <PageHead title={t('更新日志')} />
      {!entries.length && <Empty>{t('还没有更新日志')}</Empty>}
      <div className="divide-y divide-line rounded border border-line bg-panel empty:hidden">
        {entries.map((e, i) => (
          <details key={e.id} open={i === 0} className="group">
            <summary className="flex cursor-pointer items-baseline gap-4 px-3 py-2.5 hover:bg-sunk/50">
              <time dateTime={updateDateTime(e.date)} className="w-24 shrink-0 text-xs text-dim tabular-nums">{teamDate(e)}</time>
              <span className="flex-1 font-semibold">{e.title}</span>
              <span className="text-dim group-open:rotate-90">›</span>
            </summary>
            <div className="border-t border-line px-3 py-2 sm:pl-31"><Body entry={e} onZoom={(image, trigger) => { returnFocus.current = trigger; setPreview(image) }} /></div>
          </details>
        ))}
      </div>
      {preview && (
        <div data-testid="update-image-lightbox" role="dialog" aria-modal="true" aria-label={t('查看大图')} className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[#050b17]/90 p-3 backdrop-blur-sm sm:p-6" onClick={() => setPreview(null)}>
          <button ref={closeRef} type="button" aria-label={t('关闭大图')} onClick={() => setPreview(null)} className="fixed top-4 right-4 z-[110] grid size-11 place-items-center rounded-full border border-white/30 bg-[#10223d]/85 text-white shadow-lg backdrop-blur-sm transition-colors hover:bg-[#1c355a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
          <div className="flex min-w-0 max-w-full flex-col items-center" onClick={e => e.stopPropagation()}>
            <img data-testid="update-image-lightbox-img" src={preview.src} alt={preview.alt} className="min-h-0 max-h-[calc(100dvh-7rem)] max-w-[calc(100vw-1.5rem)] rounded-lg object-contain shadow-2xl sm:max-w-[calc(100vw-3rem)]" />
            {preview.caption && <p data-testid="update-image-lightbox-caption" className="mt-3 max-w-3xl text-center text-sm leading-relaxed text-white/90">{preview.caption}</p>}
          </div>
        </div>
      )}
    </>
  )
}
