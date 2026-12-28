import { useEffect, useState } from 'react'
import { languageReady } from './i18n'
import { fetchTeams } from './teams-store'
import { apiFetch } from './api'
import { normalizeUpdatesPayload } from './updates'
import { DAMAGE_TYPES, type DataFiles } from './types'

type Key = keyof DataFiles
type OptionalKey = 'char-meta' | 'char-builds' | 'emblems' | 'char-emblems' | 'updates' | 'preset-teams'
const cache = new Map<Key, Promise<unknown>>()
const resolved = new Map<Key, unknown>()
const readyTranslations = new Set<'names' | 'texts'>()
const listeners = new Map<Key, Set<(value: unknown) => void>>()
const CACHE_NAME = 'ss-data-v5'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function validData(key: Key, data: unknown) {
  if (!isRecord(data)) return false
  if (key === 'preset-teams') return Array.isArray(data.teams)
  if (key === 'dps-data') return isRecord(data.chars) && isRecord(data.patterns)
  if (key === 'note-effects') return isRecord(data.patterns)
  if (['dps-scope', 'talent-scope', 'hit-schedule', 'pot-extra'].includes(key)) return isRecord(data.chars)
  if (key === 'team-dps-summary') {
    // 线上生成器只写四数值；members 是 React 可选增量，不能拿它当整份数据无效。
    return isRecord(data.teams) && Object.values(data.teams).every(row =>
      isRecord(row) && [row.dps, row.dmg60, row.dmg180, row.calibration].every(n => typeof n === 'number' && n > 0 && Number.isFinite(n))
      && (!Array.isArray(row.members) || row.members.every(m => m && typeof m.id === 'string' && Number.isFinite(m.dps) && Number.isFinite(m.share) && DAMAGE_TYPES.includes(m.type))))
  }
  if (key === 'updates') return Array.isArray(data.entries)
  if (key === 'thanks') return Array.isArray(data.entries)
  return true
}

