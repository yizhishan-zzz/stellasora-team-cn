/**
 * POST /api/track —— 埋点收集（Cloudflare Pages Function）
 *
 * 存储方式：每个请求写一个独立 KV key（追加式），不做读-改-写。
 * 这样并发上报也不会互相覆盖（之前用计数器会丢数据）。
 *
 *   e:<时间戳>-<随机>  → [ {t,k,id,p}, ... ]   单次上报的事件数组
 *   expirationTtl 400 天自动过期，避免无限增长
 *
 * 需要 KV 绑定 STATS；没绑定就返回 noop，页面照常工作。
 */
export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.STATS) return json({ ok: true, mode: 'noop', reason: 'KV STATS 未绑定' });

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'bad json' }, 400); }
  const events = (body && Array.isArray(body.events)) ? body.events.slice(0, 200) : [];
  if (!events.length) return json({ ok: true, mode: 'kv', count: 0 });

  const clean = events.filter(e => e && e.t && e.k).map(e => ({
    t: e.t === 'pv' ? 'pv' : 'clk',
    k: String(e.k).slice(0, 24),
    id: String(e.id == null ? '' : e.id).slice(0, 80),
    p: String(e.p || '').slice(0, 24)
  }));

  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  await env.STATS.put('e:' + ts + '-' + rand, JSON.stringify(clean), { expirationTtl: 400 * 86400 });
  return json({ ok: true, mode: 'kv', count: clean.length });
}

export async function onRequestGet() { return json({ ok: false, error: '请用 POST' }, 405); }

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
