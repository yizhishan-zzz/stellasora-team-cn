/**
 * POST /api/reset?key=XXX —— 清空统计数据（仅管理员）
 *
 * 删除所有 e:*（事件）、day:*（旧计数器）、tot（旧总计）
 * 需要 env.STATS（KV）与 env.STATS_KEY（密钥）。
 */
export async function onRequestPost(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const key = url.searchParams.get('key') || '';
  if (!env.STATS) return json({ ok: false, error: 'KV STATS 未绑定' }, 503);
  if (!env.STATS_KEY) return json({ ok: false, error: '未设置 STATS_KEY' }, 503);
  if (key !== env.STATS_KEY) return json({ ok: false, error: '密钥不正确' }, 401);

  let deleted = 0;
  const prefix = url.searchParams.get('prefix') || '';
  const prefixes = prefix ? [prefix] : ['e:', 'day:', 'tot'];

  for (const p of prefixes) {
    let cursor = undefined;
    for (let page = 0; page < 20; page++) {
      const list = await env.STATS.list({ prefix: p, limit: 1000, cursor });
      const keys = list.keys || [];
      for (const k of keys) {
        await env.STATS.delete(k.name);
        deleted++;
      }
      if (list.list_complete) break;
      cursor = list.cursor;
      if (!cursor) break;
    }
  }

  return json({ ok: true, deleted });
}

export async function onRequestGet() { return json({ ok: false, error: '请用 POST' }, 405); }

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
