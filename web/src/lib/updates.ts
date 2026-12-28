import type { UpdateEntry } from './types'

/** 统一按北京时间生成 YYYY/MM/DD，避免临近午夜时因浏览器时区写错日期。 */
export function beijingDateSlash(ts: number | string | Date = Date.now()): string {
  const date = ts instanceof Date ? ts : new Date(ts)
  const valid = Number.isNaN(date.getTime()) ? new Date() : date
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(valid).replace(/-/g, '/')
  } catch {
    return valid.toISOString().slice(0, 10).replace(/-/g, '/')
  }
}

/** 把 YYYY/MM/DD、YYYY-MM-DD 规整成线上数据沿用的 YYYY/MM/DD；非法日期返回 null。 */
export function normalizeUpdateDate(value: unknown): string | null {
  const m = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/.exec(String(value ?? '').trim())
  if (!m) return null
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  const probe = new Date(Date.UTC(y, mo - 1, d))
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null
  return `${m[1]}/${String(mo).padStart(2, '0')}/${String(d).padStart(2, '0')}`
}

export function updateDateInput(value: unknown): string {
  return normalizeUpdateDate(value)?.replaceAll('/', '-') ?? ''
}
export function updateDateTime(value: unknown): string | undefined {
  const n = normalizeUpdateDate(value)
  return n ? n.replaceAll('/', '-') + 'T00:00:00+08:00' : undefined
}
export function updateDateKey(value: unknown): string {
  return normalizeUpdateDate(value)?.replaceAll('/', '-') ?? ''
}

/** 旧线上图片用相对路径，新上传返回 /api/image?...；data: 与 http(s) 原样使用。 */
export function resolveUpdateImageSrc(src: string): string {
  const s = String(src ?? '').trim()
  if (!s) return ''
  if (/^(data:|https?:|\/)/i.test(s)) return s
  return '/' + s.replace(/^\.?\//, '')
}

function imageKey(entry: UpdateEntry, image: { id?: string; src: string }, i: number) {
  return String(image.id || `i${i}`)
}

/** 读入/保存前的归一：按 id 去重（保留 updatedAt 新的），回填缺失日期，图片统一为对象。 */
export function normalizeUpdatesPayload(raw: any): { entries: UpdateEntry[]; updatedAt?: string } {
  const list: UpdateEntry[] = Array.isArray(raw?.entries) ? raw.entries : Array.isArray(raw) ? raw : []
  const stamp = (e: any) => Date.parse(String(e?.updatedAt ?? '')) || 0
  const byId = new Map<string, UpdateEntry>()
  list.forEach((item: any, i: number) => {
    if (!item || typeof item !== 'object') return
    const id = String(item.id || `u_missing_${i}`)
    const date = normalizeUpdateDate(item.date) || beijingDateSlash(item.updatedAt || Date.now())
    const images = (Array.isArray(item.images) ? item.images : []).map((im: any, j: number) => {
      if (typeof im === 'string') return { id: 'i' + j, src: im, caption: '' }
      return { id: String(im?.id || ('i' + j)), src: String(im?.src || ''), caption: String(im?.caption || '') }
    }).filter((im: { src: string }) => im.src)
    const entry: UpdateEntry = { ...item, id, date, body: String(item.body ?? ''), images }
    const old = byId.get(id)
    if (!old || stamp(entry) >= stamp(old)) byId.set(id, entry)
  })
  return { entries: [...byId.values()], updatedAt: raw?.updatedAt }
}

export function sortedUpdates(entries: UpdateEntry[]): UpdateEntry[] {
  return [...entries].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)))
}

export function assertUniqueUpdateIds(entries: UpdateEntry[]) {
  const ids = new Set<string>()
  for (const e of entries) {
    if (!e.id || ids.has(e.id)) throw new Error('更新日志存在重复 id：' + e.id)
    ids.add(e.id)
  }
}

export { imageKey }
