/**
 * stats.js —— 后台统计页（仅管理员可见）
 *
 *  数据源：1) 线上 /api/stats?key=STATS_KEY   2) 本机 localStorage 镜像
 *  功能：指标卡 / 热力图（可切 4 周 - 52 周）/ 点击排行（可点进详情）/ 导出 CSV
 */
const STATS_KEY_LS = 'ss_stats_key';
const STATS_LOCAL = 'ss_stats_local';
const STATS_RANGE_LS = 'ss_stats_range';

// 热力图可选范围（周）
const HEAT_RANGES = [
  { key: 'w4', label: '近 4 周', weeks: 4 },
  { key: 'w13', label: '近 3 月', weeks: 13 },
  { key: 'w26', label: '近半年', weeks: 26 },
  { key: 'w52', label: '近一年', weeks: 52 }
];

// 页面内状态（切换范围时不重新请求接口）
let STATS_STATE = { data: null, range: 'w26' };

function statsKey() { try { return localStorage.getItem(STATS_KEY_LS) || ''; } catch (e) { return ''; } }
function statsRange() {
  try { const v = localStorage.getItem(STATS_RANGE_LS); return HEAT_RANGES.some(r => r.key === v) ? v : 'w26'; }
  catch (e) { return 'w26'; }
}
function statsLocal() {
  try {
    const raw = localStorage.getItem(STATS_LOCAL);
    const s = raw ? JSON.parse(raw) : null;
    return s || { days: {}, items: {}, page: {} };
  } catch (e) { return { days: {}, items: {}, page: {} }; }
}

const STATS_PAGE_NAMES = {
  home: '首页', characters: '旅人图鉴', patterns: '秘纹图鉴', teams: '配队方案',
  updates: '更新日志', stats: '数据统计', character: '旅人详情', pattern: '秘纹详情', team: '配队详情'
};
const STATS_CAT_NAMES = { character: '旅人', pattern: '秘纹', team: '配队', section: '板块', nav: '导航', page: '页面' };

function statsName(cat, id) {
  try {
    if (cat === 'character') { const c = (DATA.characters || []).find(x => String(x.id) === String(id)); return c ? c.name : id; }
    if (cat === 'pattern') { const p = (DATA.patterns || []).find(x => String(x.id) === String(id)); return p ? p.name : id; }
    if (cat === 'team') { const t = (DATA.presetTeams || []).find(x => String(x.id) === String(id)); return t ? t.name : id; }
  } catch (e) {}
  return STATS_PAGE_NAMES[id] || id;
}

// 排行榜条目点进去的地址
function statsHref(cat, id) {
  if (cat === 'character') return 'character.html?id=' + encodeURIComponent(id);
  if (cat === 'pattern') return 'pattern.html?id=' + encodeURIComponent(id);
  if (cat === 'team') return 'team.html?id=' + encodeURIComponent(id);
  if (cat === 'page' || cat === 'nav') {
    const map = { home: 'index.html', characters: 'characters.html', patterns: 'patterns.html', teams: 'teams.html', updates: 'updates.html', stats: 'stats.html' };
    return map[id] || '';
  }
  return '';
}

function heatLevel(n, max) {
  if (!n) return 0;
  const r = n / Math.max(max, 1);
  if (r > 0.75) return 4;
  if (r > 0.5) return 3;
  if (r > 0.25) return 2;
  return 1;
}