// 配队也纳入 Cache Storage：先显示上次成功读取的名单，再后台向 D1 校验；管理员保存时同步写入。
const cacheable = (_key: Key) => true
const persistentCache = () => typeof window !== 'undefined' && typeof caches !== 'undefined'
function cacheUrl(key: Key) {
  return location.origin + '/__ss_data_cache__/v5/' + encodeURIComponent(String(key)) + '.json'
}
async function cacheGet(key: Key): Promise<unknown | null> {
  if (!cacheable(key) || !persistentCache()) return null
  try {
    const cache = await caches.open(CACHE_NAME)
    const response = await cache.match(cacheUrl(key))
    if (!response) return null
    const data = await response.json()
    return validData(key, data) ? data : null
  } catch { return null }
}
async function cachePut(key: Key, data: unknown) {
  if (!cacheable(key) || !persistentCache()) return
  try {
    const cache = await caches.open(CACHE_NAME)
    await cache.put(cacheUrl(key), new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json; charset=utf-8' } }))
  } catch { /* 隐私模式或配额不足时只使用内存缓存 */ }
}

function subscribe(key: Key, fn: (value: unknown) => void) {
  let set = listeners.get(key)
  if (!set) listeners.set(key, set = new Set())
  set.add(fn)
  return () => { set!.delete(fn); if (!set!.size) listeners.delete(key) }
}
function emit(key: Key, data: unknown) {
  for (const fn of listeners.get(key) ?? []) fn(data)
}

async function fetchRemote(key: Key): Promise<unknown> {
  let data: unknown = undefined
  if (key === 'preset-teams') {
    data = await fetchTeams()
  } else if (new Set<Key>(['char-meta', 'char-builds', 'char-emblems', 'updates', 'thanks']).has(key)) {
    // 管理员站内保存的覆盖层（生产在 D1 / 本地在 data/）。未保存过或 Functions 不可用时回退只读静态 JSON。
    try {
      const r = await apiFetch(`/api/data/${key}`, { cache: 'no-store' })
      if (r.ok && (r.headers.get('content-type') || '').includes('application/json')) {
        const remote = await r.json()
        if (validData(key, remote)) data = remote
      }
    } catch { /* 静态兜底 */ }
  }
  if (data === undefined) {
    const r = await fetch(`/assets/data/${key}.json`, { cache: 'no-cache' })
    if (!r.ok) throw new Error(`${key}.json: HTTP ${r.status}`)
    data = await r.json()
    if (key === 'updates') data = normalizeUpdatesPayload(data)
  }
  if (!validData(key, data)) throw new Error(`${key}.json: invalid data`)
  return data
}

/** 向服务器校验最新版；返回新数据并通知已挂载的页面。 */
async function refresh(key: Key): Promise<unknown> {
  const data = await fetchRemote(key)
  const prev = resolved.get(key)
  const changed = !prev || JSON.stringify(prev) !== JSON.stringify(data)
  resolved.set(key, data)
  // 持久缓存写入不阻塞首屏/导航；写失败也不影响本次内存数据。
  if (cacheable(key)) void cachePut(key, data)
  if (changed) emit(key, data)
  return data
}

/**
 * Cache Storage SWR：有持久缓存先立即返回，再在后台用 no-cache 校验并更新界面。
 * 数据与线上 assets/data 完全同源（合并版本地覆盖层优先），不改变任何视觉效果。
 */
function load(key: Key) {
  let p = cache.get(key)
  if (!p) {
    p = (async () => {
      if (cacheable(key)) {
        const cached = await cacheGet(key)
        if (cached !== null) {
          resolved.set(key, cached)
          void refresh(key).catch(error => console.warn('后台刷新数据失败，继续使用本地缓存', { key, error }))
          return cached
        }
      }
      return await refresh(key)
    })().catch(err => {
      cache.delete(key)
      throw err
    })
    cache.set(key, p)
  }
  return p
}

// 同一份加点数据在旅人页可选，在 DPS 计算中必需。降级结果不能进入共享缓存。
function loadOptional(key: OptionalKey) {
  return load(key).catch(error => {
    console.warn('可选数据加载失败，暂不展示相关内容', { key, error })
    return {}
  })
}

/** 管理员保存成功后同步模块缓存、Cache Storage 与当前页面。 */
export function updateDataCache<K extends Key>(key: K, data: DataFiles[K]) {
  if (!validData(key, data)) throw new Error(`${String(key)} 数据格式错误`)
  resolved.set(key, data)
  if (cacheable(key)) void cachePut(key, data)
  emit(key, data)
}

export async function clearPersistentDataCache() {
  if (!persistentCache()) return
  try { await caches.delete(CACHE_NAME) } catch { /* ignore */ }
}

/** 转场前预热目标路由所需数据，避免新快照只拍到「加载中」。 */
export async function preloadData(required: Key[], optional: OptionalKey[] = [], translations: 'names' | 'texts' = 'names') {
  await Promise.all([languageReady(translations === 'texts'), ...required.map(load), ...optional.map(loadOptional)])
  readyTranslations.add('names')
  readyTranslations.add(translations)
}

export function useData<K extends Key, O extends OptionalKey = never>(required: readonly K[], optional: readonly O[] = [], translations: 'names' | 'texts' = 'names') {
  type Data = Pick<DataFiles, K | O>
  const [state, setState] = useState<{ data: Data | null; error: string }>(() => {
    const keys = [...required, ...optional]
    const ready = readyTranslations.has(translations) && keys.every(key => resolved.has(key))
    return { data: ready ? Object.fromEntries(keys.map(key => [key, resolved.get(key)])) as Data : null, error: '' }
  })
  const [attempt, setAttempt] = useState(0)
  const sig = `${required.join()}|${optional.join()}`
  useEffect(() => {
    let alive = true
    const keys: Key[] = [...required, ...optional]
    const updateFromResolved = () => {
      if (!alive || !readyTranslations.has(translations)) return
      setState(prev => {
        const prevData = prev.data as Record<string, unknown> | null
        if (!keys.every(key => resolved.has(key) || key === 'char-meta' || prevData?.[key] !== undefined)) return prev
        return { data: Object.fromEntries(keys.map(key => [key, resolved.get(key) ?? prevData?.[key] ?? {}])) as Data, error: '' }
      })
    }
    const unsubs = keys.map(key => subscribe(key, updateFromResolved))
    const requests = [...required.map(load), ...optional.map(loadOptional)]
    Promise.all([languageReady(translations === 'texts'), Promise.all(requests)]).then(
      ([, vals]) => {
        readyTranslations.add('names')
        readyTranslations.add(translations)
        if (!alive) return
        setState({ data: Object.fromEntries(keys.map((k, i) => [k, resolved.get(k) ?? vals[i]])) as Data, error: '' })
      },
      err => alive && setState({ data: null, error: String(err instanceof Error ? err.message : err) }),
    )
    return () => { alive = false; for (const off of unsubs) off() }
  }, [sig, attempt, translations])
  function retry() {
    setState({ data: null, error: '' })
    setAttempt(n => n + 1)
  }
  return { ...state, retry }
}
