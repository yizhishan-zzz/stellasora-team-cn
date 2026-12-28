/** /api/image —— 更新日志配图 / 维护人员头像，D1 media 表存储，单张 ≤ 1.5 MiB。 */
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
})
const MAX_BYTES = Math.round(1.5 * 1024 * 1024)
const now = () => new Date().toISOString()
function canWrite(env, request) {
  // 线上写接口必须配置 Pages Secret；未配置时拒绝写入，而不是默认放行。
  return Boolean(env.ADMIN_API_TOKEN) && (request.headers.get('x-admin-token') || '') === env.ADMIN_API_TOKEN
}
function decodeBase64(b64) {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}
export async function onRequest(context) {
  const { request, env } = context
  const url = new URL(request.url)
  try {
    if (request.method === 'GET') {
      const id = url.searchParams.get('id') || ''
      if (!/^[A-Za-z0-9_.-]{1,120}$/.test(id)) return json({ ok: false, error: '图片 id 无效' }, 400)
      if (env.DB) {
        try {
          const row = await env.DB.prepare('SELECT mime, data FROM media WHERE id = ?').bind(id).first()
          if (row) {
            const raw = row.data
            const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array(raw || [])
            return new Response(bytes, { status: 200, headers: { 'Content-Type': row.mime || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' } })
          }
        } catch { /* D1 尚未绑定或暂不可用：旧图仍可由只读静态兜底提供 */ }
      }
      // 首次上线前在本机编辑并上传的图片随站点只读发布，D1 暂无绑定或尚未导入 media 时也能显示。
      return new Response(null, { status: 302, headers: { Location: '/assets/uploads/' + encodeURIComponent(id), 'Cache-Control': 'public, max-age=300' } })
    }
    if (!env.DB) return json({ ok: false, error: 'D1 绑定 DB 未配置' }, 503)
    if (request.method !== 'POST') return json({ ok: false, error: '不支持的方法' }, 405)
    if (!canWrite(env, request)) return json({ ok: false, error: '缺少或错误的管理 API 令牌' }, 401)
    const body = await request.json()
    const m = /^data:image\/(png|jpeg|jpg|webp);base64,([\s\S]+)$/i.exec(String(body?.dataUrl || ''))
    if (!m) return json({ ok: false, error: '图片格式不对（只支持 png/jpg/webp）' }, 400)
    const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase()
    const bytes = decodeBase64(m[2])
    if (!bytes.length) return json({ ok: false, error: '图片为空' }, 400)
    if (bytes.length > MAX_BYTES) return json({ ok: false, error: '图片超过 1.5 MB（当前 ' + (bytes.length / 1024).toFixed(0) + ' KB），请压缩后再上传' }, 413)
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
    const rand = Array.from(crypto.getRandomValues(new Uint8Array(3))).map(x => x.toString(16).padStart(2, '0')).join('')
    const id = 'xtlr_' + stamp + '_' + rand + '.' + ext
    await env.DB.prepare('INSERT INTO media(id, mime, filename, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, 'image/' + (ext === 'jpg' ? 'jpeg' : ext), String(body?.name || id).slice(0, 120), bytes.length, bytes, now()).run()
    const src = '/api/image?id=' + encodeURIComponent(id)
    return json({ ok: true, id, path: src, src, size: bytes.length }, 201)
  } catch (error) {
    return json({ ok: false, error: error?.message || '图片请求失败' }, 500)
  }
}
