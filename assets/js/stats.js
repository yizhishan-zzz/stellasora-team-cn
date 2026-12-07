/**
 * stats.js —— 后台统计页（仅管理员可见）
 *
 * 数据来源有两种：
 *  1) 线上：GET /api/stats?key=<STATS_KEY>（Cloudflare Pages Function + KV）
 *  2) 本机：localStorage 里的 ss_stats_local（没配置后端时也能看自己的记录）
 */
const STATS_KEY_LS = 'ss_stats_key';
const STATS_LOCAL = 'ss_stats_local';

function statsKey() { try { return localStorage.getItem(STATS_KEY_LS) || ''; } catch (e) { return ''; } }
function statsLocal() {
  try {
    const raw = localStorage.getItem(STATS_LOCAL);
    const s = raw ? JSON.parse(raw) : null;
    return s || { days: {}, items: {}, page: {} };
  } catch (e) { return { days: {}, items: {}, page: {} }; }
}

// 把 id 换成中文名
function statsName(cat, id) {
  try {
    if (cat === 'character') { const c = (DATA.characters || []).find(x => String(x.id) === String(id)); return c ? c.name : id; }
    if (cat === 'pattern') { const p = (DATA.patterns || []).find(x => String(x.id) === String(id)); return p ? p.name : id; }
    if (cat === 'team') { const t = (DATA.presetTeams || []).find(x => String(x.id) === String(id)); return t ? t.name : id; }
  } catch (e) {}
  const map = { home: '首页', characters: '旅人图鉴', patterns: '秘纹图鉴', teams: '配队方案', updates: '更新日志', stats: '数据统计', character: '旅人详情', pattern: '秘纹详情', team: '配队详情' };
  return map[id] || id;
}

function heatLevel(n, max) {
  if (!n) return 0;
  const r = n / Math.max(max, 1);
  if (r > 0.75) return 4;
  if (r > 0.5) return 3;
  if (r > 0.25) return 2;
  return 1;
}

function renderHeatmap(series) {
  // 补齐最近 182 天
  const map = {};
  (series || []).forEach(d => { map[d.date] = d.pv || 0; });
  const today = new Date();
  const cells = [];
  for (let i = 181; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    cells.push({ date: key, n: map[key] || 0 });
  }
  const max = cells.reduce((m, c) => Math.max(m, c.n), 0);
  const cols = [];
  for (let i = 0; i < cells.length; i += 7) cols.push(cells.slice(i, i + 7));
  return '<div class="heat-wrap"><div class="heat-grid">' +
    cols.map(col => '<div class="heat-col">' + col.map(c =>
      '<i class="heat-cell lv' + heatLevel(c.n, max) + '" title="' + c.date + '：' + c.n + ' 次访问"></i>'
    ).join('') + '</div>').join('') +
    '</div><div class="heat-legend">少 <i class="heat-cell lv0"></i><i class="heat-cell lv1"></i><i class="heat-cell lv2"></i><i class="heat-cell lv3"></i><i class="heat-cell lv4"></i> 多</div></div>';
}

