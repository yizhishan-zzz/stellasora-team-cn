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
  // 每次请求的 KV 操作必须控制在 50 次以内：
  //   1 读 tot + 1 列表(day) + N*2(读+删) + 1 列表(e) + M*2(读+删) + 1 写 tot
  //   取 N=4、M=8 → 约 28 次，安全。
  const evLimit = Math.min(10, Math.max(2, Number(url.searchParams.get('batch') || 8)));
  const dayLimit = 4;
  if (!env.STATS) return json({ ok: false, error: 'KV STATS 未绑定' }, 503);
  if (!env.STATS_KEY) return json({ ok: false, error: '未设置 STATS_KEY' }, 503);
  if (key !== env.STATS_KEY) return json({ ok: false, error: '密钥不正确' }, 401);

  // ===== 只检查不修改（dry=1）：数一下还剩多少旧数据 =====
  if (url.searchParams.get('dry') === '1') {
    const eList = await env.STATS.list({ prefix: 'e:', limit: 1000 });
    const dList = await env.STATS.list({ prefix: 'day:', limit: 1000 });
    let totPv = 0, totClk = 0;
    try { const raw = await env.STATS.get('tot'); const t = raw ? JSON.parse(raw) : null; totPv = (t && t.pv) || 0; totClk = (t && t.clk) || 0; } catch (e) {}
    return json({
      ok: true,
      dry: true,
      eventKeys: (eList.keys || []).length,
      eventKeysComplete: !!eList.list_complete,
      dayKeys: (dList.keys || []).length,
      dayKeysComplete: !!dList.list_complete,
      totPv: totPv,
      totClk: totClk
    });
  }

  let o = null;
  try { const raw = await env.STATS.get('tot'); o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
  if (!o || typeof o !== 'object') o = {};
  o.pv = o.pv || 0; o.clk = o.clk || 0;
  o.days = o.days || {}; o.items = o.items || {}; o.page = o.page || {};

  // 迁移记账：旧计数器有并发丢失的毛病，所以最后按「较大值」重算
  //   pv = max(旧 tot, day 累计) + 事件累计
  if (!o._mig) {
    o._mig = { basePv: o.pv || 0, baseClk: o.clk || 0, dayPv: 0, dayClk: 0, evPv: 0, evClk: 0 };
  }

  let processed = 0;

  // ===== 第一步：旧每日计数器 day:* =====
  const dayList = await env.STATS.list({ prefix: 'day:', limit: dayLimit });
  for (const k of (dayList.keys || [])) {
    const raw = await env.STATS.get(k.name);
    if (raw) {
      try {
        const d = JSON.parse(raw);
        const date = k.name.replace('day:', '');
        const cell = o.days[date] || (o.days[date] = { pv: 0, clk: 0 });
        cell.pv += d.pv || 0;
        cell.clk += d.clk || 0;
        o._mig.dayPv += d.pv || 0;
        o._mig.dayClk += d.clk || 0;
        // 页面 / 明细按 key 取较大值：既不重复加，又能补回旧计数器丢失的部分
        Object.keys(d.page || {}).forEach(x => { o.page[x] = Math.max(o.page[x] || 0, d.page[x] || 0); });
        Object.keys(d.items || {}).forEach(x => { o.items[x] = Math.max(o.items[x] || 0, d.items[x] || 0); });
      } catch (e) {}
    }
    await env.STATS.delete(k.name);
    processed++;
  }
  const hasMoreDays = !dayList.list_complete;

  // ===== 第二步：追加式事件 e:* =====
  const evList = await env.STATS.list({ prefix: 'e:', limit: evLimit });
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
          if (ev.t === 'pv') { o.pv++; o._mig.evPv++; cell.pv++; o.page[id] = (o.page[id] || 0) + 1; }
          else { o.clk++; o._mig.evClk++; cell.clk++; const k2 = String(ev.k || 'other') + ':' + id; o.items[k2] = (o.items[k2] || 0) + 1; }
        });
      } catch (e) {}
    }
    await env.STATS.delete(k.name);
    processed++;
  }
  const hasMoreEvents = !evList.list_complete;

  // 重算总计：旧计数器丢失的部分会被 day 累计补回来
  o.pv = Math.max(o._mig.basePv, o._mig.dayPv) + o._mig.evPv;
  o.clk = Math.max(o._mig.baseClk, o._mig.dayClk) + o._mig.evClk;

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
