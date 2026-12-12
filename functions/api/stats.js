/**
 * GET /api/stats?key=XXX —— 读取统计（仅管理员）
 *
 * 只读一个 KV key（tot），每次请求固定 1 次 KV 读，不会触发子请求上限。
 */
export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get('key') || '';
  if (!env.STATS) return json({ ok: false, error: 'KV STATS 未绑定' }, 503);
  if (!env.STATS_KEY) return json({ ok: false, error: '未设置 STATS_KEY' }, 503);
  if (key !== env.STATS_KEY) return json({ ok: false, error: '密钥不正确' }, 401);

  let o = null;
  try { const raw = await env.STATS.get('tot'); o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
  if (!o || typeof o !== 'object') o = {};

  const days = o.days || {};
  const series = Object.keys(days).sort().map(d => ({ date: d, pv: days[d].pv || 0, clk: days[d].clk || 0 }));

  return json({
    ok: true,
    today: bjDay(Date.now()),
    series: series,
    totals: { pv: o.pv || 0, clk: o.clk || 0, page: o.page || {}, items: o.items || {} }
  });
}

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
