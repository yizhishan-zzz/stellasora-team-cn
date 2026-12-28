import { apiFetch, readApiError } from './api'
import { f, t } from './i18n'

export const MAX_UPDATE_IMAGE_BYTES = Math.round(1.5 * 1024 * 1024)
export type DocumentName = 'char-meta' | 'char-builds' | 'char-emblems' | 'updates' | 'thanks'
export interface SavedDocument<T> { ok: true; count?: number; updatedAt: string; [key: string]: unknown }

/** 保存管理员文档到本地覆盖层 / Cloudflare D1 documents 表。 */
export async function saveDocument<T extends object>(name: DocumentName, payload: T): Promise<SavedDocument<T>> {
  const r = await apiFetch('/api/data/' + name, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  if (!r.ok) throw new Error(await readApiError(r, '保存失败'))
  return r.json()
}

export interface UploadedImage { ok: true; id: string; src: string; path: string; size: number; name?: string }

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result || ''))
    fr.onerror = () => reject(new Error(t('读取图片失败')))
    fr.readAsDataURL(file)
  })
}

export async function uploadImageFile(file: File, maxBytes = MAX_UPDATE_IMAGE_BYTES): Promise<UploadedImage> {
  if (!file) throw new Error(t('没有选择图片'))
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type || '')) throw new Error(t('只支持 PNG、JPG、WebP 图片'))
  if (file.size > maxBytes) throw new Error(f('图片「{name}」超过 1.5 MB（当前 {kb} KB），请先压缩再上传', { name: file.name, kb: (file.size / 1024).toFixed(0) }))
  const dataUrl = await fileToDataUrl(file)
  const r = await apiFetch('/api/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: file.name, dataUrl }) })
  if (!r.ok) throw new Error(await readApiError(r, '图片上传失败'))
  const j = await r.json()
  if (!j?.ok || !j.path) throw new Error(t('图片上传接口返回格式错误'))
  return j
}
