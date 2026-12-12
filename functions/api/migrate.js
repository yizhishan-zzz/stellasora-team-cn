/**
 * POST /api/migrate?key=XXX —— 把旧格式数据搬进新的 tot
 *
 * 旧数据：day:<日期>（第一版每日计数）、e:<ts>-<r>（第二版事件批次）
 *
 * ⚠️ 不删除任何旧 key！
 *   KV 免费额度里「删除」只有 1000 次/天，逐个删会把额度烧光。
 *   改成在 tot._done 里记账，处理过的 key 直接跳过。
 *   每次请求固定约 9 次 KV 操作（1 读 + 2 列表 + 若干读 + 1 写）。
 *
 * 参数：
 *   dry=1      只统计还剩多少旧数据，不写入
 *   batch=N    单轮最多处理多少个 key（默认 6）
 */
export async function onRequestPost(context) {
  const { env, request } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get('key') || '';
  const batch = Math.min(10, Math.max(2, Number(url.searchParams.get('batch') || 6)));
  if (!env.STATS) return json({ ok: false, error: 'KV STATS 未绑定' }, 503);
  if (!env.STATS_KEY) return json({ ok: false, error: '未设置 STATS_KEY' }, 503);
  if (key !== env.STATS_KEY) return json({ ok: false, error: '密钥不正确' }, 401);

  // 列出全部旧 key（每种前缀只花 1 次 list）
  const eList = await env.STATS.list({ prefix: 'e:', limit: 1000 });
  const dList = await env.STATS.list({ prefix: 'day:', limit: 1000 });
  const eNames = (eList.keys || []).map(k => k.name);
  const dNames = (dList.keys || []).map(k => k.name);

  let o = null;
  try { const raw = await env.STATS.get('tot'); o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
  if (!o || typeof o !== 'object') o = {};
  o.pv = o.pv || 0; o.clk = o.clk || 0;
  o.days = o.days || {}; o.items = o.items || {}; o.page = o.page || {};
  o._done = o._done || {};

  const todoD = dNames.filter(n => !o._done[n]);
  const todoE = eNames.filter(n => !o._done[n]);

  // ===== 只检查 =====
  if (url.searchParams.get('dry') === '1') {
    return json({
      ok: true, dry: true,
      eventKeys: eNames.length, dayKeys: dNames.length,
      pending: todoE.length + todoD.length,
      totalOld: eNames.length + dNames.length,
      totPv: o.pv, totClk: o.clk
    });
  }

  if (!todoD.length && !todoE.length) {
    // 已经全部导入过：清掉记账，标记完成
    return json({ ok: true, processed: 0, done: true, pv: o.pv, clk: o.clk, days: Object.keys(o.days).length, pending: 0 });
  }

  if (!o._mig) {
    o._mig = { basePv: o.pv, baseClk: o.clk, dayPv: 0, dayClk: 0, evPv: 0, evClk: 0 };
  }

  let processed = 0;

  // ===== 旧每日计数器 =====（每天最多 3 个，避免一次读太多）
  for (const name of todoD.slice(0, 3)) {
    const raw = await env.STATS.get(name);
    if (raw) {
      try {
        const d = JSON.parse(raw);
        const date = name.replace('day:', '');
        const cell = o.days[date] || (o.days[date] = { pv: 0, clk: 0 });
        cell.pv += d.pv || 0;
        cell.clk += d.clk || 0;
        o._mig.dayPv += d.pv || 0;
        o._mig.dayClk += d.clk || 0;
        Object.keys(d.page || {}).forEach(x => { o.page[x] = Math.max(o.page[x] || 0, d.page[x] || 0); });
        Object.keys(d.items || {}).forEach(x => { o.items[x] = Math.max(o.items[x] || 0, d.items[x] || 0); });
      } catch (e) {}
    }
    o._done[name] = 1;
    processed++;
  }

  // ===== 事件批次 =====（剩余额度用来读事件）
  const evQuota = Math.max(2, batch - Math.min(3, todoD.length));
  for (const name of todoE.slice(0, evQuota)) {
    const raw = await env.STATS.get(name);
    if (raw) {
      try {
        const ts = Number(String(name).slice(2).split('-')[0]) || Date.now();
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
    o._done[name] = 1;
    processed++;
  }

  // 总计取较大值，旧计数器丢失的部分由 day 累计补回
  o.pv = Math.max(o._mig.basePv, o._mig.dayPv) + o._mig.evPv;
  o.clk = Math.max(o._mig.baseClk, o._mig.dayClk) + o._mig.evClk;

  await env.STATS.put('tot', JSON.stringify(o));

  const leftD = todoD.length - Math.min(3, todoD.length);
  const leftE = Math.max(0, todoE.length - evQuota);
  return json({
    ok: true,
    processed: processed,
    done: leftD <= 0 && leftE <= 0,
    pending: Math.max(0, leftD) + leftE,
    pv: o.pv, clk: o.clk, days: Object.keys(o.days).length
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
