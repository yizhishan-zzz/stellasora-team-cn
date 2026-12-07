/**
 * POST /api/track  —— 埋点收集（Cloudflare Pages Function）
 *
 * 需要 KV 绑定 STATS（Pages 项目 → 设置 → 函数 → KV 命名空间绑定）。
 * 没绑定也不会报错，直接返回 noop，页面照常工作。
 *
 * 存储结构（KV key）：
 *   day:YYYY-MM-DD  → { pv, clk, page:{}, items:{} }
 *   tot            → { pv, clk, page:{}, items:{} }
 * 说明：item 以 'k:id' 形式累计，例如 character:hualing。
 */
export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.STATS) return json({ ok: true, mode: 'noop', reason: 'KV STATS 未绑定' });

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'bad json' }, 400); }
  const events = (body && Array.isArray(body.events)) ? body.events.slice(0, 200) : [];
  if (!events.length) return json({ ok: true, mode: 'kv', count: 0 });

  const d = new Date();
  const day = d.toISOString().slice(0, 10);

  const readKey = async (key) => {
    try { const v = await env.STATS.get(key); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  };
  const blank = () => ({ pv: 0, clk: 0, page: {}, items: {} });

  const dayObj = (await readKey('day:' + day)) || blank();
  const totObj = (await readKey('tot')) || blank();

  const bump = (o, ev) => {
    if (ev.t === 'pv') { o.pv++; } else { o.clk++; }
    const key = ev.k + ':' + String(ev.id || '').slice(0, 64);
    if (ev.t === 'pv') { o.page[String(ev.id || '')] = (o.page[String(ev.id || '')] || 0) + 1; }
    else { o.items[key] = (o.items[key] || 0) + 1; }
  };
  events.forEach((ev) => { if (ev && ev.t && ev.k) { bump(dayObj, ev); bump(totObj, ev); } });

  await env.STATS.put('day:' + day, JSON.stringify(dayObj));
  await env.STATS.put('tot', JSON.stringify(totObj));
  return json({ ok: true, mode: 'kv', count: events.length });
}

export async function onRequestGet() { return json({ ok: false, error: '请用 POST' }, 405); }

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