function statsTable(title, rows, total) {
  if (!rows.length) return '<div class="stat-box"><h3>' + title + '</h3><p class="hint">还没有数据</p></div>';
  return '<div class="stat-box"><h3>' + title + '</h3><table class="stat-table"><tbody>' +
    rows.map(r => {
      const pct = total ? Math.round(r.n / total * 100) : 0;
      return '<tr><td class="st-name">' + escapeHtml(r.name) + '</td>' +
        '<td class="st-bar"><span style="width:' + Math.min(100, pct) + '%"></span></td>' +
        '<td class="st-num">' + r.n + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}

async function renderStats() {
  const box = document.getElementById('content');
  if (!box) return;
  if (!isAdmin()) {
    box.innerHTML = '<h1 class="page-title">数据统计</h1><div class="empty"><div class="empty-text">仅管理员可见，请先登录管理员账号。</div></div>';
    return;
  }

  const local = statsLocal();
  let remote = null;
  let remoteErr = '';
  const key = statsKey();
  if (key) {
    try {
      const resp = await fetch('/api/stats?key=' + encodeURIComponent(key) + '&days=182', { cache: 'no-store' });
      const j = await resp.json();
      if (j && j.ok) remote = j; else remoteErr = (j && j.error) || ('HTTP ' + resp.status);
    } catch (e) { remoteErr = e.message || '请求失败'; }
  }

  // 合并数据源：有线上就用线上，没有就用本机
  let series = [], totals = { pv: 0, clk: 0, page: {}, items: {} };
  if (remote) {
    series = remote.series || [];
    totals = remote.totals || totals;
  } else {
    Object.keys(local.days || {}).forEach(d => series.push({ date: d, pv: local.days[d].pv || 0, clk: local.days[d].clk || 0 }));
    series.sort((a, b) => a.date < b.date ? -1 : 1);
    let pv = 0, clk = 0;
    Object.keys(local.days || {}).forEach(d => { pv += local.days[d].pv || 0; clk += local.days[d].clk || 0; });
    totals = { pv: pv, clk: clk, page: local.page || {}, items: local.items || {} };
  }

  const todayStr = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
  const todayRow = series.filter(s => s.date === todayStr)[0] || { pv: 0, clk: 0 };

  // 分类汇总
  const byCat = {};
  Object.keys(totals.items || {}).forEach(k => {
    const i = k.indexOf(':');
    const cat = i > 0 ? k.slice(0, i) : 'other';
    const id = i > 0 ? k.slice(i + 1) : k;
    (byCat[cat] = byCat[cat] || []).push({ id: id, n: totals.items[k] });
  });
  Object.keys(byCat).forEach(c => byCat[c].sort((a, b) => b.n - a.n));
  const sum = arr => (arr || []).reduce((s, x) => s + x.n, 0);
  const top = (cat, n) => (byCat[cat] || []).slice(0, n).map(x => ({ name: statsName(cat, x.id), n: x.n }));

  const pageRows = Object.keys(totals.page || {}).map(k => ({ name: statsName('page', k), n: totals.page[k] })).sort((a, b) => b.n - a.n);

  box.innerHTML = [
    '<h1 class="page-title">数据统计</h1>',
    '<p class="stats-sub">数据源：' + (remote ? '线上 KV' : '本机记录（未连接线上统计）') +
      (remoteErr ? ' · 线上取数失败：' + escapeHtml(remoteErr) : '') + '</p>',
    '<div class="stats-cards">',
    '<div class="stat-card"><span>今日访问</span><b>' + todayRow.pv + '</b></div>',
    '<div class="stat-card"><span>今日点击</span><b>' + todayRow.clk + '</b></div>',
    '<div class="stat-card"><span>累计访问</span><b>' + totals.pv + '</b></div>',
    '<div class="stat-card"><span>累计点击</span><b>' + totals.clk + '</b></div>',
    '</div>',
    '<div class="stat-box"><h3>最近 26 周访问热力图</h3>' + renderHeatmap(series) + '</div>',
    '<div class="stats-cols">',
    statsTable('页面访问', pageRows, totals.pv),
    statsTable('板块点击', top('section', 12).concat(top('nav', 12)).slice(0, 12), sum(top('section', 99)) + sum(top('nav', 99))),
    statsTable('旅人点击 Top 20', top('character', 20), sum(top('character', 999))),
    statsTable('秘纹点击 Top 20', top('pattern', 20), sum(top('pattern', 999))),
    statsTable('配队点击 Top 20', top('team', 20), sum(top('team', 999))),
    '</div>',
    '<div class="stat-box"><h3>查看线上数据</h3>',
    '<p class="hint">填入 Pages 项目里设置的 STATS_KEY 才能读取线上汇总（只存在本机浏览器）</p>',
    '<div class="stats-key-row"><input class="admin-input" id="statsKey" placeholder="STATS_KEY" value="' + escapeHtml(key) + '">',
    '<button type="button" class="btn" id="statsKeySave">保存并刷新</button></div></div>'
  ].join('');

  const saveBtn = document.getElementById('statsKeySave');
  if (saveBtn) saveBtn.addEventListener('click', () => {
    const v = (document.getElementById('statsKey').value || '').trim();
    try { localStorage.setItem(STATS_KEY_LS, v); } catch (e) {}
    renderStats();
  });
}
