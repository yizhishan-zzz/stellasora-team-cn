/**
 * GET /api/stats?key=XXX  —— 读取统计（仅管理员）
 *
 * 需要在 Pages 项目里配置环境变量 STATS_KEY（自定义密钥）。
 * 未配置 STATS_KEY 时接口直接 503，避免数据裸奔。
 */
export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get('key') || '';
  if (!env.STATS) return json({ ok: false, error: 'KV STATS 未绑定' }, 503);
  if (!env.STATS_KEY) return json({ ok: false, error: '未设置 STATS_KEY' }, 503);
  if (key !== env.STATS_KEY) return json({ ok: false, error: '密钥不正确' }, 401);

  const days = Number(url.searchParams.get('days') || 120);
  const totRaw = await env.STATS.get('tot');
  const tot = totRaw ? JSON.parse(totRaw) : { pv: 0, clk: 0, page: {}, items: {} };

  const list = await env.STATS.list({ prefix: 'day:', limit: 1000 });
  const dayMap = {};
  for (const k of list.keys) {
    const v = await env.STATS.get(k.name);
    if (v) dayMap[k.name.replace('day:', '')] = JSON.parse(v);
  }
  const keys = Object.keys(dayMap).sort().slice(-days);
  const series = keys.map((k) => ({ date: k, pv: dayMap[k].pv || 0, clk: dayMap[k].clk || 0 }));

  return json({ ok: true, today: new Date().toISOString().slice(0, 10), series, totals: tot });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
