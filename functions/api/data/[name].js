/** /api/data/:name —— D1 文档覆盖层（旅人加点、纹章、更新日志、致谢、加强标记）。 */
const ALLOWED = {
  'char-meta': ['chars', 'object'],
  'char-builds': ['builds', 'object'],
  'char-emblems': ['emblems', 'object'],
  'updates': ['entries', 'array'],
  'thanks': ['entries', 'array'],
}
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
})
const now = () => new Date().toISOString()
function canWrite(env, request) {
  // 线上写接口必须配置 Pages Secret；未配置时拒绝写入，而不是默认放行。
  return Boolean(env.ADMIN_API_TOKEN) && (request.headers.get('x-admin-token') || '') === env.ADMIN_API_TOKEN
}

export async function onRequest(context) {
  const { request, env, params } = context
  if (!env.DB) return json({ ok: false, error: 'D1 绑定 DB 未配置' }, 503)
  const name = String(params?.name || '')
  const spec = ALLOWED[name]
  if (!spec) return json({ ok: false, error: '不支持的数据文件' }, 404)
  const [key, type] = spec
  try {
    if (request.method === 'GET') {
      const row = await env.DB.prepare('SELECT payload, updated_at FROM site_documents WHERE name = ?').bind(name).first()
      if (!row) return json({ ok: false, error: '尚无站内保存的数据，请使用静态兜底文件' }, 404)
      return new Response(row.payload, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Document-Updated-At': row.updated_at } })
    }
    if (request.method !== 'PUT' && request.method !== 'POST') return json({ ok: false, error: '不支持的方法' }, 405)
    if (!canWrite(env, request)) return json({ ok: false, error: '缺少或错误的管理 API 令牌' }, 401)
    const obj = await request.json()
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return json({ ok: false, error: '数据格式不对：需要 JSON 对象' }, 400)
    const got = obj[key]
    if (type === 'array' ? !Array.isArray(got) : (!got || typeof got !== 'object' || Array.isArray(got))) {
      return json({ ok: false, error: '缺少字段 ' + key + '（应为' + (type === 'array' ? '数组' : '对象') + '）' }, 400)
    }
    obj.updatedAt = now()
    const payload = JSON.stringify(obj)
    if (payload.length > 4 * 1024 * 1024) return json({ ok: false, error: '数据过大（上限 4 MiB）' }, 413)
    await env.DB.prepare('INSERT INTO site_documents(name, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at').bind(name, payload, obj.updatedAt).run()
    const count = type === 'array' ? got.length : Object.keys(got).length
    return json({ ok: true, source: 'd1', count, updatedAt: obj.updatedAt })
  } catch (error) {
    return json({ ok: false, error: error?.message || 'D1 文档请求失败' }, 500)
  }
}
