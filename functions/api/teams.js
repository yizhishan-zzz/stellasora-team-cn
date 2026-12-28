/**
 * /api/teams —— Cloudflare Pages Functions + D1 (SQLite)
 * GET    列表 / ?id= 单条
 * POST   { team } 新建；{ teams: [...] } 批量 upsert（用于 preset-teams.json 迁移）
 * PUT    { team } 或 ?id= 更新已有配队
 * DELETE ?id= 删除
 * 写操作在绑定 ADMIN_API_TOKEN 时要求请求头 X-Admin-Token。
 */
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
})
const now = () => new Date().toISOString()

function canWrite(env, request) {
  // 线上写接口必须配置 Pages Secret；未配置时拒绝写入，而不是默认放行。
  return Boolean(env.ADMIN_API_TOKEN) && (request.headers.get('x-admin-token') || '') === env.ADMIN_API_TOKEN
}
function normalizeTeam(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Object.assign(new Error('配队数据格式错误'), { status: 400 })
  if (typeof raw.id !== 'string' || !/^[A-Za-z0-9_.:-]{1,100}$/.test(raw.id)) throw Object.assign(new Error('配队缺少合法 id'), { status: 400 })
  let team = { ...raw, id: raw.id, name: String(raw.name ?? '') }
  if (typeof team.pots === 'string') {
    try { team.pots = JSON.parse(team.pots) } catch { team.pots = [{}, {}, {}] }
  }
  if (team.pots && !Array.isArray(team.pots)) throw Object.assign(new Error('配队 pots 应为数组'), { status: 400 })
  return team
}
function rowToTeam(row) {
  const team = JSON.parse(row.payload)
  return { ...team, id: row.id, name: row.name || team.name || '', updatedAt: team.updatedAt ?? row.updated_at }
}
async function writeTeam(env, raw, upsert) {
  const team = normalizeTeam(raw)
  const stamp = now()
  const payload = JSON.stringify(team)
  const existing = await env.DB.prepare('SELECT 1 AS found FROM teams WHERE id = ?').bind(team.id).first()
  if (existing && !upsert) throw Object.assign(new Error('配队已存在：' + team.id), { status: 409 })
  if (existing) {
    await env.DB.prepare('UPDATE teams SET name = ?, payload = ?, updated_at = ? WHERE id = ?').bind(team.name, payload, stamp, team.id).run()
  } else {
    const row = await env.DB.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM teams').first()
    await env.DB.prepare('INSERT INTO teams(id, name, payload, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(team.id, team.name, payload, Number(row?.n) || 0, stamp, stamp).run()
  }
  await env.DB.prepare("INSERT OR REPLACE INTO app_meta(key, value) VALUES ('teams_seeded', '1')").run()
  return { ...team, updatedAt: team.updatedAt ?? stamp }
}

export async function onRequest(context) {
  const { request, env } = context
  if (!env.DB) return json({ ok: false, error: 'D1 绑定 DB 未配置' }, 503)
  const url = new URL(request.url)
  const method = request.method
  try {
    if (method === 'GET') {
      const id = url.searchParams.get('id')
      if (id) {
        const row = await env.DB.prepare('SELECT id, name, payload, updated_at FROM teams WHERE id = ?').bind(id).first()
        return row ? json({ ok: true, source: 'd1', team: rowToTeam(row) }) : json({ ok: false, error: '配队不存在' }, 404)
      }
      const { results } = await env.DB.prepare('SELECT id, name, payload, updated_at FROM teams ORDER BY sort_order ASC, id ASC').all()
      const rows = results || []
      const meta = await env.DB.prepare("SELECT value FROM app_meta WHERE key = 'teams_seeded'").first()
      return json({ ok: true, source: 'd1', initialized: meta?.value === '1', teams: rows.map(rowToTeam), updatedAt: rows.reduce((m, r) => r.updated_at > m ? r.updated_at : m, '') })
    }
    if (method !== 'GET' && !canWrite(env, request)) return json({ ok: false, error: '缺少或错误的管理 API 令牌' }, 401)
    if (method === 'POST') {
      const body = await request.json()
      if (Array.isArray(body?.teams)) {
        const saved = []
        for (const raw of body.teams.slice(0, 5000)) saved.push(await writeTeam(env, raw, true))
        return json({ ok: true, source: 'd1', count: saved.length, teams: saved, updatedAt: now() })
      }
      const team = await writeTeam(env, body?.team ?? body, false)
      return json({ ok: true, source: 'd1', team, updatedAt: now() }, 201)
    }
    if (method === 'PUT') {
      const body = await request.json()
      const raw = body?.team ?? body
      const id = url.searchParams.get('id') || raw?.id
      if (!id) return json({ ok: false, error: '缺少配队 id' }, 400)
      const existing = await env.DB.prepare('SELECT 1 AS found FROM teams WHERE id = ?').bind(id).first()
      if (!existing) return json({ ok: false, error: '配队不存在：' + id }, 404)
      const team = await writeTeam(env, { ...raw, id }, true)
      return json({ ok: true, source: 'd1', team, updatedAt: now() })
    }
    if (method === 'DELETE') {
      let id = url.searchParams.get('id')
      if (!id) { try { id = (await request.json())?.id } catch { /* ignore */ } }
      if (!id) return json({ ok: false, error: '缺少配队 id' }, 400)
      const result = await env.DB.prepare('DELETE FROM teams WHERE id = ?').bind(id).run()
      if (!result.meta?.changes) return json({ ok: false, error: '配队不存在：' + id }, 404)
      return json({ ok: true, source: 'd1', deleted: id, updatedAt: now() })
    }
    return json({ ok: false, error: '不支持的方法' }, 405)
  } catch (error) {
    return json({ ok: false, error: error?.message || 'D1 请求失败' }, error?.status || 500)
  }
}
