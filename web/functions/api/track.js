/**
 * POST /api/track —— 埋点收集（Cloudflare Pages Function）
 *
 * 存储：单个 KV key「tot」里存全部聚合结果
 *   { pv, clk, page:{}, items:{}, days:{ 'YYYY-MM-DD': {pv,clk} } }
 *
 * 为了省 KV 操作数：整个请求无论带多少数据，都固定 1 次读 + 1 次写。
 *
 * 支持两种请求体（向后兼容）：
 *   新版（analytics.js 现在用的，聚合上报）：
 *     { v: 2, days: { 'YYYY-MM-DD': { pv, clk, page:{ 页面: 次数 }, items:{ '类别:ID': 次数 } } } }
 *   旧版（兼容老缓存页面）：
 *     { events: [ { t:'pv'|'clk', k, id, p } ] }
 *
 * 需要 KV 绑定 STATS；没绑定就返回 noop。
 */
const KEY = 'tot';

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.STATS) return json({ ok: true, mode: 'noop', reason: 'KV STATS 未绑定' });

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'bad json' }, 400); }

  const aggDays = (body && body.days && typeof body.days === 'object' && !Array.isArray(body.days)) ? body.days : null;
  const events = (body && Array.isArray(body.events)) ? body.events.slice(0, 200) : [];
  if ((!aggDays || !Object.keys(aggDays).length) && !events.length) return json({ ok: true, mode: 'kv', count: 0 });

  let o = null;
  try { const raw = await env.STATS.get(KEY); o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
  if (!o || typeof o !== 'object') o = {};
  if (!o.days) o.days = {};
  if (!o.items) o.items = {};
  if (!o.page) o.page = {};
  o.pv = o.pv || 0;
  o.clk = o.clk || 0;

  let addedPv = 0, addedClk = 0;

  // ---- 新版：按日聚合 ----
  if (aggDays) {
    for (const day of Object.keys(aggDays).slice(0, 14)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      const src = aggDays[day];
      if (!src || typeof src !== 'object') continue;
      const pv = Math.max(0, Math.floor(Number(src.pv) || 0));
      const clk = Math.max(0, Math.floor(Number(src.clk) || 0));
      const d = o.days[day] || (o.days[day] = { pv: 0, clk: 0 });
      o.pv += pv; d.pv += pv; addedPv += pv;
      o.clk += clk; d.clk += clk; addedClk += clk;
      if (src.page && typeof src.page === 'object') {
        for (const k of Object.keys(src.page).slice(0, 80)) {
          const n = Math.max(0, Math.floor(Number(src.page[k]) || 0));
          if (!n) continue;
          const id = String(k).slice(0, 80);
          o.page[id] = (o.page[id] || 0) + n;
        }
      }
      if (src.items && typeof src.items === 'object') {
        for (const k of Object.keys(src.items).slice(0, 300)) {
          const n = Math.max(0, Math.floor(Number(src.items[k]) || 0));
          if (!n) continue;
          const key = String(k).slice(0, 110);
          o.items[key] = (o.items[key] || 0) + n;
        }
      }
    }
  }

  // ---- 旧版：逐条事件（兼容）----
  if (events.length) {
    const day = bjDay(Date.now());
    const d = o.days[day] || (o.days[day] = { pv: 0, clk: 0 });
    events.forEach(ev => {
      if (!ev || !ev.t || !ev.k) return;
      const id = String(ev.id == null ? '' : ev.id).slice(0, 80);
      const cat = String(ev.k).slice(0, 24);
      if (ev.t === 'pv') {
        o.pv++; d.pv++; addedPv++;
        o.page[id] = (o.page[id] || 0) + 1;
      } else {
        o.clk++; d.clk++; addedClk++;
        const k2 = cat + ':' + id;
        o.items[k2] = (o.items[k2] || 0) + 1;
      }
    });
  }

  // 不做任何裁剪：每日数据与明细永久保留
  await env.STATS.put(KEY, JSON.stringify(o));
  return json({ ok: true, mode: 'kv', pv: addedPv, clk: addedClk });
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
