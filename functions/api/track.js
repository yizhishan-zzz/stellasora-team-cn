/**
 * POST /api/track —— 埋点收集（Cloudflare Pages Function）
 *
 * 存储：单个 KV key「tot」里存全部聚合结果
 *   { pv, clk, page:{}, items:{}, days:{ 'YYYY-MM-DD': {pv,clk} } }
 *
 * 为什么只用一个 key：Pages Functions 每次请求的 KV 子请求有上限
 * （免费版约 50 次）。之前「一个事件一个 key + 读取时全量扫描」会超限，
 * 函数抛异常 → 前端拿到 HTML 错误页。单键方案固定 1 读 1 写。
 *
 * 需要 KV 绑定 STATS；没绑定就返回 noop。
 */
const KEY = 'tot';

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.STATS) return json({ ok: true, mode: 'noop', reason: 'KV STATS 未绑定' });

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'bad json' }, 400); }
  const events = (body && Array.isArray(body.events)) ? body.events.slice(0, 200) : [];
  if (!events.length) return json({ ok: true, mode: 'kv', count: 0 });

  let o = null;
  try { const raw = await env.STATS.get(KEY); o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
  if (!o || typeof o !== 'object') o = {};
  if (!o.days) o.days = {};
  if (!o.items) o.items = {};
  if (!o.page) o.page = {};
  o.pv = o.pv || 0;
  o.clk = o.clk || 0;

  const day = bjDay(Date.now());
  const d = o.days[day] || (o.days[day] = { pv: 0, clk: 0 });

  events.forEach(ev => {
    if (!ev || !ev.t || !ev.k) return;
    const id = String(ev.id == null ? '' : ev.id).slice(0, 80);
    const cat = String(ev.k).slice(0, 24);
    if (ev.t === 'pv') {
      o.pv++; d.pv++;
      o.page[id] = (o.page[id] || 0) + 1;
    } else {
      o.clk++; d.clk++;
      const k2 = cat + ':' + id;
      o.items[k2] = (o.items[k2] || 0) + 1;
    }
  });

  // 不做任何裁剪：每日数据与明细永久保留
  await env.STATS.put(KEY, JSON.stringify(o));
  return json({ ok: true, mode: 'kv', count: events.length });
}

export async function onRequestGet() { return json({ ok: false, error: '请用 POST' }, 405); }

function bjDay(ts) {
  const bj = new Date(ts + 8 * 3600 * 1000);
  return bj.getUTCFullYear() + '-' + String(bj.getUTCMonth() + 1).padStart(2, '0') + '-' + String(bj.getUTCDate()).padStart(2, '0');
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
