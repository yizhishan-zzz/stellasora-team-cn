/**
 * GET /api/stats?key=XXX&days=182 —— 读取统计（仅管理员）
 *
 * 从追加式事件 key（e:*）现场聚合，另外兼容旧的 day:/tot 计数器。
 * 需要环境变量 STATS_KEY；未设置直接 503，避免数据裸奔。
 */
const MAX_KEYS = 8000;

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get('key') || '';
  if (!env.STATS) return json({ ok: false, error: 'KV STATS 未绑定' }, 503);
  if (!env.STATS_KEY) return json({ ok: false, error: '未设置 STATS_KEY' }, 503);
  if (key !== env.STATS_KEY) return json({ ok: false, error: '密钥不正确' }, 401);

  const days = Math.min(400, Math.max(7, Number(url.searchParams.get('days') || 182)));

  const blank = () => ({ pv: 0, clk: 0, page: {}, items: {} });
  const totals = blank();
  const byDay = {};
  const dayOf = (ts) => {
    const d = new Date(ts);
    const tz = 8 * 3600 * 1000;                     // 按北京时间归档
    const bj = new Date(d.getTime() + tz);
    return bj.getUTCFullYear() + '-' + String(bj.getUTCMonth() + 1).padStart(2, '0') + '-' + String(bj.getUTCDate()).padStart(2, '0');
  };

  const applyEvent = (ev, dayKey) => {
    const target = byDay[dayKey] || (byDay[dayKey] = blank());
    const add = (o) => {
      if (ev.t === 'pv') { o.pv++; o.page[ev.id || ''] = (o.page[ev.id || ''] || 0) + 1; }
      else { o.clk++; o.items[ev.k + ':' + ev.id] = (o.items[ev.k + ':' + ev.id] || 0) + 1; }
    };
    add(target);
    add(totals);
  };

  // ===== 1. 读追加式事件（分页） =====
  let cursor = undefined;
  let seen = 0;
  let truncated = false;
  while (true) {
    const list = await env.STATS.list({ prefix: 'e:', limit: 1000, cursor });
    const keys = list.keys || [];
    seen += keys.length;
    if (seen > MAX_KEYS) { truncated = true; break; }
    const vals = await Promise.all(keys.map(k => env.STATS.get(k.name)));
    keys.forEach((k, idx) => {
      const ts = Number(String(k.name).slice(2).split('-')[0]) || 0;
      const dayKey = ts ? dayOf(ts) : 'unknown';
      let arr = [];
      try { arr = JSON.parse(vals[idx] || '[]'); } catch (e) { arr = []; }
      arr.forEach(ev => { if (ev && ev.t && ev.k) applyEvent(ev, dayKey); });
    });
    if (list.list_complete) break;
    cursor = list.cursor;
    if (!cursor) break;
  }

  // ===== 2. 兼容旧计数器（day:/tot） =====
  try {
    const oldKeys = await env.STATS.list({ prefix: 'day:', limit: 400 });
    for (const k of oldKeys.keys) {
      const v = await env.STATS.get(k.name);
      if (!v) continue;
      const o = JSON.parse(v);
      const dk = k.name.replace('day:', '');
      const t = byDay[dk] || (byDay[dk] = blank());
      t.pv += o.pv || 0; t.clk += o.clk || 0;
      Object.keys(o.page || {}).forEach(x => { t.page[x] = (t.page[x] || 0) + o.page[x]; });
      Object.keys(o.items || {}).forEach(x => { t.items[x] = (t.items[x] || 0) + o.items[x]; });
    }
    const totRaw = await env.STATS.get('tot');
    if (totRaw) {
      const o = JSON.parse(totRaw);
      totals.pv += o.pv || 0; totals.clk += o.clk || 0;
      Object.keys(o.page || {}).forEach(x => { totals.page[x] = (totals.page[x] || 0) + o.page[x]; });
      Object.keys(o.items || {}).forEach(x => { totals.items[x] = (totals.items[x] || 0) + o.items[x]; });
    }
  } catch (e) {}

  const dates = Object.keys(byDay).sort().slice(-days);
  const series = dates.map(d => ({ date: d, pv: byDay[d].pv || 0, clk: byDay[d].clk || 0 }));
  const tzToday = new Date(Date.now() + 8 * 3600 * 1000);
  const today = tzToday.getUTCFullYear() + '-' + String(tzToday.getUTCMonth() + 1).padStart(2, '0') + '-' + String(tzToday.getUTCDate()).padStart(2, '0');

  return json({ ok: true, today, series, totals, eventsScanned: seen, truncated });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
