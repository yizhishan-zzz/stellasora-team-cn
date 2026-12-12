/**
 * POST /api/migrate?key=XXX&batch=12 —— 把旧格式数据搬进新的 tot
 *
 * 旧数据有两种：
 *   day:<日期>  第一版写的每日计数器（含 page/items）
 *   e:<ts>-<r>  第二版写的追加式事件（每批一个 key）
 *
 * 两个时期互不重叠，所以直接相加不会重复计算。
 * 因为每次请求的 KV 子请求有上限（约 50 次），这里分批搬：
 * 每次先处理 day:*（最多 20 个），再处理 batch 个 e:*，
 * 前端循环调用直到 done=true。
 */
export async function onRequestPost(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get('key') || '';
  const batch = Math.min(20, Math.max(4, Number(url.searchParams.get('batch') || 12)));
  if (!env.STATS) return json({ ok: false, error: 'KV STATS 未绑定' }, 503);
  if (!env.STATS_KEY) return json({ ok: false, error: '未设置 STATS_KEY' }, 503);
  if (key !== env.STATS_KEY) return json({ ok: false, error: '密钥不正确' }, 401);

  let o = null;
  try { const raw = await env.STATS.get('tot'); o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
  if (!o || typeof o !== 'object') o = {};
  o.pv = o.pv || 0; o.clk = o.clk || 0;
  o.days = o.days || {}; o.items = o.items || {}; o.page = o.page || {};

  let processed = 0;

  // ===== 第一步：旧每日计数器 day:* =====
  const dayList = await env.STATS.list({ prefix: 'day:', limit: 20 });
  for (const k of (dayList.keys || [])) {
    const raw = await env.STATS.get(k.name);
    if (raw) {
      try {
        const d = JSON.parse(raw);
        const date = k.name.replace('day:', '');
        // 注意：旧的 tot 计数器里已经包含这些 day 数据，所以只补每日明细，
        // 不再加到总计/页面/点击明细里，否则会重复计算。
        const cell = o.days[date] || (o.days[date] = { pv: 0, clk: 0 });
        cell.pv += d.pv || 0;
        cell.clk += d.clk || 0;
      } catch (e) {}
    }
    await env.STATS.delete(k.name);
    processed++;
  }
  const hasMoreDays = !dayList.list_complete;

  // ===== 第二步：追加式事件 e:* =====
  const evList = await env.STATS.list({ prefix: 'e:', limit: batch });
  for (const k of (evList.keys || [])) {
    const raw = await env.STATS.get(k.name);
    if (raw) {
      try {
        const ts = Number(String(k.name).slice(2).split('-')[0]) || Date.now();
        const date = bjDay(ts);
        const cell = o.days[date] || (o.days[date] = { pv: 0, clk: 0 });
        JSON.parse(raw).forEach(ev => {
          if (!ev || !ev.t) return;
          const id = String(ev.id == null ? '' : ev.id);
          if (ev.t === 'pv') { o.pv++; cell.pv++; o.page[id] = (o.page[id] || 0) + 1; }
          else { o.clk++; cell.clk++; const k2 = String(ev.k || 'other') + ':' + id; o.items[k2] = (o.items[k2] || 0) + 1; }
        });
      } catch (e) {}
    }
    await env.STATS.delete(k.name);
    processed++;
  }
  const hasMoreEvents = !evList.list_complete;

  await env.STATS.put('tot', JSON.stringify(o));

  return json({
    ok: true,
    processed: processed,
    done: !hasMoreDays && !hasMoreEvents,
    pv: o.pv,
    clk: o.clk,
    days: Object.keys(o.days).length
  });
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