function renderHeatmap(series, weeks) {
  const days = Math.max(7, (weeks || 26) * 7);
  const map = {};
  (series || []).forEach(d => { map[d.date] = d.pv || 0; });
  const today = new Date();
  const cells = [];
  for (let i = days - 1; i >= 0; i--) {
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
    '</div><div class="heat-legend">少 <i class="heat-cell lv0"></i><i class="heat-cell lv1"></i><i class="heat-cell lv2"></i><i class="heat-cell lv3"></i><i class="heat-cell lv4"></i> 多（最高 ' + max + ' 次/天）</div></div>';
}

// 排行榜：条目可点进详情
function statsTable(title, cat, rows, total) {
  if (!rows.length) return '<div class="stat-box"><h3>' + title + '</h3><p class="hint">还没有数据</p></div>';
  return '<div class="stat-box"><h3>' + title + '</h3><table class="stat-table"><tbody>' +
    rows.map(r => {
      const pct = total ? Math.round(r.n / total * 100) : 0;
      const href = statsHref(cat, r.id);
      const label = escapeHtml(r.name);
      const cell = href
        ? '<a class="st-link" href="' + href + '" title="打开详情">' + label + '<i class="st-go">›</i></a>'
        : '<span>' + label + '</span>';
      return '<tr><td class="st-name">' + cell + '</td>' +
        '<td class="st-bar"><span style="width:' + Math.min(100, pct) + '%"></span></td>' +
        '<td class="st-num">' + r.n + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}

// ===== CSV 导出 =====
function statsCsv(totals, series) {
  const lines = [['类别', 'ID', '名称', '次数']];
  Object.keys(totals.page || {}).forEach(k => lines.push(['页面访问', k, statsName('page', k), totals.page[k]]));
  Object.keys(totals.items || {}).forEach(k => {
    const i = k.indexOf(':');
    const cat = i > 0 ? k.slice(0, i) : 'other';
    const id = i > 0 ? k.slice(i + 1) : k;
    lines.push([STATS_CAT_NAMES[cat] || cat, id, statsName(cat, id), totals.items[k]]);
  });
  lines.push([]);
  lines.push(['日期', '访问', '点击']);
  (series || []).forEach(s => lines.push([s.date, s.pv, s.clk]));
  return lines.map(r => r.map(v => {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');
}

// 把旧格式数据（day:* / e:*）搬进新的 tot，不清空任何已有数据
async function statsMigrate() {
  const key = statsKey();
  if (!key) { showToast('先填入 STATS_KEY 才能导入线上历史数据', 'err'); return; }
  const btn = document.getElementById('statsMigrate');
  const state = STATS_STATE.data && STATS_STATE.data.pending;
  const startPending = state ? state.pending : 0;
  if (startPending === 0) { showToast('没有需要导入的旧数据', 'ok'); return; }
  if (btn) { btn.disabled = true; btn.textContent = '导入中…'; }
  let rounds = 0, total = 0, last = null;
  const setStatus = (txt) => { const el = document.getElementById('statsStatus'); if (el) el.innerHTML = txt; };
  try {
    while (rounds < 60) {
      rounds++;
      setStatus('正在导入旧数据… 第 ' + rounds + ' 批 · 已处理 ' + total + ' 条 · 剩余 ' + Math.max(0, startPending - total) + ' 条');
      const resp = await fetch('/api/migrate?key=' + encodeURIComponent(key) + '&batch=6', { method: 'POST' });
      let j = null;
      try { j = await resp.json(); } catch (e) { j = null; }
      if (!j) {
        setStatus('<b class="stats-pending">导入中断：接口返回了非 JSON（可能是 KV 每日额度用完了，明天 8 点后重试）</b>');
        showToast('导入中断：可能是 KV 额度已用完', 'err');
        if (btn) { btn.disabled = false; btn.textContent = '导入历史数据'; }
        return;
      }
      if (!j.ok) { setStatus('<b class="stats-pending">导入失败：' + escapeHtml(j.error || '未知错误') + '</b>'); showToast('导入失败：' + (j.error || '未知错误'), 'err'); if (btn) { btn.disabled = false; btn.textContent = '导入历史数据'; } return; }
      total += j.processed || 0;
      last = j;
      if (j.done) break;
    }
    setStatus('导入完成：共处理 ' + total + ' 条旧记录，正在刷新…');
    showToast('导入完成：共处理 ' + total + ' 条旧记录', 'ok');
    await statsLoad();
    statsPaint();
    const p2 = STATS_STATE.data && STATS_STATE.data.pending;
    const left = p2 ? p2.pending : 0;
    if (left > 0) showToast('还有 ' + left + ' 条没导完，再点一次继续', 'err');
  } catch (e) {
    setStatus('<b class="stats-pending">导入出错：' + escapeHtml(e.message || '请求失败') + '</b>');
    showToast('导入失败：' + (e.message || '请求失败'), 'err');
    if (btn) { btn.disabled = false; btn.textContent = '导入历史数据'; }
  }
}

// 清空线上统计（连带清掉本机镜像）
async function statsReset() {
  const key = statsKey();
  if (!key) { showToast('先填入 STATS_KEY 才能重置线上数据', 'err'); return; }
  if (!confirm('确定清空所有统计数据？\n\n清空后从 0 开始重新累计，且无法恢复。\n（导入历史数据请用左边的按钮）')) return;
  const btn = document.getElementById('statsReset');
  if (btn) { btn.disabled = true; btn.textContent = '重置中…'; }
  const setStatus = (txt) => { const el = document.getElementById('statsStatus'); if (el) el.innerHTML = txt; };
  setStatus('正在清空统计数据…');
  try {
    const resp = await fetch('/api/reset?key=' + encodeURIComponent(key), { method: 'POST' });
    let j = null;
    try { j = await resp.json(); } catch (e) { j = null; }
    if (!j) { setStatus('<b class="stats-pending">重置中断：接口返回非 JSON（可能额度用完了）</b>'); showToast('重置中断：可能是 KV 额度用完', 'err'); if (btn) { btn.disabled = false; btn.textContent = '重置数据'; } return; }
    if (!j.ok) { showToast('重置失败：' + (j.error || '未知错误'), 'err'); if (btn) { btn.disabled = false; btn.textContent = '重置数据'; } return; }
    try { localStorage.removeItem(STATS_LOCAL); } catch (e) {}
    showToast('已清空 ' + (j.deleted || 0) + ' 条记录，重新开始统计', 'ok');
    await statsLoad();
    statsPaint();
  } catch (e) {
    showToast('重置失败：' + (e.message || '请求失败'), 'err');
  }
}

function statsDownload() {
  const st = STATS_STATE.data;
  if (!st) { showToast('还没有数据可以导出', 'err'); return; }
  const csv = '\ufeff' + statsCsv(st.totals, st.series);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  a.href = url;
  a.download = '星塔旅人统计_' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  showToast('已导出 CSV', 'ok');
}

async function renderStats() {
  const box = document.getElementById('content');
  if (!box) return;
  if (!isAdmin()) {
    box.innerHTML = '<h1 class="page-title">数据统计</h1><div class="empty"><div class="empty-text">仅管理员可见，请先登录管理员账号。</div></div>';
    return;
  }
  STATS_STATE.range = statsRange();
  await statsLoad();
  statsPaint();
}

async function statsLoad() {
  const local = statsLocal();
  let remote = null;
  let remoteErr = '';
  const key = statsKey();
  if (key) {
    try {
      const resp = await fetch('/api/stats?key=' + encodeURIComponent(key) + '&days=400', { cache: 'no-store' });
      const j = await resp.json();
      if (j && j.ok) remote = j; else remoteErr = (j && j.error) || ('HTTP ' + resp.status);
    } catch (e) { remoteErr = e.message || '请求失败'; }
  }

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

  // 查一下还有多少旧数据没导入（只读，不修改）
  let pending = null;
  if (key) {
    try {
      const pr = await fetch('/api/migrate?dry=1&key=' + encodeURIComponent(key), { method: 'POST' });
      const pj = await pr.json();
      if (pj && pj.ok) pending = pj;
    } catch (e) {}
  }

  const todayStr = (remote && remote.today) ? remote.today : (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
  STATS_STATE.data = { remote: remote, remoteErr: remoteErr, series: series, totals: totals, todayStr: todayStr, pending: pending };
}

function statsPaint() {
  const box = document.getElementById('content');
  const st = STATS_STATE.data;
  if (!st) return;
  const { remote, remoteErr, series, totals, todayStr, pending } = st;
  const todayRow = series.filter(s => s.date === todayStr)[0] || { pv: 0, clk: 0 };

  const byCat = {};
  Object.keys(totals.items || {}).forEach(k => {
    const i = k.indexOf(':');
    const cat = i > 0 ? k.slice(0, i) : 'other';
    const id = i > 0 ? k.slice(i + 1) : k;
    (byCat[cat] = byCat[cat] || []).push({ id: id, name: statsName(cat, id), n: totals.items[k] });
  });
  Object.keys(byCat).forEach(c => byCat[c].sort((a, b) => b.n - a.n));
  const sum = arr => (arr || []).reduce((s, x) => s + x.n, 0);
  const top = (cat, n) => (byCat[cat] || []).slice(0, n);
  const pageRows = Object.keys(totals.page || {}).map(k => ({ id: k, name: statsName('page', k), n: totals.page[k] })).sort((a, b) => b.n - a.n);

  const rangeDef = HEAT_RANGES.filter(r => r.key === STATS_STATE.range)[0] || HEAT_RANGES[2];
  const rangeBtns = HEAT_RANGES.map(r =>
    '<button type="button" class="range-btn' + (r.key === STATS_STATE.range ? ' on' : '') + '" data-range="' + r.key + '">' + r.label + '</button>'
  ).join('');

  box.innerHTML = [
    '<div class="stats-head">',
    '<h1 class="page-title">数据统计</h1>',
    '<button type="button" class="btn-secondary stats-export" id="statsMigrate" title="把旧格式的统计数据合并进新格式，不删除任何数据">导入历史数据</button>',
    '<button type="button" class="btn-secondary stats-export" id="statsReset" title="清空全部统计数据，从 0 重新开始（不可恢复）">重置数据</button>',
    '<button type="button" class="btn-secondary stats-export" id="statsExport">导出 CSV</button>',
    '</div>',
    '<p class="stats-sub" id="statsStatus">数据源：' + (remote ? '线上 KV' : '本机记录（未连接线上统计）') +
      (remoteErr ? ' · 线上取数失败：' + escapeHtml(remoteErr) : '') +
      (function () {
        const p = st.pending;
        if (!p || (p.eventKeys === 0 && p.dayKeys === 0)) return '';
        return ' · <b class="stats-pending">还有 ' + p.pending + ' 条旧记录待导入，点「导入历史数据」（不会删除数据）</b>';
      })() + '</p>',
    '<div class="stats-cards">',
    '<div class="stat-card"><span>今日访问</span><b>' + todayRow.pv + '</b></div>',
    '<div class="stat-card"><span>今日点击</span><b>' + todayRow.clk + '</b></div>',
    '<div class="stat-card"><span>累计访问</span><b>' + totals.pv + '</b></div>',
    '<div class="stat-card"><span>累计点击</span><b>' + totals.clk + '</b></div>',
    '</div>',
    '<div class="stat-box"><div class="stat-box-head"><h3>访问热力图</h3><div class="range-switch">' + rangeBtns + '</div></div>',
    renderHeatmap(series, rangeDef.weeks), '</div>',
    '<div class="stats-cols">',
    statsTable('页面访问', 'page', pageRows, totals.pv),
    statsTable('板块点击', 'section', top('section', 12).concat(top('nav', 12)).slice(0, 12), sum(byCat['section']) + sum(byCat['nav'])),
    statsTable('旅人点击 Top 20', 'character', top('character', 20), sum(byCat['character'])),
    statsTable('秘纹点击 Top 20', 'pattern', top('pattern', 20), sum(byCat['pattern'])),
    statsTable('配队点击 Top 20', 'team', top('team', 20), sum(byCat['team'])),
    '</div>',
    '<div class="stat-box"><h3>查看线上数据</h3>',
    '<p class="hint">填入 Pages 项目里设置的 STATS_KEY 才能读取线上汇总（只存在本机浏览器）</p>',
    '<div class="stats-key-row"><input class="admin-input" id="statsKey" placeholder="STATS_KEY" value="' + escapeHtml(statsKey()) + '">',
    '<button type="button" class="btn" id="statsKeySave">保存并刷新</button></div></div>'
  ].join('');

  const saveBtn = document.getElementById('statsKeySave');
  if (saveBtn) saveBtn.addEventListener('click', async () => {
    const v = (document.getElementById('statsKey').value || '').trim();
    try { localStorage.setItem(STATS_KEY_LS, v); } catch (e) {}
    await statsLoad();
    statsPaint();
  });
  const expBtn = document.getElementById('statsExport');
  if (expBtn) expBtn.addEventListener('click', statsDownload);
  const resetBtn = document.getElementById('statsReset');
  if (resetBtn) resetBtn.addEventListener('click', statsReset);
  const migBtn = document.getElementById('statsMigrate');
  if (migBtn) migBtn.addEventListener('click', statsMigrate);
  box.querySelectorAll('.range-btn').forEach(btn => btn.addEventListener('click', () => {
    STATS_STATE.range = btn.dataset.range;
    try { localStorage.setItem(STATS_RANGE_LS, STATS_STATE.range); } catch (e) {}
    statsPaint();
  }));
}
