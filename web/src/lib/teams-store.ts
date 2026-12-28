import type { Team } from './types'
import { apiFetch, readApiError } from './api'

export interface TeamsPayload { teams: Team[]; updatedAt?: string; source: 'd1' | 'json' | 'd1-local' }

export function normalizeTeams(input: unknown): Team[] {
  if (!Array.isArray(input)) return []
  return input.filter((t): t is Team => !!t && typeof t === 'object' && typeof (t as Team).id === 'string').map(t => {
    let pots = (t as any).pots
    if (typeof pots === 'string') { try { pots = JSON.parse(pots) } catch { pots = [{}, {}, {}] } }
    if (!Array.isArray(pots)) pots = [{}, {}, {}]
    return { ...t, pots }
  })
}

async function staticFallback(reason = ''): Promise<TeamsPayload> {
  try {
    const r = await fetch('/assets/data/preset-teams.json', { cache: 'no-cache' })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    const raw = await r.json()
    return { teams: normalizeTeams(raw.teams), updatedAt: raw.updatedAt || '', source: 'json' }
  } catch (error) {
    if (reason) console.warn('读取 D1 配队失败，静态兜底也失败', { reason, error })
    throw error
  }
}

/** 先读 D1 API；未初始化或接口不可用时回退只读 preset-teams.json。 */
export async function fetchTeams(): Promise<TeamsPayload> {
  let reason = ''
  try {
    const r = await apiFetch('/api/teams', { cache: 'no-store' })
    const ct = r.headers.get('content-type') || ''
    if (r.ok && ct.includes('application/json')) {
      const raw = await r.json()
      if (raw?.ok && Array.isArray(raw.teams)) {
        if (raw.initialized === false && raw.teams.length === 0) return staticFallback('D1 尚未导入种子数据')
        return { teams: normalizeTeams(raw.teams), updatedAt: raw.updatedAt || '', source: raw.source === 'd1-local' ? 'd1-local' : 'd1' }
      }
      reason = raw?.error || 'D1 返回格式错误'
    } else reason = 'HTTP ' + r.status
  } catch (error) { reason = error instanceof Error ? error.message : String(error) }
  return staticFallback(reason)
}

async function jsonOrThrow(res: Response, fallback: string) {
  if (!res.ok) throw new Error(await readApiError(res, fallback))
  return res.json()
}

export async function createTeam(team: Team) {
  const r = await apiFetch('/api/teams', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ team }) })
  const j = await jsonOrThrow(r, '新建配队失败')
  return normalizeTeams([j.team])[0] ?? team
}
export async function updateTeam(team: Team) {
  const r = await apiFetch('/api/teams?id=' + encodeURIComponent(team.id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ team }) })
  const j = await jsonOrThrow(r, '保存配队失败')
  return normalizeTeams([j.team])[0] ?? team
}
export async function deleteTeam(id: string) {
  const r = await apiFetch('/api/teams?id=' + encodeURIComponent(id), { method: 'DELETE' })
  await jsonOrThrow(r, '删除配队失败')
  return true
}
/** 导入 preset-teams.json 形状的数据到 D1（按 id upsert）。 */
export async function importTeams(teams: Team[]) {
  const r = await apiFetch('/api/teams', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ teams }) })
  const j = await jsonOrThrow(r, '导入配队失败')
  return { count: Number(j.count) || normalizeTeams(j.teams).length, teams: normalizeTeams(j.teams) }
}
