/**
 * main.js —— 页面路由与各页渲染逻辑
 * 每个 HTML 只声明 <body data-page="xxx">，逻辑集中在此。
 */

const routes = {
  home: renderHome,
  characters: renderCharacters,
  character: renderCharacter,
  teams: renderTeams,
  team: renderTeam,
  patterns: renderPatterns,
  pattern: renderPattern,
  updates: renderUpdates,
  stats: () => { if (typeof renderStats === 'function') renderStats(); }
};

async function init() {
  try {
    await loadData();
    await loadAuth();
  } catch (err) {
    showLoadError(err);
    return;
  }
  const page = document.body.dataset.page;
  initNavbar(page);
  initTheme();
  initFooter();
    initAdminButton();
  // 接数据源：本机文件 / 线上仓库 / 本地暂存
  // （加 typeof 防御：万一某个页面漏引 teams-store.js，也不至于整页渲染不出来）
  if (typeof initTeamStore === 'function') await initTeamStore();
  // 预渲染内容：JS 已渲染出真实内容，把静态副本移除（爬虫看到的就是这些内容）
  var pre = document.getElementById('prerender');
  if (pre && pre.parentNode) pre.parentNode.removeChild(pre);

  if (routes[page]) routes[page]();
  // 卡片 → 详情页 的图片飞行 + 文字淡出/淡入 转场
  try { vtEnter(page); } catch (e) {}
  // 模块切换：新页面上滑淡入（配合离开时的向下淡出）
  try { vtModuleEnter(); } catch (e) {}
}

// ===== 页面切换动效：列表卡片 ⇄ 详情页（图片飞行、文字淡出再淡入）=====
const VT_KEY = 'ss_vt_pending';
const VT_BACK_KEY = 'ss_vt_back';
const VT_MODULE_KEY = 'ss_vt_module';
function vtStore(key, payload) { try { sessionStorage.setItem(key, JSON.stringify(payload)); } catch (e) {} }
function vtTake(key) { try { const s = sessionStorage.getItem(key); sessionStorage.removeItem(key); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
function vtCardImage(card) {
  if (!card) return null;
  if (card.classList.contains('char-card')) return card.querySelector('.char-card-media img');
  if (card.classList.contains('pattern-card')) return card.querySelector('.pattern-card-media img');
  if (card.classList.contains('team-card')) return card.querySelector('.ut-char img') || card.querySelector('img');
  return card.querySelector('img');
}
function vtDetailTarget(page) {
  const sel = page === 'character' ? '.detail-portrait' : page === 'pattern' ? '.pattern-big' : page === 'team' ? '.bc-avatar' : '';
  return sel ? document.querySelector(sel) : null;
}
function vtDetailInfo(page) {
  if (page === 'team') return document.querySelector('.team-edit-head') || document.querySelector('.team-title');
  return document.querySelector('.detail-info');
}
function vtFindCard(kind, id) {
  const links = document.querySelectorAll('a[href]');
  const prefix = kind + '.html?id=' + id;
  for (let i = 0; i < links.length; i++) {
    const href = links[i].getAttribute('href') || '';
    if (href.indexOf(prefix) === 0) {
      const card = links[i].closest ? links[i].closest('.char-card, .pattern-card, .team-card') : null;
      if (card) return card;
    }
  }
  return null;
}
function vtFly(img, from, dur) {
  const to = img.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const dx = from.x - to.left, dy = from.y - to.top;
  const sx = from.w / to.width, sy = from.h / to.height;
  try {
    const anim = img.animate([
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ',' + sy + ')', opacity: 0.86, transformOrigin: '0 0' },
      { transform: 'translate(0,0) scale(1,1)', opacity: 1, transformOrigin: '0 0' }
    ], { duration: dur || 430, easing: 'cubic-bezier(.2,.8,.2,1)' });
    if (anim && anim.finished && anim.finished.catch) anim.finished.catch(function () {});
  } catch (e) {}
}
function vtFadeInParts(card) {
  if (!card) return;
  const parts = card.querySelectorAll('.char-card-body, .pattern-card-body');
  for (let i = 0; i < parts.length; i++) {
    try {
      parts[i].animate([
        { opacity: 0, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ], { duration: 280, delay: 120, easing: 'ease-out', fill: 'backwards' });
    } catch (e) {}
  }
}
// 清掉离开动画留下的类：点击卡片时加的 .vt-leave 等会隐藏文字，浏览器后退用 bfcache 恢复旧 DOM 时这些类还在，
// 不清掉就会出现「跳转回来字消失了」
function vtClearLeaveState() {
  try {
    document.querySelectorAll('.vt-leave').forEach(function (el) { el.classList.remove('vt-leave'); });
    document.querySelectorAll('.vt-leave-text').forEach(function (el) { el.classList.remove('vt-leave-text'); });
    document.querySelectorAll('.vt-leave-img').forEach(function (el) { el.classList.remove('vt-leave-img'); });
    document.documentElement.classList.remove('vt-going-back');
  } catch (e) {}
}
// 详情页 → 列表页：配队卡片直接显示，其它卡片从详情图片的位置飞回
function vtEnterList(pending) {
  vtClearLeaveState();
  const kind = pending.kind;
  if (kind !== 'team') {
    const card = vtFindCard(kind, pending.id);
    const img = card ? vtCardImage(card) : null;
    if (img) {
      vtFly(img, pending, 430);
      vtFadeInParts(card);
    }
  }
  vtRestoreScroll();
}
// ===== 返回列表时保持原来的状态（筛选 / 搜索 / 滚动位置）=====
const VT_LIST_KEY = 'ss_vt_list_state';
function vtListKind(page) { return page === 'characters' ? 'character' : page === 'patterns' ? 'pattern' : page === 'teams' ? 'team' : ''; }
function vtBackPendingFor(page) {
  const kind = vtListKind(page);
  if (!kind) return false;
  try {
    const a = sessionStorage.getItem(VT_KEY);
    if (a) { const p = JSON.parse(a); if (p && p.dir === 'back' && p.kind === kind && Date.now() - p.t <= 8000) return true; }
    const b = sessionStorage.getItem(VT_BACK_KEY);
    if (b) { const p = JSON.parse(b); if (p && p.kind === kind && Date.now() - p.t <= 8000) return true; }
  } catch (e) {}
  return false;
}
function vtRawListState(page) {
  try {
    const s = sessionStorage.getItem(VT_LIST_KEY);
    if (!s) return null;
    const st = JSON.parse(s);
    if (!st || st.page !== page) return null;
    if (Date.now() - (st.t || 0) > 120000) return null;
    return st;
  } catch (e) { return null; }
}
function vtReadListState(page) {
  const st = vtRawListState(page);
  if (!st) return null;
  if (page !== 'home' && !vtBackPendingFor(page)) return null;
  return st;
}
function vtClearListState() { try { sessionStorage.removeItem(VT_LIST_KEY); } catch (e) {} }
function vtRestoreScroll() {
  const page = document.body.dataset.page || '';
  const st = vtRawListState(page);
  if (!st) return;
  const y = st.y || 0;
  try { window.scrollTo(0, y); } catch (e) {}
  try {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { try { window.scrollTo(0, y); } catch (e) {} });
  } catch (e) {}
  vtClearListState();
}
function vtSaveListState() {
  const page = document.body.dataset.page || '';
  const st = { page: page, y: (window.pageYOffset || window.scrollY || 0), t: Date.now() };
  try {
    if (page === 'teams' && window.__teamListState) {
      st.filters = Object.assign({}, window.__teamListState.filterState);
      st.q = window.__teamListState.searchQuery || '';
    } else if (window.__listPageState) {
      st.filters = Object.assign({}, window.__listPageState);
    } else if (page === 'home' && window.__homeState) {
      st.homeEl = window.__homeState.el || '';
    }
  } catch (e) {}
  try { sessionStorage.setItem(VT_LIST_KEY, JSON.stringify(st)); } catch (e) {}
}
// 模块切换到达：给主容器加上滑淡入的类
function vtModuleEnter() {
  let raw = null;
  try { raw = sessionStorage.getItem(VT_MODULE_KEY); } catch (e) {}
  try { document.documentElement.classList.remove('vt-arriving'); } catch (e) {}
  if (!raw) return;
  try { sessionStorage.removeItem(VT_MODULE_KEY); } catch (e) {}
  let rec = null;
  try { rec = JSON.parse(raw); } catch (e) {}
  if (!rec || !rec.t || Date.now() - rec.t > 5000) return;
  const main = document.querySelector('main.container');
  if (!main) return;
  main.classList.remove('vt-module-enter');
  void main.offsetWidth;   // 强制回流，让动画从头播放
  main.classList.add('vt-module-enter');
}
function initVtLeave() {
  if (window.__vtLeaveBound) return;
  window.__vtLeaveBound = true;
  document.addEventListener('click', function (ev) {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const a = ev.target && ev.target.closest ? ev.target.closest('a') : null;
    if (!a) return;
    const href = a.getAttribute('href') || '';
    const page = document.body.dataset.page || '';
    // ---- 详情页的点「← 返回…」：反向飞回 ----
    if (a.classList.contains('back-link') && (page === 'character' || page === 'pattern' || page === 'team')) {
      const id = (typeof getUrlParam === 'function' ? getUrlParam('id') : '') || '';
      const img = vtDetailTarget(page);
      if (!img || !id) return;
      const r = img.getBoundingClientRect();
      if (!r.width || !r.height) return;
      vtStore(VT_KEY, { dir: 'back', kind: page, id: id, x: r.left, y: r.top, w: r.width, h: r.height, href: href, t: Date.now() });
      document.documentElement.classList.add('vt-going-back');
      if (page === 'team') return;
      ev.preventDefault();
      const info = vtDetailInfo(page);
      if (info) info.classList.add('vt-leave-text');
      img.classList.add('vt-leave-img');
      setTimeout(function () { window.location.href = href; }, 160);
      return;
    }
    // ---- 列表卡片 → 详情页 ----
    const m = href.match(/^(character|pattern|team)\.html\?id=([^&#]+)/);
    if (m) {
      const card = a.closest('.char-card, .pattern-card, .team-card');
      if (!card) return;
      vtSaveListState();
      const img = vtCardImage(card);
      if (!img) return;
      const r = img.getBoundingClientRect();
      if (!r.width || !r.height) return;
      vtStore(VT_KEY, { dir: 'forward', kind: m[1], id: decodeURIComponent(m[2]), x: r.left, y: r.top, w: r.width, h: r.height, href: href, t: Date.now() });
      // 配队卡片保持完整，直接走链接导航；详情页仍可用记录的位置播放头像过渡。
      if (m[1] === 'team') return;
      ev.preventDefault();
      card.classList.add('vt-leave');
      setTimeout(function () { window.location.href = href; }, 170);
      return;
    }
    // ---- 模块切换（首页 / 旅人 / 秘纹 / 配队 / 更新 / 统计）：旧页面向下淡出，新页面上滑淡入 ----
    if (!(a.closest && a.closest('.char-card, .pattern-card, .team-card'))) {
      const clean = href.split('#')[0].split('?')[0].replace(/^\.\//, '').replace(/^\//, '');
      const MODULES = ['index.html', 'characters.html', 'patterns.html', 'teams.html', 'updates.html', 'stats.html', ''];
      if (MODULES.indexOf(clean) >= 0) {
        const targetName = clean === '' ? 'index.html' : clean;
        const curName = (location.pathname.split('/').pop() || 'index.html');
        if (targetName === curName) return;   // 点的就是当前页，不处理
        const main = document.querySelector('main.container');
        if (!main) return;
        ev.preventDefault();
        try { sessionStorage.setItem(VT_MODULE_KEY, JSON.stringify({ href: href, t: Date.now() })); } catch (e) {}
        main.classList.add('vt-module-leave');
        setTimeout(function () { window.location.href = href; }, 460);
      }
    }
  }, true);

  // 浏览器后退 / 系统返回手势：详情页离开时记下图片当前位置
  if (window && typeof window.addEventListener === 'function') window.addEventListener('pagehide', function () {
    const page = document.body.dataset.page || '';
    if (page !== 'character' && page !== 'pattern' && page !== 'team') return;
    if (document.documentElement.classList.contains('vt-going-back')) return;
    const id = (typeof getUrlParam === 'function' ? getUrlParam('id') : '') || '';
    const img = vtDetailTarget(page);
    if (!img || !id) return;
    const r = img.getBoundingClientRect();
    if (!r.width || !r.height) return;
    vtStore(VT_BACK_KEY, { kind: page, id: id, x: r.left, y: r.top, w: r.width, h: r.height, t: Date.now() });
  });
}
function vtEnter(page) {
  const pending = vtTake(VT_KEY);
  if (pending && pending.t && Date.now() - pending.t <= 8000) {
    if (pending.dir === 'back') {
      const listPage = pending.kind === 'character' ? 'characters' : pending.kind === 'pattern' ? 'patterns' : 'teams';
      if (page === listPage) { vtEnterList(pending); return; }
      return;
    }
    if (pending.kind === page && pending.id === getUrlParam('id')) {
      const target = vtDetailTarget(page);
      if (!target) return;
      const to = target.getBoundingClientRect();
      if (!to.width || !to.height) return;
      vtFly(target, pending, 430);
      const info = vtDetailInfo(page);
      if (info) {
        try {
          info.animate([
            { opacity: 0, transform: 'translateY(10px)' },
            { opacity: 1, transform: 'translateY(0)' }
          ], { duration: 300, delay: 150, easing: 'ease-out', fill: 'backwards' });
        } catch (e) {}
      }
      const content = document.getElementById('content');
      if (content) { try { content.animate([{ opacity: 0.82 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' }); } catch (e) {} }
    }
    return;
  }
  vtBackEnter();
}
// 浏览器后退回来（含 bfcache 恢复）：把卡片图片从详情页的位置飞回来
function vtBackEnter() {
  vtClearLeaveState();
  const page = document.body.dataset.page || '';
  const kind = vtListKind(page);
  if (!kind) {
    if (page === 'home') vtRestoreScroll();
    return;
  }
  const pending = vtTake(VT_BACK_KEY);
  if (!pending || pending.kind !== kind) return;
  if (Date.now() - pending.t > 8000) return;
  vtEnterList(pending);
}
if (window && typeof window.addEventListener === 'function') window.addEventListener('pageshow', function (ev) {
  vtClearLeaveState();   // bfcache 恢复时先恢复文字显示（含前进/后退两种情况）
  try { if (ev && ev.persisted) vtBackEnter(); } catch (e) {}
});
// 绑定（脚本在 body 末尾，DOM 已就绪）
initVtLeave();

// ===== 深色模式 =====
// 首屏闪白靠每个 HTML <head> 里的一小段内联脚本避免，这里只负责切换与图标同步
function initTheme() {
  const root = document.documentElement;
  const btn = document.getElementById('themeToggle');
  const isDark = () => root.getAttribute('data-theme') === 'dark';
  const sync = () => {
    if (!btn) return;
    btn.classList.toggle('is-dark', isDark());   // 深色=月亮，浅色=太阳（纯 CSS 画）
    const label = isDark() ? '切换到浅色模式' : '切换到深色模式';
    btn.title = label;
    btn.setAttribute('aria-label', label);
  };
  if (btn) btn.addEventListener('click', () => {
    if (isDark()) root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', 'dark');
    try { localStorage.setItem('ss_theme', isDark() ? 'dark' : 'light'); } catch (e) {}
    sync();
  });
  sync();
}

// 全站页脚（字体标注）
function initFooter() {
  if (document.querySelector('.site-footer')) return;
  const f = document.createElement('footer');
  f.className = 'site-footer';
  const d = document.createElement('p');
  d.className = 'site-disclaimer';
  d.textContent = '本站为玩家自制的非官方资料整理工具，与游戏官方无任何关联。站内游戏素材（立绘、头像、图标等）版权归原发行商所有，仅用于资料展示，本站不以任何形式盈利，不提供素材下载。如有侵权或不当之处，请联系 3910443008@qq.com，我会立即删除或调整。';
  const n = document.createElement('p');
  n.className = 'site-note';
  n.textContent = '使用字体：MiSans，MiSansLatin';
  f.appendChild(d);
  f.appendChild(n);
  document.body.appendChild(f);
}

document.addEventListener('DOMContentLoaded', init);

// ============ 通用：列表页（筛选 + 网格） ============
function setupListPage(defs, data, renderItem, gridId, countId, emptyId) {
  const state = {};
  defs.forEach(d => state[d.key] = 'all');
  // 从详情页返回时恢复之前的筛选状态
  if (typeof vtReadListState === 'function') {
    const vtSaved = vtReadListState(document.body.dataset.page || '');
    if (vtSaved && vtSaved.filters) {
      defs.forEach(d => { const v = vtSaved.filters[d.key]; if (v !== undefined && v !== null) state[d.key] = v; });
    }
  }
  window.__listPageState = state;

  // 渲染筛选栏
  const bar = document.getElementById('filters');
  if (bar) {
    bar.innerHTML = defs.map(d => {
      const chips = d.options.map(o =>
        '<button type="button" class="chip' + (String(o.value) === String(state[d.key] === undefined ? 'all' : state[d.key]) ? ' active' : '') + (o.cls ? ' ' + o.cls : '') +
        '" data-key="' + d.key + '" data-value="' + o.value + '">' + (o.html || escapeHtml(o.label)) + '</button>'
      ).join('');
      return '<div class="filter-row"><span class="filter-label">' + d.label + '</span><div class="filter-chips">' + chips + '</div></div>';
    }).join('');

    bar.addEventListener('click', e => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      const key = btn.dataset.key, value = btn.dataset.value;
      bar.querySelectorAll('.chip[data-key="' + key + '"]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state[key] = value;
      render();
    });
  }

  const grid = document.getElementById(gridId);
  const empty = document.getElementById(emptyId);

  function render() {
    const list = data.filter(item => defs.every(d => {
      if (state[d.key] === 'all') return true;
      const v = d.get ? d.get(item) : item[d.key];
      if (d.kind === 'int') return v === parseInt(state[d.key], 10);
      if (d.kind === 'bool') return v === (state[d.key] === 'true');
      if (d.kind === 'array') return Array.isArray(v) && v.includes(state[d.key]);
      return v === state[d.key];
    }));
    const count = document.getElementById(countId);
    if (count) count.textContent = list.length;
    grid.innerHTML = list.map(renderItem).join('');
    grid.style.display = list.length ? '' : 'none';
    // 先显示缩略图，原图在后台懒加载完成后自动替换
    empty.hidden = list.length > 0;
  }
  render();
}

// ============ 通用：强度排序 ============
// 强度档位（由强到弱）：用描述性说法代替 T0/T1
const POWER_TIERS = [
  '力大砖飞，跨属执法',
  '环境优解，对策使用',
  '中规中矩，常规配队',
  '未来可期，静静等待',
  '数值过低，时代淘汰',
  '娱乐配队，仅供参考'
];
const POWER_ORDER = POWER_TIERS;

// 旧档位（T0/T1…）自动映射到新的五档，避免页面再显示 T0.5 这种字样
const LEGACY_POWER_MAP = {
  'T0': '力大砖飞，跨属执法', 'T0.5': '力大砖飞，跨属执法',
  'T1': '环境优解，对策使用', 'T1.5': '环境优解，对策使用',
  'T2': '中规中矩，常规配队', 'T2.5': '中规中矩，常规配队',
  'T3': '数值过低，时代淘汰'
};
function normPower(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (POWER_TIERS.indexOf(s) >= 0) return s;
  return LEGACY_POWER_MAP[s.toUpperCase()] || '';
}
function powerRank(power) {
  const i = POWER_TIERS.indexOf(normPower(power));
  return i < 0 ? POWER_TIERS.length : i;
}
// 按强度稳定排序（同档位保持原顺序）
function sortByPower(list) {
  return list.map((t, i) => ({ t: t, i: i }))
    .sort((a, b) => {
      const d = powerRank((a.t.tags || {}).power) - powerRank((b.t.tags || {}).power);
      return d !== 0 ? d : a.i - b.i;
    })
    .map(x => x.t);
}
// 取配队的元素 key
function teamElementKey(t) {
  const cn = ((t.tags || {}).element) || '';
  for (const k of Object.keys(ELEMENTS)) if (ELEMENTS[k].name === cn) return k;
  return 'none';
}
// 首页每个属性最多展示的配队数
const HOME_TEAMS_PER_ELEMENT = 6;

// ============ 通用：适用场合标签 ============
// 队伍标签的可选项（流派 / 强度 / 适用场合）
const STYLE_OPTIONS = ['普攻流', '技伤流', '绝招流', '印记流', '仆从流', '混伤流'];
// 强度可选项（与排序表共用同一份定义）
const POWER_OPTIONS = POWER_TIERS;
const SCENE_OPTIONS = ['单体环境', '群体环境', '新手向'];
function styleIcoCls(v) {
  return { '普攻流': 'style-normal', '技伤流': 'style-skill', '绝招流': 'style-ult', '印记流': 'style-mark', '仆从流': 'style-minion', '混伤流': 'style-mixed' }[v] || 'style-normal';
}
// 强度档位序号（0=最强），用于配色和排序
function powerTierOf(v) {
  return POWER_TIERS.indexOf(normPower(v));
}
function powerIcoCls(v) {
  const i = powerTierOf(v);
  return i < 0 ? 'power-none' : ('power-r' + (i + 1));
}
function styleIcon(v) { return '<i class="tag-ico style ' + styleIcoCls(v) + '"></i>'; }
function powerIcon(v) { return '<i class="tag-ico power ' + powerIcoCls(v) + '">' + escapeHtml(v) + '</i>'; }
const TEAM_SCENES = SCENE_OPTIONS;
// ===== 原攻略外链（sourceUrl，可选）=====
function normSourceUrl(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch (e) {}
  return null;
}
function sourceUrlOf(t) {
  const v = t && t.sourceUrl;
  if (!v) return '';
  if (!/^https?:\/\//i.test(String(v))) return '';
  return String(v);
}
function sourceBtnHtml(t, cls) {
  const url = sourceUrlOf(t);
  if (!url) return '';
  return '<a class="' + (cls || 'source-link-btn') + '" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer" title="前往原攻略（在新标签页打开）">' +
    '<span class="source-ico" aria-hidden="true"></span>前往原攻略<span class="source-arrow" aria-hidden="true">↗</span></a>';
}
// 简介里的网址自动变成可点击链接（其余照常转义）
function linkifyEscaped(text) {
  return escapeHtml(text).replace(/https?:\/\/[^\s<>"']+/g, function (m) {
    let url = m, trail = '';
    while (/[),.;!?，。；）】]$/.test(url)) { trail = url.slice(-1) + trail; url = url.slice(0, -1); }
    return '<a class="desc-link" href="' + url + '" target="_blank" rel="noopener noreferrer">' + url + '</a>' + trail;
  });
}
// 兼容旧数据：没有 scene 字段时按空数组处理
// ===== 配队更新日期（精确到日，默认 2026/09/20）=====
// 新建配队时由 blankTeam 写入「北京时间的今天」；
// 老配队没有日期字段时保持这个固定值，避免日期天天变。
const DEFAULT_TEAM_DATE = '2026/09/25';
function normTeamDate(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return DEFAULT_TEAM_DATE;
  const m = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/.exec(s);
  if (!m) return DEFAULT_TEAM_DATE;
  const pad = n => (String(n).length < 2 ? '0' + n : String(n));
  return m[1] + '/' + pad(m[2]) + '/' + pad(m[3]);
}

// ===== 旅人「加强」状态（云端共享，管理员可改）=====
function charMetaOf(id) {
  const m = (DATA.charMeta && DATA.charMeta.chars) || {};
  return m[id] || {};
}
function isCharStrengthened(id) { return !!charMetaOf(id).strengthened; }

// 把加强状态写回 assets/data/char-meta.json（管理员）
// ===== 本地服务器直写 =====
// tools/serve.js 在跑（localhost）时，管理员改的东西可以直接写进仓库文件，
// 这样「一键更新并发布.bat」就会把加强状态/更新日志一起提交上去。
function isLocalServer() {
  try {
    return /^https?:$/.test(location.protocol) &&
      /^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/.test(location.hostname);
  } catch (e) { return false; }
}

async function localApiPut(apiPath, payload) {
  if (!isLocalServer()) return null;
  try {
    const resp = await fetch(apiPath, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!resp.ok) return null;
    const j = await resp.json();
    return (j && j.ok) ? j : null;
  } catch (e) { return null; }
}

async function saveCharMeta(id, strengthened) {
  const chars = Object.assign({}, (DATA.charMeta && DATA.charMeta.chars) || {});
  chars[id] = Object.assign({}, chars[id] || {}, { strengthened: !!strengthened });
  const payload = { chars: chars, updatedAt: new Date().toISOString() };
  DATA.charMeta = payload;
  const json = JSON.stringify(payload, null, 2);
  try { localStorage.setItem('ss_char_meta', json); } catch (e) {}
  // 本地服务器在跑 → 直接写进 assets/data/char-meta.json（发布时会一起推上去）
  const local = await localApiPut('/api/char-meta', payload);
  if (local) { showToast('已写入本地文件（发布时会一起推上去）', 'ok'); return { ok: true, where: 'localFile' }; }
  if (typeof ghConfigured === 'function' && ghConfigured()) {
    // 先读云端再只改这一个角色，避免手里的旧数据把别人的标记覆盖掉
    const cfg = ghGetCfg();
    let remoteChars = null;
    try {
      const cur = await ghReadFile(cfg, 'assets/data/char-meta.json');
      if (cur && cur.content) {
        const remote = JSON.parse(b64ToUtf8(cur.content));
        remoteChars = (remote && remote.chars) || {};
      }
    } catch (e) { /* 读不到就按本地写 */ }
    const baseChars = remoteChars || chars;
    baseChars[id] = Object.assign({}, baseChars[id] || {}, { strengthened: !!strengthened });
    const full = { chars: baseChars, updatedAt: new Date().toISOString() };
    await ghWriteFile(cfg, 'assets/data/char-meta.json', JSON.stringify(full, null, 2), '更新旅人加强状态');
    DATA.charMeta = full;
    try { localStorage.setItem('ss_char_meta', JSON.stringify(full)); } catch (e) {}
    showToast('已同步到线上仓库', 'ok');
    return { ok: true, where: 'github' };
  }
  showToast('已存到本机（未连接仓库，别人看不到）', 'err');
  return { ok: true, where: 'local' };
}

function teamScenes(t) {
  const v = (t && t.tags) ? t.tags.scene : null;
  return Array.isArray(v) ? v.filter(s => TEAM_SCENES.indexOf(s) >= 0) : [];
}

// ============ 首页 ============
// ===== 旅人速览：每日凌晨 3 点换一批（同一天内所有人看到同一批）=====
function dailySeed() {
  const shifted = new Date(Date.now() - 3 * 3600 * 1000);   // 3 点之前算前一天
  return shifted.getFullYear() * 10000 + (shifted.getMonth() + 1) * 100 + shifted.getDate();
}
function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// 洗牌后取前 n 个：保证同一个 id 不会重复（异格/换皮的 id 不同，可以同时出现）
function pickDailyChars(list, n) {
  const arr = (list || []).slice();
  const rnd = seededRandom(dailySeed());
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  const out = [];
  const seen = new Set();
  for (const c of arr) {
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
    if (out.length >= n) break;
  }
  return out;
}

function renderHome() {
  const userTeams = (typeof loadTeams === 'function') ? loadTeams() : [];
  const recs = (typeof loadPresetTeams === 'function') ? loadPresetTeams() : (DATA.presetTeams || []);
  const stats = [
    { num: DATA.characters.length, label: '旅人' },
    { num: DATA.patterns.length, label: '秘纹' },
    { num: recs.length + userTeams.length, label: '配队方案' }
  ];
  document.getElementById('stats').innerHTML = stats.map(x =>
    '<div class="stat-card"><div class="stat-num">' + x.num + '</div><div class="stat-label">' + x.label + '</div></div>'
  ).join('');

  // 首页概览只列六大属性（无属性/其它不单列一块）
  const ELORDER = ['water', 'fire', 'wind', 'earth', 'light', 'dark'];
  const byEl = {};
  recs.concat(userTeams).forEach(t => { const e = teamElementKey(t); (byEl[e] = byEl[e] || []).push(t); });
  // 每个属性内按强度排序（T0 → T0.5 → …），展示时只取前 HOME_TEAMS_PER_ELEMENT 个
  Object.keys(byEl).forEach(e => { byEl[e] = sortByPower(byEl[e]); });
  const blocks = document.getElementById('elBlocks');
  if (blocks) {
    blocks.innerHTML = ELORDER.filter(e => byEl[e] && byEl[e].length).map(e => {
      const icon = elIcon(e);
      const nm = e === 'none' ? '无属性' : (ELEMENTS[e] ? ELEMENTS[e].name : e);
      return '<button class="el-block" data-el="' + e + '">' + icon + '<span class="el-block-name">' + nm + '队</span><span class="el-block-count">' + byEl[e].length + '</span></button>';
    }).join('');
    const showEl = (e) => {
      window.__homeState = { el: e };
      blocks.querySelectorAll('.el-block').forEach(b => b.classList.toggle('active', b.dataset.el === e));
      const allLink = document.getElementById('teamsAllLink');
      if (allLink) allLink.href = 'teams.html?el=' + encodeURIComponent(e);
      const grid = document.getElementById('hotTeams');
      if (!grid) return;
      const all = byEl[e] || [];
      const shown = all.slice(0, HOME_TEAMS_PER_ELEMENT);
      grid.innerHTML = shown.map(t => t.isRecommended ? renderPresetTeamCard(t) : renderUserTeamCard(t)).join('');
      const more = document.getElementById('elMore');
      if (more) {
        const rest = all.length - shown.length;
        more.hidden = rest <= 0;
        more.innerHTML = rest > 0
          ? '本属性共 ' + all.length + ' 个配队，另有 ' + rest + ' 个未展示 · <a class="nav-link" href="teams.html?el=' + encodeURIComponent(e) + '">查看全部 →</a>'
          : '';
      }
    };
    blocks.querySelectorAll('.el-block').forEach(b => b.addEventListener('click', () => showEl(b.dataset.el)));
  const firstEl = ELORDER.find(e => byEl[e] && byEl[e].length);
    // 从详情页返回时恢复之前选中的属性
    let restoreEl = '';
    try { const vtHome = (typeof vtReadListState === 'function') ? vtReadListState('home') : null; if (vtHome && vtHome.homeEl && byEl[vtHome.homeEl] && byEl[vtHome.homeEl].length) restoreEl = vtHome.homeEl; } catch (e) {}
    if (restoreEl) showEl(restoreEl); else if (firstEl) showEl(firstEl);
  if (typeof startTeamPoll === 'function') startTeamPoll();
  }
  // 旅人速览：每日 3 点随机 8 位（不再固定最新 8 个）
  document.getElementById('hotChars').innerHTML = pickDailyChars(DATA.characters, 8).map(renderCharCard).join('');

  // 最新一条更新日志（只展示一条，点击进入更新日志页）
  fillLatestUpdate();
}

// ============ 角色图鉴 ============
// ============ 技能加点（自定义流派 + 简介，1-10）============
const BUILD_SKILLS = [
  { key: 'normal',  label: '普攻' },
  { key: 'main',    label: '主控技' },
  { key: 'support', label: '援护技' },
  { key: 'ult',     label: '绝招' }
];
const BUILD_DESC_MAX = 100;

// 数据格式：charId → [ { name, desc, skills: {normal,main,support,ult} }, ... ]
function charBuildsOf(id) {
  const all = (DATA.charBuilds && DATA.charBuilds.builds) || {};
  const list = all[id];
  return Array.isArray(list) ? list : [];
}
function clampBuild(v) {
  const n = Math.round(Number(v));
  if (!isFinite(n) || n < 1) return 1;
  return n > 10 ? 10 : n;
}
function charBuildHtml(char) {
  const list = charBuildsOf(char.id);
  const editable = (typeof isAdmin === 'function') && isAdmin();
  const head = '<h2 class="section-title">技能加点' +
    (editable ? '<button type="button" class="mini-btn" id="buildEdit">编辑</button>' : '') +
    '<span class="section-hint">技能加点仅为推荐加点，可根据自身情况或需求自行调节</span></h2>';
  if (!list.length) {
    return '<section class="section" id="charBuilds">' + head + emptyHint('还没有加点数据') + '</section>';
  }
  const blocks = list.map(b => {
    const v = (b && b.skills) || {};
    const rows = BUILD_SKILLS.map(s => {
      const n = clampBuild(v[s.key]);
      return '<div class="build-skill"><span class="build-k">' + s.label + '</span>' +
        '<span class="build-bar"><i style="width:' + (n * 10) + '%"></i></span>' +
        '<b class="build-v">' + n + '</b></div>';
    }).join('');
    const desc = String((b && b.desc) || '').trim();
    return '<div class="build-card"><div class="build-head">' + escapeHtml((b && b.name) || '加点') + '</div>' +
      (desc ? '<div class="build-desc">' + escapeHtml(desc) + '</div>' : '') + rows + '</div>';
  }).join('');
  return '<section class="section" id="charBuilds">' + head + '<div class="build-grid">' + blocks + '</div></section>';
}

async function saveCharBuilds(id, list) {
  const builds = Object.assign({}, (DATA.charBuilds && DATA.charBuilds.builds) || {});
  if (list && list.length) builds[id] = list; else delete builds[id];
  const payload = { builds: builds, updatedAt: new Date().toISOString() };
  DATA.charBuilds = payload;
  const json = JSON.stringify(payload, null, 2);
  try { localStorage.setItem('ss_char_builds', json); } catch (e) {}
  const local = await localApiPut('/api/char-builds', payload);
  if (local) { showToast('已写入本地文件（发布时会一起推上去）', 'ok'); return { ok: true, where: 'localFile' }; }
  if (typeof ghConfigured === 'function' && ghConfigured()) {
    const cfg = ghGetCfg();
    let remoteBuilds = null;
    try {
      const cur = await ghReadFile(cfg, 'assets/data/char-builds.json');
      if (cur && cur.content) { const r0 = JSON.parse(b64ToUtf8(cur.content)); remoteBuilds = (r0 && r0.builds) || {}; }
    } catch (e) { /* 读不到就按本地写 */ }
    const baseBuilds = remoteBuilds || {};
    if (list && list.length) baseBuilds[id] = list; else delete baseBuilds[id];
    const full = { builds: baseBuilds, updatedAt: new Date().toISOString() };
    await ghWriteFile(cfg, 'assets/data/char-builds.json', JSON.stringify(full, null, 2), '更新旅人技能加点');
    DATA.charBuilds = full;
    try { localStorage.setItem('ss_char_builds', JSON.stringify(full)); } catch (e) {}
    showToast('已同步到线上仓库', 'ok');
    return { ok: true, where: 'github' };
  }
  showToast('已存到本机（未连接仓库，别人看不到）', 'err');
  return { ok: true, where: 'local' };
}

// 编辑弹窗：流派名可自定义，每个流派带 100 字以内简介
function openBuildEditor(char) {
  const cur = charBuildsOf(char.id).map(b => ({
    name: (b && b.name) || '',
    desc: (b && b.desc) || '',
    skills: Object.assign({}, (b && b.skills) || {})
  }));
  if (!cur.length) cur.push({ name: '普攻流', desc: '', skills: {} });
  const old = document.getElementById('buildModal');
  if (old) old.remove();
  const modal = document.createElement('div');
  modal.id = 'buildModal';
  modal.className = 'picker-modal';
  modal.innerHTML = [
    '<div class="picker-panel upd-panel build-panel">',
    '<div class="picker-head"><b>技能加点 · ' + escapeHtml(char.name) + '</b><button type="button" class="picker-close" id="buildClose">✕</button></div>',
    '<div class="build-edit-list" id="buildList"></div>',
    '<div class="build-edit-add"><button type="button" class="btn-secondary" id="buildAdd">＋ 添加流派</button>',
    '<span class="upd-hint">流派名自己取，简介最多 ' + BUILD_DESC_MAX + ' 字</span></div>',
    '<div class="picker-foot"><button type="button" class="btn" id="buildSave">保存</button>',
    '<button type="button" class="btn-secondary" id="buildCancel">取消</button></div>',
    '</div>'
  ].join('');
  document.body.appendChild(modal);
  const listEl = document.getElementById('buildList');

  const renderList = () => {
    listEl.innerHTML = cur.map((b, i) => {
      const inputs = BUILD_SKILLS.map(s =>
        '<label class="build-edit-cell"><span>' + s.label + '</span>' +
        '<input type="number" class="admin-input build-num" data-i="' + i + '" data-skill="' + s.key + '" min="1" max="10" step="1" value="' +
        (b.skills[s.key] ? clampBuild(b.skills[s.key]) : '') + '"></label>'
      ).join('');
      return '<div class="build-edit-card">' +
        '<div class="build-edit-head">' +
        '<input class="admin-input build-name" data-i="' + i + '" maxlength="12" placeholder="流派名（如：普攻流）" value="' + escapeHtml(b.name) + '">' +
        '<button type="button" class="team-del build-del" data-i="' + i + '">删除</button></div>' +
        '<div class="build-quick">' +
        '<span class="build-quick-lab">一键设置</span>' +
        '<button type="button" class="mini-btn build-fill" data-i="' + i + '" data-v="10">全部 10</button>' +
        '<button type="button" class="mini-btn build-fill" data-i="' + i + '" data-v="6">全部 6</button>' +
        '<button type="button" class="mini-btn build-fill" data-i="' + i + '" data-v="1">全部 1</button>' +
        '<button type="button" class="mini-btn build-copy" data-i="' + i + '">＋ 复制流派</button>' +
        '</div>' +
        '<input class="admin-input build-desc-input" data-i="' + i + '" maxlength="' + BUILD_DESC_MAX + '" placeholder="这个流派的简介（' + BUILD_DESC_MAX + ' 字以内）" value="' + escapeHtml(b.desc) + '">' +
        '<div class="build-edit-cells">' + inputs + '</div>' +
        '</div>';
    }).join('');
    listEl.querySelectorAll('.build-name').forEach(inp => inp.addEventListener('input', () => { cur[Number(inp.dataset.i)].name = inp.value; }));
    listEl.querySelectorAll('.build-desc-input').forEach(inp => inp.addEventListener('input', () => { cur[Number(inp.dataset.i)].desc = inp.value.slice(0, BUILD_DESC_MAX); }));
    listEl.querySelectorAll('.build-num').forEach(inp => inp.addEventListener('input', () => {
      const i = Number(inp.dataset.i), k = inp.dataset.skill;
      const v = String(inp.value || '').trim();
      if (!v) delete cur[i].skills[k]; else cur[i].skills[k] = clampBuild(v);
    }));
    listEl.querySelectorAll('.build-del').forEach(btn => btn.addEventListener('click', () => {
      cur.splice(Number(btn.dataset.i), 1);
      renderList();
    }));
    // 一键设置四个技能等级
    listEl.querySelectorAll('.build-fill').forEach(btn => btn.addEventListener('click', () => {
      const i = Number(btn.dataset.i); const v = clampBuild(Number(btn.dataset.v));
      BUILD_SKILLS.forEach(s => { cur[i].skills[s.key] = v; });
      renderList();
    }));
    // 复制流派（方便做只差一两个技能的变种）
    listEl.querySelectorAll('.build-copy').forEach(btn => btn.addEventListener('click', () => {
      const i = Number(btn.dataset.i);
      const src = cur[i];
      cur.splice(i + 1, 0, { name: (src.name || '加点') + '（副本）', desc: src.desc || '', skills: Object.assign({}, src.skills || {}) });
      renderList();
    }));
  };
  renderList();

  document.getElementById('buildAdd').addEventListener('click', () => {
    cur.push({ name: '', desc: '', skills: {} });
    renderList();
  });
  const close = () => modal.remove();
  modal.addEventListener('click', ev => { if (ev.target === modal) close(); });
  document.getElementById('buildClose').addEventListener('click', close);
  document.getElementById('buildCancel').addEventListener('click', close);
  document.getElementById('buildSave').addEventListener('click', async () => {
    const out = cur.filter(b => (b.name || '').trim() || Object.keys(b.skills || {}).length || (b.desc || '').trim())
      .map(b => ({ name: (b.name || '').trim() || '加点', desc: (b.desc || '').trim().slice(0, BUILD_DESC_MAX), skills: b.skills || {} }));
    const btn = document.getElementById('buildSave');
    btn.disabled = true; btn.textContent = '保存中…';
    try {
      await saveCharBuilds(char.id, out);
      close();
      renderCharacter();
    } catch (err) {
      btn.disabled = false; btn.textContent = '保存';
      showToast('保存失败：' + (err && err.message ? err.message : '未知错误'), 'err');
    }
  });
}


// ============ 旅人纹章：每套配置含 Lv70/80/90 三枚，每个最多 4 词条并可选档位 ============
const EMB_LEVELS = [
  { key: 'lv70', label: 'Lv70' },
  { key: 'lv80', label: 'Lv80' },
  { key: 'lv90', label: 'Lv90' }
];
const EMB_MAX_ATTRS = 4;
const EMB_MAX_CONFIGS = 8;

function emblemTable() { return (DATA.emblems && DATA.emblems.attrs) || []; }
function emblemAttrsIn(level) { return emblemTable().filter(a => (a.brackets || []).indexOf(level) >= 0); }
function emblemById(id) { return emblemTable().find(a => a.id === id) || null; }
function embKeyOf(e) { return typeof e === 'string' ? e : (e && e.id) || ''; }
function embTierOf(e) { const t = Number(typeof e === 'object' && e ? e.tier : 0); return t >= 1 ? t : 0; }

// 统一成：{ name, desc, levels: { lv70: [], lv80: [], lv90: [] } }
function charEmblemConfigs(id) {
  const all = (DATA.charEmblems && DATA.charEmblems.emblems) || {};
  const raw = all[id];
  const out = [];
  const blank = () => ({ name: '', desc: '', levels: { lv70: [], lv80: [], lv90: [] } });
  if (Array.isArray(raw)) {
    if (raw.some(s => s && s.levels)) {
      raw.forEach(s => {
        const c = blank();
        c.name = s.name || ''; c.desc = s.desc || '';
        EMB_LEVELS.forEach(b => { c.levels[b.key] = Array.isArray((s.levels || {})[b.key]) ? (s.levels[b.key]).slice() : []; });
        out.push(c);
      });
      return out;
    }
    // 旧：平铺 [{ name, level, attrs }]
    const byName = {};
    raw.forEach(s => {
      const key = (s.name || '').trim() || '纹章';
      if (!byName[key]) { byName[key] = blank(); byName[key].name = (s.name || '').trim(); }
      const lv = s.level || 'lv70';
      if (EMB_LEVELS.some(b => b.key === lv)) byName[key].levels[lv] = (s.attrs || []).slice();
    });
    return Object.keys(byName).map(k => byName[k]);
  }
  if (raw && typeof raw === 'object') {
    // 旧：{ lv70: { desc, emblems: [{ name, attrs }] } }
    const byName = {};
    EMB_LEVELS.forEach(b => {
      const item = raw[b.key];
      if (!item) return;
      const list = Array.isArray(item.emblems) ? item.emblems : (Array.isArray(item.attrs) ? [{ name: '', attrs: item.attrs }] : []);
      list.forEach(em => {
        const key = (em.name || '').trim() || '纹章';
        if (!byName[key]) { byName[key] = blank(); byName[key].name = (em.name || '').trim(); byName[key].desc = item.desc || ''; }
        byName[key].levels[b.key] = (em.attrs || []).slice();
      });
    });
    return Object.keys(byName).map(k => byName[k]);
  }
  return out;
}

function emblemNameFor(a, char) {
  if (!a) return '';
  const el = (char && ELEMENTS[char.element]) ? ELEMENTS[char.element].name : '';
  if (el && a.id === 'elemental-pen') return el + '系穿透';
  if (el && a.id === 'elemental-dmg') return el + '系伤害';
  return a.cn;
}
// 选了第几档就显示那一档的数值
// 档位外框配色（按属性自带的 scheme 决定）
//   g-b-gold-pink  ：绿 → 蓝 → 金 → 粉紫（4 档词条）
//   green-blue-gold：绿 → 蓝 → 金      （3 档暴击率类）
//   gold-pink-pink ：金 → 粉紫 → 粉紫  （技能等级 / 潜能）
const EMB_SCHEMES = {
  'g-b-gold-pink':   ['tier-green', 'tier-blue', 'tier-gold', 'tier-pink'],
  'green-blue-gold': ['tier-green', 'tier-blue', 'tier-gold'],
  'gold-pink-pink':  ['tier-gold', 'tier-pink', 'tier-pink']
};
function embTierCls(entry, a) {
  if (!a) return '';
  if (embKeyOf(entry) === 'potential') {
    const lv = (typeof entry === 'object' && entry.lv) ? Number(entry.lv) : 0;
    return EMB_SCHEMES['gold-pink-pink'][lv - 1] || '';
  }
  const tier = embTierOf(entry);
  if (!tier) return '';
  const n = (a.values || []).length;
  const fallback = n >= 4 ? 'g-b-gold-pink' : (a.group === '特殊' ? 'gold-pink-pink' : 'green-blue-gold');
  const arr = EMB_SCHEMES[a.scheme || fallback] || EMB_SCHEMES['g-b-gold-pink'];
  return arr[tier - 1] || '';
}

function embEntryLabel(entry, char) {
  const id = embKeyOf(entry);
  const a = emblemById(id);
  if (!a) return null;
  const name = emblemNameFor(a, char);
  if (id === 'potential') {
    const pot = (typeof entry === 'object' && entry.pot) ? entry.pot : '';
    const lv = (typeof entry === 'object' && entry.lv) ? entry.lv : '';
    return { name: name + (pot ? ' · ' + pot : ''), value: '+' + (lv || '?') };
  }
  const tier = embTierOf(entry);
  const vals = a.values || [];
  const v = tier && vals[tier - 1] !== undefined ? vals[tier - 1] : (vals[vals.length - 1] || '');
  return { name: name, value: v };
}

function charEmblemHtml(char) {
  const cfgs = charEmblemConfigs(char.id);
  const editable = (typeof isAdmin === 'function') && isAdmin();
  const head = '<h2 class="section-title">纹章' +
    (editable ? '<button type="button" class="mini-btn" id="embEdit">编辑</button>' : '') +
    '<span class="section-hint">纹章都按最高配置（或极高配置）推荐，可根据自身条件以及培养素材降低配置</span></h2>';
  if (!cfgs.length) return '<section class="section" id="charEmblems">' + head + emptyHint('还没有纹章配置') + '</section>';
  const cards = cfgs.map((c, i) => {
    const levels = EMB_LEVELS.map(b => {
      const list = (c.levels || {})[b.key] || [];
      const chips = list.map(e => {
        const lab = embEntryLabel(e, char);
        if (!lab) return '';
        const cls = embTierCls(e, emblemById(embKeyOf(e)));
        return '<span class="emb-chip ' + cls + '"><b>' + escapeHtml(lab.name) + '</b><i>' + escapeHtml(lab.value) + '</i></span>';
      }).filter(Boolean).join('');
      return '<div class="emb-lv-row"><span class="emb-lv-tag">' + b.label + '</span>' +
        (chips ? '<span class="emb-chips">' + chips + '</span>' : '<span class="grad-empty">未设置</span>') + '</div>';
    }).join('');
    return '<div class="emb-config"><div class="emb-config-head">' +
      '<b>' + escapeHtml((c.name || '').trim() || ('配置 ' + (i + 1))) + '</b>' +
      (c.desc ? '<span class="emb-config-desc">' + escapeHtml(c.desc) + '</span>' : '') + '</div>' + levels + '</div>';
  }).join('');
  return '<section class="section" id="charEmblems">' + head + '<div class="emb-configs">' + cards + '</div></section>';
}

async function saveCharEmblems(id, data) {
  const map = Object.assign({}, (DATA.charEmblems && DATA.charEmblems.emblems) || {});
  if (data && data.length) map[id] = data; else delete map[id];
  const payload = { emblems: map, updatedAt: new Date().toISOString() };
  DATA.charEmblems = payload;
  const json = JSON.stringify(payload, null, 2);
  try { localStorage.setItem('ss_char_emblems', json); } catch (e) {}
  const local = await localApiPut('/api/char-emblems', payload);
  if (local) { showToast('已写入本地文件（发布时会一起推上去）', 'ok'); return { ok: true, where: 'localFile' }; }
  if (typeof ghConfigured === 'function' && ghConfigured()) {
    const cfg = ghGetCfg();
    let remoteMap = null;
    try {
      const cur = await ghReadFile(cfg, 'assets/data/char-emblems.json');
      if (cur && cur.content) { const r0 = JSON.parse(b64ToUtf8(cur.content)); remoteMap = (r0 && r0.emblems) || {}; }
    } catch (e) {}
    const baseMap = remoteMap || {};
    if (data && data.length) baseMap[id] = data; else delete baseMap[id];
    const full = { emblems: baseMap, updatedAt: new Date().toISOString() };
    await ghWriteFile(cfg, 'assets/data/char-emblems.json', JSON.stringify(full, null, 2), '更新旅人纹章');
    DATA.charEmblems = full;
    try { localStorage.setItem('ss_char_emblems', JSON.stringify(full)); } catch (e) {}
    showToast('已同步到线上仓库', 'ok');
    return { ok: true, where: 'github' };
  }
  showToast('只存到浏览器缓存了：本地服务器没在跑，或 /api/char-emblems 接口未启用（重启 启动服务器.bat 试试）', 'err');
  return { ok: true, where: 'local' };
}

// ===== 编辑器：全部用原生 select，避免点不动 =====  
let EMB_EDIT = null;

function embAttrSelect(ci, lv, slot, curId) {
  const groupsOrder = ['基础', '大基础', '暴击', '伤害', '特殊', '其他'];
  const groups = {};
  emblemAttrsIn(lv).forEach(a => { (groups[a.group || '其他'] = groups[a.group || '其他'] || []).push(a); });
  const opts = ['<option value="">—</option>'].concat(groupsOrder.filter(g => groups[g]).map(g =>
    '<optgroup label="' + g + '">' + groups[g].map(a =>
      '<option value="' + escapeHtml(a.id) + '"' + (a.id === curId ? ' selected' : '') + '>' + escapeHtml(a.cn) + '</option>'
    ).join('') + '</optgroup>'
  )).join('');
  return '<select class="admin-input emb-sel-attr" onchange="embPickAttr(' + ci + ',\'' + lv + '\',' + slot + ',this.value)">' + opts + '</select>';
}

function embTierSelect(ci, lv, slot, a, entry) {
  if (!a) return '<select class="admin-input emb-sel-tier" disabled><option>—</option></select>';
  if (a.id === 'potential') {
    const pots = (EMB_EDIT && EMB_EDIT.pots) || [];
    const curPot = (entry && entry.pot) || '';
    const curLv = (entry && entry.lv) || 0;
    // 同一枚纹章里已被其它格子用掉的潜能置灰
    const list = (EMB_EDIT.cfgs[ci].levels[lv] || []);
    const usedPots = list.map((x, i) => (i !== slot && x && embKeyOf(x) === 'potential') ? (x.pot || '') : '').filter(Boolean);
    const potOpts = ['<option value="">选择潜能</option>'].concat(pots.map(p => {
      const used = usedPots.indexOf(p.name) >= 0;
      return '<option value="' + escapeHtml(p.name) + '"' + (p.name === curPot ? ' selected' : '') + (used ? ' disabled' : '') + '>' + escapeHtml(p.name) + (used ? '（已选）' : '') + '</option>';
    })).join('');
    const lvOpts = [1, 2, 3].map(v => '<option value="' + v + '"' + (curLv === v ? ' selected' : '') + '>+' + v + '</option>').join('');
    return '<select class="admin-input emb-sel-pot" onchange="embSetPot(' + ci + ',\'' + lv + '\',' + slot + ',this.value)">' + potOpts + '</select>' +
      '<select class="admin-input emb-sel-tier" onchange="embSetTier(' + ci + ',\'' + lv + '\',' + slot + ',this.value)">' + lvOpts + '</select>';
  }
  const vals = a.values || [];
  const cur = embTierOf(entry);
  const opts = vals.map((v, i) => '<option value="' + (i + 1) + '"' + (cur === i + 1 ? ' selected' : '') + '>' + escapeHtml(v) + '</option>').join('');
  return '<select class="admin-input emb-sel-tier" onchange="embSetTier(' + ci + ',\'' + lv + '\',' + slot + ',this.value)">' + opts + '</select>';
}

function embSlotRow(ci, lv, slot) {
  const cfg = EMB_EDIT.cfgs[ci];
  const entry = (cfg.levels[lv] || [])[slot] || null;
  const id = embKeyOf(entry) || '';
  const a = id ? emblemById(id) : null;
  return '<div class="emb-slot"><span class="emb-slot-no">' + (slot + 1) + '</span>' +
    embAttrSelect(ci, lv, slot, id) + embTierSelect(ci, lv, slot, a, entry) + '</div>';
}

function renderEmblemEditor() {
  const st = EMB_EDIT;
  if (!st) return;
  const scroller = st.modal.querySelector('.upd-form');
  const keepTop = scroller ? scroller.scrollTop : 0;   // 重绘后保持弹窗内滚动位置
  const cards = st.cfgs.map((c, ci) => {
    const levels = EMB_LEVELS.map(b =>
      '<div class="emb-edit-lv"><div class="emb-edit-lv-t">' + b.label + '<button type="button" class="mini-btn emb-copy-lv" onclick="embCopyLevel(' + ci + ',\'' + b.key + '\')" title="把这一级的词条复制到其它等级（其它等级不可用的词条会跳过）">应用到其它等级</button></div>' +
      [0, 1, 2, 3].map(slot => embSlotRow(ci, b.key, slot)).join('') + '</div>'
    ).join('');
    return '<div class="emb-edit-card">' +
      '<div class="emb-edit-head">' +
      '<input class="admin-input emb-name-input" maxlength="16" placeholder="配置名（如：普攻流）" value="' + escapeHtml(c.name) + '" oninput="EMB_EDIT.cfgs[' + ci + '].name=this.value">' +
      '<button type="button" class="btn-secondary emb-clone" onclick="embCloneConfig(' + ci + ')">复制配置</button>' +
      '<button type="button" class="team-del" onclick="embDelConfig(' + ci + ')">删除</button>' +
      '</div>' +
      '<input class="admin-input emb-desc-input" maxlength="100" placeholder="这套纹章的说明（100 字以内）" value="' + escapeHtml(c.desc) + '" oninput="EMB_EDIT.cfgs[' + ci + '].desc=this.value">' +
      levels +
      '</div>';
  }).join('');
  st.modal.innerHTML = [
    '<div class="picker-panel upd-panel grad-panel">',
    '<div class="picker-head"><b>纹章 · ' + escapeHtml(st.char.name) + '</b>',
    '<button type="button" class="btn-secondary emb-newcfg" onclick="embAddConfig()">＋ 新建配置</button>',
    '<button type="button" class="picker-close" onclick="embCloseEditor()">✕</button></div>',
    '<div class="upd-form emb-set-list">' + cards + '</div>',
    '<div class="picker-foot"><button type="button" class="btn" onclick="embSaveEditor()">保存</button>',
    '<button type="button" class="btn-secondary" onclick="embCloseEditor()">取消</button></div>',
    '</div>'
  ].join('');
  const sc2 = st.modal.querySelector('.upd-form');
  if (sc2 && keepTop) sc2.scrollTop = keepTop;
}

function embAddConfig() {
  if (!EMB_EDIT) return;
  if (EMB_EDIT.cfgs.length >= EMB_MAX_CONFIGS) { showToast('最多 ' + EMB_MAX_CONFIGS + ' 套配置', 'err'); return; }
  EMB_EDIT.cfgs.push({ name: '', desc: '', levels: { lv70: [], lv80: [], lv90: [] } });
  renderEmblemEditor();
}
function embDelConfig(ci) {
  if (!EMB_EDIT) return;
  EMB_EDIT.cfgs.splice(ci, 1);
  renderEmblemEditor();
}
function embCloneConfig(ci) {
  if (!EMB_EDIT) return;
  if (EMB_EDIT.cfgs.length >= EMB_MAX_CONFIGS) { showToast('最多 ' + EMB_MAX_CONFIGS + ' 套配置', 'err'); return; }
  const src = EMB_EDIT.cfgs[ci];
  const copy = JSON.parse(JSON.stringify(src));
  copy.name = ((src.name || '配置') + '（副本）').slice(0, 16);
  EMB_EDIT.cfgs.splice(ci + 1, 0, copy);
  renderEmblemEditor();
}
// 把某一级的纹章词条复制到其它等级（其它等级没有的词条自动跳过，档位自动收敛到该等级可用档数）
function embCopyLevel(ci, fromLv) {
  if (!EMB_EDIT) return;
  const cfg = EMB_EDIT.cfgs[ci];
  const src = (cfg.levels[fromLv] || []).filter(Boolean);
  if (!src.length) { showToast('这一级还没有词条，没法复制', 'err'); return; }
  let skipped = 0;
  EMB_LEVELS.forEach(function (b) {
    if (b.key === fromLv) return;
    const avail = emblemAttrsIn(b.key);
    const out = [];
    for (let k = 0; k < src.length; k++) {
      if (out.length >= EMB_MAX_ATTRS) break;
      const e = src[k];
      const id = embKeyOf(e);
      if (id === 'potential') { out.push(Object.assign({}, e)); continue; }
      const a = avail.find(function (x) { return x.id === id; });
      if (!a) { skipped++; continue; }
      const tiers = (a.values || []).length || 1;
      const tier = Math.min(Math.max(embTierOf(e) || 1, 1), tiers);
      out.push({ id: id, tier: tier });
    }
    cfg.levels[b.key] = out;
  });
  renderEmblemEditor();
  showToast('已把该等级的词条复制到其它等级' + (skipped ? '（有 ' + skipped + ' 个词条在该等级不可用，已跳过）' : ''), skipped ? 'err' : 'ok');
}
function embPickAttr(ci, lv, slot, id) {
  if (!EMB_EDIT) return;
  const cfg = EMB_EDIT.cfgs[ci];
  const list = cfg.levels[lv] || (cfg.levels[lv] = []);
  if (!id) { list[slot] = null; renderEmblemEditor(); return; }
  // 潜能可以选多个（每个对应不同潜能），其它词条不能重复
  if (id !== 'potential') {
    const used = list.map((e, i) => ({ e, i })).filter(x => x.e && embKeyOf(x.e) === id && x.i !== slot);
    if (used.length) { showToast('这个词条已经选过了', 'err'); renderEmblemEditor(); return; }
  }
  const a = emblemById(id);
  if (id === 'potential') list[slot] = { id: 'potential', pot: '', lv: 0 };
  else list[slot] = { id: id, tier: (a && (a.values || []).length) ? 1 : 0 };
  renderEmblemEditor();
}
function embSetTier(ci, lv, slot, v) {
  if (!EMB_EDIT) return;
  const list = EMB_EDIT.cfgs[ci].levels[lv] || [];
  const e = list[slot];
  if (!e) return;
  if (embKeyOf(e) === 'potential') e.lv = Number(v) || 0;
  else e.tier = Number(v) || 0;
}
function embSetPot(ci, lv, slot, name) {
  if (!EMB_EDIT) return;
  const list = EMB_EDIT.cfgs[ci].levels[lv] || [];
  const e = list[slot];
  if (!e || embKeyOf(e) !== 'potential') return;
  // 同一枚纹章里不能出现同一个潜能
  if (name) {
    const dup = list.some((x, i) => i !== slot && x && embKeyOf(x) === 'potential' && (x.pot || '') === name);
    if (dup) {
      showToast('「' + name + '」已经选过了，换个潜能', 'err');
      renderEmblemEditor();
      return;
    }
  }
  e.pot = name;
}
function embCloseEditor() {
  if (EMB_EDIT && EMB_EDIT.modal) EMB_EDIT.modal.remove();
  EMB_EDIT = null;
}

function openCharEmblemEditor(char) {
  const cfgs = charEmblemConfigs(char.id);
  const old = document.getElementById('embModal');
  if (old) old.remove();
  const modal = document.createElement('div');
  modal.id = 'embModal';
  modal.className = 'picker-modal';
  document.body.appendChild(modal);
  EMB_EDIT = {
    char: char,
    modal: modal,
    pots: (char.potentials || []).filter(p => p && p.name && p.type !== '核心潜能'),
    cfgs: cfgs.length ? cfgs : [{ name: '', desc: '', levels: { lv70: [], lv80: [], lv90: [] } }]
  };
  modal.onclick = ev => { if (ev.target === modal) embCloseEditor(); };
  renderEmblemEditor();
}

async function embSaveEditor() {
  const st = EMB_EDIT;
  if (!st) return;
  const out = st.cfgs.map(c => {
    const levels = {};
    EMB_LEVELS.forEach(b => {
      const list = (c.levels[b.key] || []).filter(Boolean).slice(0, EMB_MAX_ATTRS);
      if (list.length) levels[b.key] = list;
    });
    return { name: String(c.name || '').trim(), desc: String(c.desc || '').trim(), levels: levels };
  }).filter(c => Object.keys(c.levels).length || c.name || c.desc);
  const btn = st.modal.querySelector('.picker-foot .btn');
  if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
  try {
    await saveCharEmblems(st.char.id, out);
    embCloseEditor();
    renderCharacter();
  } catch (err) {
    if (btn) { btn.disabled = false; btn.textContent = '保存'; }
    showToast('保存失败：' + (err && err.message ? err.message : '未知错误'), 'err');
  }
}


function renderCharacters() {
  const defs = [
    { key: 'element', label: '属性', options: [{ value: 'all', label: '全部' }].concat(Object.entries(ELEMENTS).map(([v, o]) => ({ value: v, label: o.name, cls: 'el-' + v, html: elIcon(v) }))) },
    { key: 'role', label: '职业', options: [{ value: 'all', label: '全部' }].concat(Object.entries(ROLES).map(([v, o]) => ({ value: v, label: o.name, cls: 'role-' + v }))) },
    { key: 'rarity', label: '星级', kind: 'int', options: [{ value: 'all', label: '全部' }, { value: '5', label: '5星', html: renderStars(5) }, { value: '4', label: '4星', html: renderStars(4) }] },
    { key: 'strengthened', label: '加强', get: c => (isCharStrengthened(c.id) ? 'yes' : 'no'), options: [{ value: 'all', label: '全部' }, { value: 'yes', label: '已加强' }, { value: 'no', label: '未加强' }] }
  ];
  setupListPage(defs, DATA.characters.slice().sort((a,b)=>(b.sid||0)-(a.sid||0)), renderCharCard, 'grid', 'count', 'empty');

  // 管理员：在图鉴卡片上直接切换加强状态（手机上也方便）
  const grid = document.getElementById('grid');
  if (grid && isAdmin()) {
    grid.addEventListener('click', async (ev) => {
      const btn = ev.target.closest('.char-buff-btn');
      if (!btn) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (btn.disabled) return;
      const id = btn.dataset.buffId;
      const next = !isCharStrengthened(id);
      btn.disabled = true;
      try {
        await saveCharMeta(id, next);
        btn.classList.toggle('on', next);
        btn.textContent = next ? '已加强' : '加强';
      } catch (err) {
        showToast('保存失败：' + (err && err.message ? err.message : '未知错误'), 'err');
      }
      btn.disabled = false;
    });
  }
}

// ============ 角色详情 ============
// ===== 技能 / 数值 展示的公共辅助 =====
// 描述文本：@@术语@@ 渲染成青色高亮（印记、光耀这类特定效果），其余部分正常转义
function descText(raw) {
  return String(raw == null ? '' : raw).split(/(@@[^@]+@@)/).map(seg => {
    if (seg.length > 4 && seg.slice(0, 2) === '@@' && seg.slice(-2) === '@@') {
      return '<span class="kw">' + escapeHtml(seg.slice(2, -2)) + '</span>';
    }
    return escapeHtml(seg);
  }).join('');
}

// 描述文本：&ParamN& 换成数值，@@术语@@ 换成青色高亮，其余按普通文本转义
function fillParams(desc, params, lv) {
  const src = String(desc == null ? '' : desc);
  return src.split(/(&Param\d+&|@@[^@]+@@)/).map(seg => {
    let m = /^&Param(\d+)&$/.exec(seg);
    if (m) {
      const p = (params || [])[Number(m[1]) - 1];
      if (!p) return escapeHtml(seg);
      const i = Math.max(0, Math.min(lv - 1, p.length - 1));
      // 参数值可能是英文标签（如 Ultimate Crit Rate），翻成中文
      return '<b class="pv">' + escapeHtml(tr(String(p[i]))) + '</b>';
    }
    m = /^@@([^@]+)@@$/.exec(seg);
    if (m) return '<span class="kw">' + escapeHtml(m[1]) + '</span>';
    return escapeHtml(seg);
  }).join('');
}
// 参数列表最多有几级（不同参数长度不同，取最长的）
function maxLevelOf(params) {
  let n = 1;
  (params || []).forEach(p => { if (p && p.length > n) n = p.length; });
  return n;
}
// 潜能数据是按 旅人id -> 潜能id 两层存的
function potData(char, p) {
  const all = DATA.potentialLevels || {};
  const byChar = all[char && char.id];
  return (byChar && p) ? byChar[p.potId] : null;
}
// 潜能描述高亮：把「39%/44%/.../131%」这样的各级数值，按当前等级取一个并标橙
function potHighlightDesc(desc, params, lv) {
  const text = String(desc || '');
  // 数值数组：长度 > 1 且首项是数字/百分比，用来替换「1%/2%/3%」这种序列
  const lists = (params || []).filter(a => Array.isArray(a) && a.length > 1 && /^[0-9.]+%?$/.test(String(a[0])));
  const pick = (arr) => {
    if (!arr || !arr.length) return null;
    const i = Math.max(0, Math.min(lv - 1, arr.length - 1));
    return tr(String(arr[i]));
  };
  // 两种占位符一起扫：斜杠数值序列、&ParamN&
  // 不能因为「没有数值数组」就提前返回，否则 &ParamN& 会原样留在页面上
  const RE = /[0-9.]+%(?:\/[0-9.]+%)+|&Param\d+&/g;
  let out = '', last = 0, idx = 0, m;
  while ((m = RE.exec(text)) !== null) {
    out += descText(text.slice(last, m.index));
    const tok = m[0];
    const arr = tok.charAt(0) === '&'
      ? (params || [])[Number(tok.replace(/\D/g, '')) - 1]
      : lists[idx++];
    const v = pick(arr);
    out += (v == null || v === '') ? '' : '<b class="pv">' + escapeHtml(v) + '</b>';
    last = RE.lastIndex;
  }
  out += descText(text.slice(last));
  return out;
}
// 潜能：按等级显示描述（带橙字高亮）
function potLevelHtml(char, p, lv) {
  const pl = potData(char, p);
  if (!pl || !pl.params || !pl.params.length) return descText(p.desc || '');
  return potHighlightDesc(p.desc, pl.params, lv);
}
// 潜能的等级上限：核心 13 级，其他 9 级
function potMaxLevel(char, p) {
  const isCore = p && (p.type === '核心潜能' || (p.flow && p.flow.indexOf('核心') >= 0));
  return isCore ? 13 : 9;
}
// 潜能预设等级：初始全部 1 级，满级时核心 13 级、普通 9 级
function potPresetLevel(p, mode) {
  if (mode === 'init') return 1;
  const type = p && p.type === '核心潜能' ? 'core' : 'normal';
  return type === 'core' ? 13 : 9;
}
// 只对确实有 13 / 9 级数据的潜能生效，回退到该潜能实际上限
function potClamp(p, lv) {
  const m = potMaxLevel(char, p);
  return Math.max(1, Math.min(lv, m));
}

// 数值字段的中文名（ATK / HP / DEF 等）
const STAT_CN = {
  'ATK': '攻击', 'HP': '生命', 'DEF': '防御',
  'Crit Rate': '暴击率', 'Crit DMG': '暴击伤害',
  'Resilience Break Efficiency': '韧性击破效率', 'VUL Exploit': '易伤增幅',
  'Ignis DMG': '火元素伤害', 'Aqua DMG': '水元素伤害', 'Terra DMG': '土元素伤害',
  'Ventus DMG': '风元素伤害', 'Lux DMG': '光元素伤害', 'Umbra DMG': '暗元素伤害',
  'DMG': '伤害加成', 'ATK%': '攻击力', 'HP%': '生命值'
};
// 数值字段名：先查内置表，再查翻译字典
function statLabel(k) { return STAT_CN[k] || tr(k); }

// ===== 翻译字典（英文 → 中文）=====
// 数据里有些数值/标记用英文（如 ATK、Skill DMG、Dark Burn），这里统一翻成中文。
// 字典由 tools/build-dict.js 生成：自动抽取游戏内中英名配对 + 手工维护的属性标签。
//
// 三级匹配（从长到短）：
//   1) 整串命中字典 → 直接返回
//   2) 文本里含字典中的完整词组 → 替换该词组（先长后短，避免部分匹配）
//   3) 仍剩英文单词 → 按单词表兜底（用于「绝招暴击 Rate」这种半英半中的写法）
let _dictKeys = null;
function tr(s) {
  const text = String(s == null ? '' : s).trim();
  if (!text) return text;
  const d = DATA.dict || {};
  if (d[text]) return d[text];
  if (!/[A-Za-z]/.test(text)) return text;
  if (!_dictKeys) _dictKeys = Object.keys(d).sort(function (a, b) { return b.length - a.length; });
  let out = text;
  // 词组替换（长词优先）
  _dictKeys.forEach(function (k) {
    if (k.length < 4) return;
    if (out.indexOf(k) >= 0) out = out.split(k).join(d[k]);
  });
  // 单词兜底
  if (/[A-Za-z]/.test(out)) {
    out = out.replace(/[A-Za-z][A-Za-z']*/g, function (w) { return d[w] || w; });
  }
  return out;
}
function renderCharacter() {

  const char = getCharById(getUrlParam('id'));

  const root = document.getElementById('content');

  if (!char) { root.innerHTML = notFound('未找到该角色', 'characters.html', '返回角色图鉴'); return; }



  document.title = char.name + ' - 星塔旅人配队一览';



  // 旅人信息：只保留「所属」和「攻击距离」（CV 等不再展示）
  const meta = [
    ['所属', tr(char.affiliation)],
    ['攻击距离', char.attackType]
  ].filter(m => m[1]).map(m => '<div class="meta-item"><span class="meta-k">' + m[0] + '</span><span class="meta-v">' + escapeHtml(m[1]) + '</span></div>').join('');



  // ===== 基础数值 ===== 等级滑条 + 生命/攻击/防御

  const statRows = (DATA.charStats || {})[char.id] || [];

  const maxLv = statRows.length ? statRows[statRows.length - 1][0] : 0;

  const s0 = statRows[0] || null;

  const statsHtml = maxLv

    ? '<div class="lvctl">' +

        '<span class="lvctl-k">等级</span>' +

        '<input type="range" class="lvslider" id="charLv" min="1" max="' + maxLv + '" value="1" step="1">' +

        '<b class="lvctl-v" id="charLvOut">1</b>' +

      '</div>' +

      '<div class="stat-row" id="charStats">' +

        '<div class="stat-card"><span class="stat-k">生命</span><b class="stat-v" id="stHp">' + (s0 ? s0[1] : '-') + '</b></div>' +

        '<div class="stat-card"><span class="stat-k">攻击</span><b class="stat-v" id="stAtk">' + (s0 ? s0[2] : '-') + '</b></div>' +

        '<div class="stat-card"><span class="stat-k">防御</span><b class="stat-v" id="stDef">' + (s0 ? s0[3] : '-') + '</b></div>' +

      '</div>'

    : emptyHint('数值数据待补充');



  // ===== 技能 ===== 普攻 / 主控 / 援护 / 绝招，共用一个等级滑条

  const sk = (DATA.charSkills || {})[char.id] || {};

  const order = ['normalAtk', 'skill', 'supportSkill', 'ultimate'];

  const skList = order.filter(k => sk[k]);

  const skMax = skList.reduce((m, k) => Math.max(m, maxLevelOf(sk[k].params)), 1);

  const skHtml = skList.length

    ? '<div class="lvctl">' +

        '<span class="lvctl-k">技能等级</span>' +

        '<input type="range" class="lvslider" id="skillLv" min="1" max="' + skMax + '" value="1" step="1">' +

        '<b class="lvctl-v" id="skillLvOut">1</b>' +

      '</div>' +

      skList.map(k => {

        const s = sk[k];

        return '<div class="skill-block">' +

          '<div class="skill-head">' +

            (s.icon ? '<span class="skill-ico ico-el el-' + escapeHtml(char.element || 'none') + '"><img src="assets/img/hd/charskill/' + escapeHtml(s.icon) + '.webp" alt="" loading="lazy"></span>' : '') +

            '<span class="skill-tag">' + escapeHtml(s.label) + '</span>' +

            '<span class="skill-name">' + escapeHtml(s.name) + '</span>' +

            (s.cd ? '<span class="skill-cd">冷却 ' + escapeHtml(String(s.cd).replace(/s$/, '秒')) + '</span>' : '') +

          '</div>' +

          '<div class="skill-desc" data-sk="' + escapeHtml(s.desc) + '" data-pp="' + escapeHtml(JSON.stringify(s.params || [])) + '">' + fillParams(s.desc, s.params, 1) + '</div>' +

        '</div>';

      }).join('')

    : emptyHint('技能数据待补充');



  // ===== 潜能（主控 / 援护 两栏切换，各含核心·特有·通用）=====

  // 数据里的 flow：前排核心 / 前排特有 / 通用 / 后排核心 / 后排特有

  // 前排 = 主控，后排 = 援护；通用两边都算

  const allPots = char.potentials || [];

  const groupsOf = (side) => {

    const defs = side === 'main'

      ? [['前排核心', '核心潜能'], ['前排特有', '特有潜能']]

      : [['后排核心', '核心潜能'], ['后排特有', '特有潜能']];

    const out = [];

    defs.forEach(([flow, label]) => {

      const items = allPots.filter(x => x.flow === flow);

      if (items.length) out.push({ name: label, key: flow, items: items });

    });

    const common = allPots.filter(x => x.flow === '通用');

    if (common.length) out.push({ name: '通用潜能', key: '通用', items: common });

    return out;

  };

  const potCard = (p) => {

    const pmax = potMaxLevel(char, p);

    return '<div class="potential">' +

      (p.icon ? '<span class="pot-ico ' + potRarityCls(p) + '"><img class="potential-icon" src="' + escapeHtml(p.icon) + '" alt="" loading="lazy">' + potCornerHtml(p) + '</span>' : '') +

      '<div class="potential-body">' +

        '<div class="potential-head"><span class="potential-name">' + escapeHtml(p.name) + '</span><span class="potential-type ' + (p.type === '核心潜能' ? 'type-core' : p.type === '彩潜能' ? 'type-rare' : 'type-common') + '">' + escapeHtml(p.type || '') + '</span>' +

        '</div>' +
        (pmax > 1 ? '<div class="pot-lv">' +
          '<button type="button" class="plv-btn" data-pot="' + escapeHtml(String(p.potId)) + '" data-step="-1" aria-label="降低等级">−</button>' +
          '<input type="range" class="plv-range" data-pot="' + escapeHtml(String(p.potId)) + '" min="1" max="' + pmax + '" value="1" aria-label="潜能等级">' +
          '<button type="button" class="plv-btn" data-pot="' + escapeHtml(String(p.potId)) + '" data-step="1" aria-label="提高等级">+</button>' +
          '<span class="plv-num"><b class="plv-v" data-pot="' + escapeHtml(String(p.potId)) + '">1</b><span class="plv-max">/' + pmax + '</span></span></div>' : '') +

        '<div class="potential-desc" data-pot="' + escapeHtml(String(p.potId)) + '" data-desc="' + escapeHtml(p.desc || '') + '">' + potLevelHtml(char, p, 1) + '</div>' +

      '</div>' +

    '</div>';

  };

  const renderPotPane = (side) => {

    const gs = groupsOf(side);

    if (!gs.length) return emptyHint('该位置暂无潜能');

    return gs.map(g => '<div class="flow-block"><div class="flow-title">' + escapeHtml(g.name) + '</div>' + g.items.map(potCard).join('') + '</div>').join('');

  };

  const potHtml = allPots.length
    ? '<div class="pot-head">' +
        '<div class="side-tabs">' +
          '<button type="button" class="side-tab on" data-side="main">主控</button>' +
          '<button type="button" class="side-tab" data-side="sub">援护</button>' +
        '</div>' +
        '<div class="pot-tools">' +
          '<button type="button" class="pot-quick" data-mode="init">初始</button>' +
          '<button type="button" class="pot-quick" data-mode="max">满级</button>' +
        '</div>' +
      '</div>' +
      '<div id="potPane">' + renderPotPane('main') + '</div>'
    : emptyHint('潜能数据待补充');



  root.innerHTML = `

    <a href="characters.html" class="back-link">← 返回旅人图鉴</a>

    <div class="detail-head">

      ${renderPortrait(char, 'detail-portrait')}

      <div class="detail-info">

        <div class="detail-name-row">

          <h1 class="detail-name">${escapeHtml(char.name)}</h1>

          ${isAdmin() ? '<button type="button" class="buff-btn' + (isCharStrengthened(char.id) ? ' on' : '') + '" id="buffToggle" title="点击切换加强状态">' + (isCharStrengthened(char.id) ? '已加强' : '未加强') + '</button>'
            : '<span class="buff-tag' + (isCharStrengthened(char.id) ? ' on' : '') + '">' + (isCharStrengthened(char.id) ? '已加强' : '未加强') + '</span>'}

        </div>

        <div class="badge-row">

          <span class="badge el-${char.element}">${elIcon(char.element)}${elementName(char.element)}元素</span>

          <span class="badge role-${char.role || 'balanced'}">${roleName(char.role || 'balanced')}</span>

          <span class="badge badge-rarity">${char.rarity ? char.rarity + '星' : '稀有度待补'}</span>

        </div>

        <div class="detail-meta">${meta}</div>

      </div>

    </div>

    <section class="section"><h2 class="section-title">基础数值</h2>${statsHtml}</section>

    <section class="section"><h2 class="section-title">技能</h2>${skHtml}</section>

    ${charBuildHtml(char)}

    ${charEmblemHtml(char)}

    <section class="section"><h2 class="section-title">潜能</h2>${potHtml}</section>

  `;



  // ===== 交互：三个滑条都是就地更新，不整页重绘 =====

  const lvEl = document.getElementById('charLv');

  if (lvEl) lvEl.addEventListener('input', () => {

    const lv = Number(lvEl.value);

    const out = document.getElementById('charLvOut');

    if (out) out.textContent = lv;

    const row = statRows[lv - 1] || statRows[statRows.length - 1];

    if (row) {

      const a = document.getElementById('stHp'), b = document.getElementById('stAtk'), c = document.getElementById('stDef');

      if (a) a.textContent = row[1];

      if (b) b.textContent = row[2];

      if (c) c.textContent = row[3];

    }

  });



  const skEl = document.getElementById('skillLv');

  if (skEl) skEl.addEventListener('input', () => {

    const lv = Number(skEl.value);

    const out = document.getElementById('skillLvOut');

    if (out) out.textContent = lv;

    root.querySelectorAll('.skill-desc').forEach(el => {

      let pp = [];

      try { pp = JSON.parse(el.getAttribute('data-pp') || '[]'); } catch (e) {}

      el.innerHTML = fillParams(el.getAttribute('data-sk'), pp, lv);

    });

  });



  // ===== 潜能：主控 / 援护 切换 + 等级点击 ===== 

  function bindPotLevels(scope) {
    // 等级上限：核心潜能 13 级，其他 9 级
    const potOf = (potId) => (char.potentials || []).find(x => String(x.potId) === String(potId)) || null;
    const capOf = (potId) => potMaxLevel(char, potOf(potId));
    // 满级预设：核心 10 级 / 其他 6 级（与上限 13/9 是两回事）
    const presetCapOf = (potId) => { const pp = potOf(potId); return pp && (pp.type === '核心潜能' || (pp.flow && pp.flow.indexOf('核心') >= 0)) ? 10 : 6; };
    const lvOf = (potId) => {
      const el = scope.querySelector('.plv-v[data-pot="' + potId + '"]');
      return el ? (parseInt(el.textContent, 10) || 1) : 1;
    };
    const setLv = (potId, lv) => {
      const pl = ((DATA.potentialLevels || {})[char.id] || {})[potId];
      if (!pl) return;
      const cap = capOf(potId);
      lv = Math.max(1, Math.min(lv, cap));
      const v = scope.querySelector('.plv-v[data-pot="' + potId + '"]');
      if (v) v.textContent = lv;
      const range = scope.querySelector('.plv-range[data-pot="' + potId + '"]');
      if (range) range.value = lv;
      const dl = scope.querySelector('.potential-desc[data-pot="' + potId + '"]');
      if (dl) dl.innerHTML = potHighlightDesc(dl.getAttribute('data-desc'), pl.params, lv);
    };
    // 预设按钮高亮：跟当前等级状态同步
    const syncQuick = () => {
      const vs = Array.prototype.slice.call(scope.querySelectorAll('.plv-v'));
      const allInit = vs.length > 0 && vs.every(v => (parseInt(v.textContent, 10) || 1) === 1);
      const allMax = vs.length > 0 && vs.every(v => (parseInt(v.textContent, 10) || 1) === presetCapOf(v.getAttribute('data-pot')));
      scope.querySelectorAll('.pot-quick').forEach(b => {
        const m = b.getAttribute('data-mode');
        b.classList.toggle('on', (m === 'init' && allInit) || (m === 'max' && allMax));
      });
    };
    // 拖动滑条直接到任意等级
    scope.querySelectorAll('.plv-range').forEach(range => {
      if (range.getAttribute('data-bound')) return;
      range.setAttribute('data-bound', '1');
      range.addEventListener('input', () => {
        setLv(range.getAttribute('data-pot'), Number(range.value));
        syncQuick();
      });
    });
    // 加减按钮
    scope.querySelectorAll('.plv-btn').forEach(btn => {
      if (btn.getAttribute('data-bound')) return;
      btn.setAttribute('data-bound', '1');
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const pid = btn.getAttribute('data-pot');
        const step = parseInt(btn.getAttribute('data-step'), 10) || 1;
        setLv(pid, lvOf(pid) + step);
        syncQuick();
      });
    });
    // 初始 / 满级：一键设置全部潜能等级
    scope.querySelectorAll('.pot-quick').forEach(btn => {
      if (btn.getAttribute('data-bound')) return;
      btn.setAttribute('data-bound', '1');
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-mode');
        scope.querySelectorAll('.plv-v').forEach(v => {
          const pid = v.getAttribute('data-pot');
          setLv(pid, mode === 'init' ? 1 : presetCapOf(pid));
        });
        syncQuick();
      });
    });
    syncQuick();
  }
  bindPotLevels(root);

  root.querySelectorAll('.side-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('.side-tab').forEach(b => b.classList.toggle('on', b === btn));
      const pane = document.getElementById('potPane');
      if (pane) {
        pane.innerHTML = renderPotPane(btn.getAttribute('data-side'));
        bindPotLevels(pane);
      }
    });
  });

  // 技能加点编辑（管理员）
  const buildBtn = document.getElementById('buildEdit');
  if (buildBtn) buildBtn.addEventListener('click', () => openBuildEditor(char));

  // 纹章编辑（管理员）
  const embBtn = document.getElementById('embEdit');
  if (embBtn) embBtn.addEventListener('click', () => openCharEmblemEditor(char));

  // 加强状态切换（管理员）
  const buffBtn = document.getElementById('buffToggle');
  if (buffBtn) buffBtn.addEventListener('click', async () => {
    const next = !isCharStrengthened(char.id);
    buffBtn.disabled = true;
    try {
      await saveCharMeta(char.id, next);
      buffBtn.classList.toggle('on', next);
      buffBtn.textContent = next ? '已加强' : '未加强';
    } catch (err) {
      showToast('保存失败：' + (err && err.message ? err.message : '未知错误'), 'err');
    }
    buffBtn.disabled = false;
  });
}

// ============ 配队方案（列表） ============
// 取配队：我的配队 → 推荐配队（含管理员本地覆盖层）
function getTeamAny(id) {
  if (typeof resolveTeam === 'function') return resolveTeam(id);
  const mine = (typeof getTeam === 'function') ? getTeam(id) : null;
  if (mine) return mine;
  return (DATA.presetTeams || []).find(t => t.id === id) || null;
}
// 是否为可编辑的「我的配队」（推荐配队不算）
function isOwnTeam(id) { return typeof getTeam === 'function' && !!getTeam(id); }
// 保存改动：我的配队正常更新；推荐配队写入覆盖层（管理员本地编辑）
function saveTeamEdit(id, patch) {
  if (typeof saveTeamPatch === 'function') return saveTeamPatch(id, patch);
  return updateTeam(id, patch);
}

// ============ 仓库设置（线上编辑用） ============
function openRepoConfig() {
  const old = document.getElementById('repoModal');
  if (old) old.remove();
  const cfg = (typeof ghGetCfg === 'function' ? ghGetCfg() : null) || {};
  const modal = document.createElement('div');
  modal.id = 'repoModal';
  modal.className = 'picker-modal';
  const f = (id, label, val, ph, type) =>
    '<label class="rc-row"><span class="rc-label">' + label + '</span>' +
    '<input id="' + id + '" class="admin-input" type="' + (type || 'text') + '" value="' + escapeHtml(val || '') + '" placeholder="' + ph + '"></label>';
  modal.innerHTML = '<div class="admin-panel rc-panel">' +
    '<div class="admin-title">数据文件仓库设置</div>' +
    '<p class="rc-tip">线上编辑时，改配队会通过 GitHub 接口提交到仓库里的 ' +
    '<code>assets/data/preset-teams.json</code>，Pages 会自动重新发布。<br>' +
    '令牌只存在本浏览器，不会发给任何第三方；建议用 fine-grained token，只勾这一个仓库的 Contents 读写。</p>' +
    f('rcOwner', '仓库用户/组织', cfg.owner, '例如 yourname') +
    f('rcRepo', '仓库名', cfg.repo, '例如 stella-sora-network') +
    f('rcBranch', '分支', cfg.branch || 'main', 'main') +
    f('rcToken', '访问令牌', cfg.token, 'github_pat_...', 'password') +
    '<div class="admin-err" id="rcMsg"></div>' +
    '<div class="admin-actions">' +
      '<button class="btn-secondary" id="rcClear">清除</button>' +
      '<button class="btn-secondary" id="rcTest">测试连接</button>' +
      '<button class="btn" id="rcSave">保存</button>' +
    '</div>' +
    '<div class="admin-actions"><button class="btn-secondary" id="rcClose">关闭</button></div>' +
  '</div>';
  document.body.appendChild(modal);
  const val = id => (document.getElementById(id).value || '').trim();
  const readForm = () => ({ owner: val('rcOwner'), repo: val('rcRepo'), branch: val('rcBranch') || 'main', token: val('rcToken') });
  const msg = t => { document.getElementById('rcMsg').textContent = t || ''; };
  document.getElementById('rcClose').addEventListener('click', () => modal.remove());
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  document.getElementById('rcClear').addEventListener('click', () => {
    if (!confirm('清除本浏览器保存的仓库令牌？')) return;
    ghClearCfg();
    msg('已清除');
    if (typeof renderTeamStoreStatus === 'function') renderTeamStoreStatus();
    setTimeout(() => location.reload(), 600);
  });
  document.getElementById('rcTest').addEventListener('click', async () => {
    const c = readForm();
    if (!c.owner || !c.repo || !c.token) { msg('仓库用户、仓库名、令牌都要填'); return; }
    msg('测试中…');
    try { const r = await ghCheck(c); msg('OK：' + r.full + '（默认分支 ' + r.branch + '）'); }
    catch (e) { msg('失败：' + e.message); }
  });
  document.getElementById('rcSave').addEventListener('click', async () => {
    const c = readForm();
    if (!c.owner || !c.repo || !c.token) { msg('仓库用户、仓库名、令牌都要填'); return; }
    msg('校验中…');
    try {
      const info = await ghCheck(c);
      ghSetCfg(c);
      msg('已保存：' + info.full);
      setTimeout(() => location.reload(), 700);
    } catch (e) { msg('保存失败：' + e.message); }
  });
}
// ============ 从仓库同步到本地文件 ============
async function syncFromRepo() {
  if (typeof ghConfigured !== 'function' || !ghConfigured()) { alert('先在「仓库设置」里填仓库和令牌'); return; }
  if (!confirm('从仓库拉取 preset-teams.json，覆盖本地文件？\n（本地如果也有改动，会先自动备份）')) return;
  try {
    const cfg = ghGetCfg();
    const info = await ghReadFile(cfg, 'assets/data/preset-teams.json');
    if (!info || !info.content) { alert('仓库里找不到这个文件'); return; }
    const json = b64ToUtf8(info.content);
    const obj = JSON.parse(json);
    if (!obj || !Array.isArray(obj.teams)) { alert('仓库里的文件格式不对'); return; }
    DATA.presetTeams = obj.teams;
    await persistTeams();
    alert('已从仓库同步 ' + obj.teams.length + ' 个配队到本地文件');
    location.reload();
  } catch (e) {
    alert('同步失败：' + e.message);
  }
}

// ============ 配队数据源状态 ============
// 在管理员按钮旁显示当前保存在哪，并给一个「仓库设置」入口
// ===== 轻量提示：右上角浮层，几秒后自动消失（不打断操作）=====
function showToast(msg, kind) {
  try {
    var box = document.getElementById('toastBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toastBox';
      box.className = 'toast-box';
      document.body.appendChild(box);
    }
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' toast-' + kind : '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () {
      el.className = 'toast out';
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, 2600);
  } catch (e) {}
}

// ===== 云端同步状态提示 =====
let cloudSyncToastShown = false;
function onCloudSyncDone(r) {
  if (!r) return;
  // 只有管理员才提示同步状态：访客不涉及提交，不该看到任何同步信息
  var admin = (typeof isAdmin === "function") && isAdmin();
  if (!admin) return;
  if (!r.ok) {
    // 管理员也没配令牌（比如换了一台设备）-> 温和说明，不报错
    var configured = (typeof ghConfigured === "function") && ghConfigured();
    if (!configured) {
      if (typeof showToast === "function") showToast("本机未配置仓库令牌：改动只存在这台设备", "err");
    } else {
      if (typeof showToast === "function") showToast("云端同步失败：请检查网络或仓库令牌是否过期", "err");
    }
    if (typeof renderTeamStoreStatus === "function") renderTeamStoreStatus();
    return;
  }
  var more = r.count ? ("，共 " + r.count + " 支配队") : "";
  if (r.changed || !cloudSyncToastShown) {
    if (typeof showToast === "function") showToast("已与" + (r.source || "云端") + "同步" + more);
    cloudSyncToastShown = true;
  }
  if (typeof renderTeamStoreStatus === "function") renderTeamStoreStatus();
}

function renderTeamStoreStatus() {
  const host = document.getElementById('adminSlot');
  if (!host) return;
  // 这些是管理员的工具，访客不显示
  const admin = (typeof isAdmin === 'function') && isAdmin();
  if (!admin) {
    ['storeStatus', 'repoCfgBtn', 'repoSyncBtn', 'importLocalBtn'].forEach(id => {
      const n = document.getElementById(id);
      if (n) n.remove();
    });
    return;
  }
  let el = document.getElementById('storeStatus');
  if (!el) {
    el = document.createElement('span');
    el.id = 'storeStatus';
    el.className = 'store-status';
    host.insertBefore(el, host.firstChild);
  }
  const mode = (typeof TEAM_STORE !== 'undefined') ? TEAM_STORE.mode : '';
  const txt = (typeof teamStoreLabel === 'function') ? teamStoreLabel() : '';
  if (typeof TEAM_STORE !== "undefined" && TEAM_STORE.lastSync && TEAM_STORE.lastSync.ok) {
    el.textContent = txt + " · 已同步";
    el.title = "上次同步 " + new Date(TEAM_STORE.lastSync.at).toLocaleTimeString() + "（" + TEAM_STORE.lastSync.count + " 支配队）";
  } else if (typeof TEAM_STORE !== "undefined" && TEAM_STORE.lastSync && !TEAM_STORE.lastSync.ok) {
    el.textContent = txt + " · 未配置令牌";
  } else {
    el.textContent = txt + " · 读取中…";
  }
  el.classList.toggle('store-status-local', mode === 'local');
  if (!(typeof TEAM_STORE !== "undefined" && TEAM_STORE.lastSync)) el.title = (typeof TEAM_STORE !== 'undefined' && TEAM_STORE.lastError) ? TEAM_STORE.lastError : '数据文件：assets/data/preset-teams.json';
  const cfgReady = (typeof ghConfigured === 'function') && ghConfigured();
  // 仓库设置入口：线上编辑时用
  let repoBtn = document.getElementById('repoCfgBtn');
  if (!repoBtn) {
    repoBtn = document.createElement('button');
    repoBtn.id = 'repoCfgBtn';
    repoBtn.className = 'admin-btn';
    repoBtn.textContent = '仓库设置';
    repoBtn.addEventListener('click', () => openRepoConfig());
    host.insertBefore(repoBtn, el.nextSibling);
  }
  // 已配仓库时，给一个「从仓库同步」的入口（把线上那份拉回本地文件）
  let syncBtn = document.getElementById('repoSyncBtn');
  if (cfgReady && !syncBtn) {
    syncBtn = document.createElement('button');
    syncBtn.id = 'repoSyncBtn';
    syncBtn.className = 'admin-btn';
    syncBtn.textContent = '从仓库同步';
    syncBtn.title = '把仓库里的 preset-teams.json 拉下来覆盖本地文件';
    syncBtn.addEventListener('click', () => syncFromRepo());
    host.insertBefore(syncBtn, el.nextSibling);
  }
  if (!cfgReady && syncBtn) syncBtn.remove();
  if (mode === 'local') {
    let btn = document.getElementById('importLocalBtn');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'importLocalBtn';
      btn.className = 'admin-btn';
      btn.textContent = '导入本地暂存';
      btn.addEventListener('click', () => pullLocalBackup());
      host.insertBefore(btn, el.nextSibling);
    }
  }
}

// 本机未发布的配队（卡片渲染和提示条都会用到）
// 线上配队版本轮询：60 秒检查一次，有更新就刷新列表
// 线上配队版本轮询：60 秒检查一次，有更新就自动刷新列表
function startTeamPoll() {
  if (typeof setInterval !== 'function') return;   // 预渲染等无定时器环境直接跳过
  if (window.__teamPollTimer) { clearInterval(window.__teamPollTimer); window.__teamPollTimer = 0; }
  let lastAt = (typeof DATA !== "undefined" && DATA.presetTeamsUpdatedAt) || "";
  window.__teamPollTimer = setInterval(async () => {
    if (document.hidden) return;
    try {
      const r = await fetch("assets/data/preset-teams.json", { cache: "no-cache" });   // 协商缓存：没变就是 304，不再每分钟重下整份 126KB
      if (!r.ok) return;
      const j = await r.json();
      const at = (j && j.updatedAt) || "";
      if (!at || at === lastAt) return;
      lastAt = at;
      DATA.presetTeams = (j.teams || []);
      DATA.presetTeamsUpdatedAt = at;
      if (typeof showToast === "function") showToast("检测到配队已更新，列表已刷新");
      const pg = document.body && document.body.dataset ? document.body.dataset.page : "";
      try {
        if (pg === "teams" && typeof renderTeams === "function") renderTeams();
        else if (pg === "home" && typeof renderHome === "function") renderHome();
      } catch (e) {}
    } catch (e) {}
  }, 60000);
}


let __pending = {};

function renderTeams() {

  const grid = document.getElementById('grid');
  const empty = document.getElementById('empty');
  const count = document.getElementById('count');
  const btn = document.getElementById('newTeamBtn');
  // 65 支预设队伍的完整重算快照入口（独立静态页，可按队伍/旅人搜索）
  if (count && !document.getElementById('allDpsReportLink')) {
    const reportLink = document.createElement('a');
    reportLink.id = 'allDpsReportLink';
    reportLink.href = 'dps-report.html';
    reportLink.textContent = '查看全部 65 支队伍重算结果 →';
    reportLink.style.cssText = 'display:inline-flex;align-items:center;gap:4px;margin:8px 0 2px;padding:7px 12px;border:1px solid var(--border);border-radius:999px;font-size:12.5px;font-weight:650;color:var(--accent);text-decoration:none;background:var(--card);transition:transform .16s ease,border-color .16s ease';
    reportLink.addEventListener('mouseenter', function () { reportLink.style.transform = 'translateY(-1px)'; reportLink.style.borderColor = 'var(--accent)'; });
    reportLink.addEventListener('mouseleave', function () { reportLink.style.transform = ''; reportLink.style.borderColor = 'var(--border)'; });
    count.insertAdjacentElement('afterend', reportLink);
  }

  // 本机改了但还没发布的配队（手机端看不到的就是这些）
  __pending = (function () {
    try { return (typeof readPending === 'function') ? readPending() : {}; } catch (e) { return {}; }
  })();
  if (typeof startTeamPoll === 'function') startTeamPoll();
  (function showPendingTip() {
    if (!grid || !grid.parentNode) return;
    const n = Object.keys(__pending).length;
    const admin = (typeof isAdmin === 'function') && isAdmin();
    if (!n && !admin) return;   // 普通访客不显示
    let tip = document.getElementById('teamPendingTip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'teamPendingTip';
      tip.className = 'team-pending-tip';
      grid.parentNode.insertBefore(tip, grid);
    }
    tip.innerHTML = n
      ? '有 <b>' + n + '</b> 个配队只在本机改过（还没发布，手机端看不到）· 双击 <b>tools\\推送到线上.bat</b> 后两端就一致了'
      : '管理员视图：你看到的是<b>本机版本</b>；手机端看到的是<b>线上已发布版本</b>。改完配队后双击 <b>tools\\推送到线上.bat</b>，两端即同步。';
  })();

  // 按队伍标签筛选（元素 / 流派 / 强度 / 适用场合）
  const filterState = { element: 'all', style: 'all', power: 'all', scene: 'all' };
  // 每行把所有可选情况都列出来（和编辑页的选项一致）
  const FILTER_DEFS = [
    { key: 'element', label: '元素', get: t => (t.tags || {}).element || '', opts: Object.entries(ELEMENTS).map(([k, o]) => ({ value: o.name, label: o.name, cls: 'el-' + k, html: elIcon(k), title: o.name + '元素' })) },
    { key: 'style', label: '流派', get: t => (t.tags || {}).style || '', opts: STYLE_OPTIONS },
    { key: 'power', label: '强度', get: t => normPower((t.tags || {}).power), opts: POWER_OPTIONS },
    { key: 'scene', label: '适用场合', get: t => teamScenes(t)[0] || '', opts: TEAM_SCENES },
  ];
  // 从首页点「水队」之类跳过来时，自动套用元素筛选（其它条件保持全部）
  (function applyUrlElement() {
    let raw = '';
    try { raw = (typeof getUrlParam === 'function' ? getUrlParam('el') : '') || ''; } catch (e) { raw = ''; }
    const key = String(raw || '').trim();
    if (!key) return;
    const target = (ELEMENTS[key] || {}).name || key;   // water → 水
    // 注意：元素选项现在是 {value,label,cls,html} 对象，要取 value 再比
    const elOpts = FILTER_DEFS[0].opts.map(o => (typeof o === 'string' ? o : o.value));
    if (elOpts.indexOf(target) >= 0) filterState.element = target;
  })();
  // 从详情页返回时恢复之前的筛选状态（优先于 URL 默认值）
  if (typeof vtReadListState === 'function') {
    const vtSaved = vtReadListState('teams');
    if (vtSaved && vtSaved.filters) {
      Object.keys(filterState).forEach(function (k) { if (vtSaved.filters[k] !== undefined) filterState[k] = vtSaved.filters[k]; });
    }
  }
  window.__vtTeamSaved = (typeof vtReadListState === 'function') ? vtReadListState('teams') : null;
  // 默认排序：强度 → 编辑时间（新的在前）→ 元素（水 火 风 土 光 暗）
  const EL_SORT_ORDER = ['water', 'fire', 'wind', 'earth', 'light', 'dark'];
  const elSortRank = t => {
    const i = EL_SORT_ORDER.indexOf((t.tags || {}).element || '');
    return i < 0 ? EL_SORT_ORDER.length : i;
  };
  // 排序用的「编辑时间」= 配队详情页右上角那个日期（tags 里的 date 字段）
  const timeOf = t => {
    const d = t && t.date;
    if (d) {
      const m = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/.exec(String(d).trim());
      if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    }
    const v = t && t.updatedAt;
    if (typeof v === 'number') return v;
    const n = Date.parse(v || '');
    return isNaN(n) ? 0 : n;
  };
  const powRank = t => {
    const i = powerTierOf((t.tags || {}).power);
    return i < 0 ? POWER_ORDER.length : i;
  };
  function allTeams() {
    const mine = loadTeams();
    const recs = (typeof loadPresetTeams === 'function') ? loadPresetTeams() : (DATA.presetTeams || []);
    return recs.concat(mine).slice().sort((a, b) =>
      (powRank(a) - powRank(b)) ||
      (timeOf(b) - timeOf(a)) ||
      (elSortRank(a) - elSortRank(b))
    );
  }

  // ===== 搜索：旅人名称 / 预设码 =====
  const searchInput = document.getElementById('teamSearch');
  let searchQuery = '';
  if (window.__vtTeamSaved && window.__vtTeamSaved.q) {
    searchQuery = window.__vtTeamSaved.q;
    if (searchInput) searchInput.value = window.__vtTeamSaved.q;
  }
  window.__vtTeamSaved = null;
  window.__teamListState = { filterState: filterState, get searchQuery() { return searchQuery; } };
  const CODE_RE = /^[A-Za-z0-9+/=_-]{12,}$/;
  // 队伍里 3 名旅人的名字
  function charNamesOf(t) {
    return [0, 1, 2].map(i => (t.chars && t.chars[i]) ? getCharById(t.chars[i]) : null)
      .filter(Boolean).map(c => c.name);
  }
  // 取预设码：优先用已存的，没有就现算一个
  function presetCodeOf(t) {
    if (t.presetCode) return String(t.presetCode).trim();
    try {
      const r = (typeof teamToPresetCode === 'function') ? teamToPresetCode(t) : null;
      return (r && r.code) ? r.code : '';
    } catch (e) { return ''; }
  }
  const normCode = s => String(s || '').replace(/\s+/g, '');
  // 先确认它真是一串能解开的预设码，避免把英文队名误当成码
  function looksLikeCode(q) {
    if (!CODE_RE.test(q)) return false;
    try {
      const r = (typeof unpackPreset === 'function') ? unpackPreset(q) : null;
      if (!r) return false;
      return r.some(e => DATA.characters.some(c => c.sid === e.charId));
    } catch (e) { return false; }
  }
  function findTeamByCode(code) {
    const target = normCode(code);
    for (const t of allTeams()) {
      const c = normCode(presetCodeOf(t));
      if (c && c === target) return t;
    }
    return null;
  }
  // 名字搜索：旅人名 或 队伍名 命中即可
  function matchSearch(t, q) {
    const n = q.toLowerCase();
    if (charNamesOf(t).some(x => String(x).toLowerCase().indexOf(n) >= 0)) return true;
    return String(t.name || '').toLowerCase().indexOf(n) >= 0;
  }
  function showEmpty(text) {
    grid.style.display = 'none';
    if (!empty) return;
    empty.hidden = false;
    const txt = empty.querySelector('.empty-text');
    if (txt) txt.textContent = text;
  }
  function matchFilter(t) {
    return FILTER_DEFS.every(d => {
      if (filterState[d.key] === 'all') return true;
      if (filterState[d.key] === '__none') return !d.get(t);
      if (d.key === 'scene') return teamScenes(t).indexOf(filterState[d.key]) >= 0;
      return d.get(t) === filterState[d.key];
    });
  }
  function renderFilterBar(list) {
    const bar = document.getElementById('teamFilters');
    if (!bar) return;
    const rows = FILTER_DEFS.map(d => {
      const opts = d.opts.map(v => (typeof v === 'string') ? { value: v, label: v } : v);
      const chips = [{ value: 'all', label: '全部' }].concat(opts).map(o =>
        '<button type="button" class="chip' + (filterState[d.key] === o.value ? ' active' : '') + (o.cls ? ' ' + o.cls : '') + '" data-key="' + d.key + '" data-v="' + escapeHtml(o.value) + '"' + (o.title ? ' title="' + escapeHtml(o.title) + '"' : '') + '>' + (o.html || escapeHtml(o.label)) + '</button>'
      ).join('');
      return '<div class="filter-row"><span class="filter-label">' + d.label + '</span><div class="filter-chips">' + chips + '</div></div>';
    }).join('');
    bar.innerHTML = rows;
    bar.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
      filterState[c.dataset.key] = c.dataset.v;
      refresh();
    }));
  }

  function refresh() {
    const all = allTeams();
    renderFilterBar(all);
    const q = searchQuery.trim();
    const filtering = FILTER_DEFS.some(d => filterState[d.key] !== 'all');
    // 搜索和筛选同时生效（输入旅人名时会自动把元素切到该旅人的元素）
    const list = all.filter(t => matchFilter(t) && (!q || matchSearch(t, q)));
    if (count) count.textContent = list.length;
    if (!list.length) {
      showEmpty(q ? ('没有找到包含「' + q + '」的配队')
        : (filtering ? '没有符合筛选条件的配队' : '还没有配队方案，点「新建配队」开始'));
      return;
    }
    grid.style.display = '';
    empty.hidden = true;
    grid.innerHTML = list.map(t => t.isRecommended ? renderPresetTeamCard(t) : renderUserTeamCard(t)).join('');
    // 复制预设码：所有人可用（不受管理员身份限制）
    grid.querySelectorAll('.team-code-btn').forEach(b => b.addEventListener('click', ev => {
      ev.preventDefault(); ev.stopPropagation();
      const t = all.find(x => String(x.id) === String(b.dataset.id));
      if (!t) return;
      const code = presetCodeOf(t);
      if (!code) { b.textContent = '暂无预设码'; setTimeout(() => { b.textContent = '复制预设码'; }, 1600); return; }
      copyToClipboard(presetCharOnly(code), b);
    }));
    if (!(typeof isAdmin === 'function' && isAdmin())) return;
    grid.querySelectorAll('.team-del').forEach(b => b.addEventListener('click', ev => {
      ev.preventDefault(); ev.stopPropagation();
      const nm = b.dataset.name || '';
      if (confirm('确定删除「' + nm + '」吗？')) {
        deleteTeam(b.dataset.id);   // 立刻从内存移除并重绘，提交在后台进行
        refresh();
      }
    }));
  }
  // ===== 搜索：旅人名联想 + 自动切元素 =====
  const suggestBox = document.getElementById('teamSuggest');
  function charByExactName(name) {
    const s = String(name || '').trim();
    if (!s) return null;
    return (DATA.characters || []).find(c => c.name === s) || null;
  }
  // 搜索某位旅人时，元素筛选自动跳到该旅人的元素（用户之后还能自己改）
  function jumpElementFor(name) {
    const c = charByExactName(name);
    if (!c) return;
    const el = (ELEMENTS[c.element] || {}).name;
    if (el) filterState.element = el;
  }
  function renderSuggest() {
    if (!suggestBox) return;
    const q = (searchInput.value || '').trim();
    if (!q) { suggestBox.hidden = true; suggestBox.innerHTML = ''; return; }
    const hits = (DATA.characters || []).filter(c => String(c.name).indexOf(q) >= 0).slice(0, 8);
    if (!hits.length) { suggestBox.hidden = true; suggestBox.innerHTML = ''; return; }
    suggestBox.innerHTML = hits.map(c =>
      '<button type="button" class="ts-item" data-name="' + escapeHtml(c.name) + '">' +
        '<span class="ts-name">' + escapeHtml(c.name) + '</span>' +
        '<span class="ts-el" title="' + escapeHtml((ELEMENTS[c.element] || {}).name || '') + '元素">' + elIcon(c.element) + '</span>' +
      '</button>'
    ).join('');
    suggestBox.hidden = false;
    suggestBox.querySelectorAll('.ts-item').forEach(b => b.addEventListener('mousedown', ev => {
      ev.preventDefault();
      searchInput.value = b.dataset.name;
      searchQuery = b.dataset.name;
      jumpElementFor(b.dataset.name);
      suggestBox.hidden = true;
      refresh();
    }));
  }
  if (searchInput) {
    const applySearch = () => {
      const v = searchInput.value || '';
      searchQuery = v;
      jumpElementFor(v);
      renderSuggest();
      refresh();
    };
    searchInput.addEventListener('input', applySearch);
    searchInput.addEventListener('search', applySearch);   // 点输入框里的小叉
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Escape') { suggestBox && (suggestBox.hidden = true); return; }
      if (e.key === 'Enter') { suggestBox && (suggestBox.hidden = true); applySearch(); }
    });
    searchInput.addEventListener('focus', () => { if ((searchInput.value || '').trim()) renderSuggest(); });
    searchInput.addEventListener('blur', () => { setTimeout(() => { if (suggestBox) suggestBox.hidden = true; }, 150); });
  }
  if (btn) {
    if (typeof isAdmin === 'function' && !isAdmin()) btn.style.display = 'none';
    btn.addEventListener('click', async () => {
    const t = await createTeam();
    // 必须等提交落盘再跳转：新页面会重新从数据源加载，否则读到的还是旧数据（会显示找不到该配队）
    setStatus('正在创建…');
    await waitPendingWrites();
    location.href = 'team.html?id=' + t.id;
  });
  }
  refresh();
}

function renderUserTeamCard(t) {
  const chars = [0,1,2].map(i => (t.chars && t.chars[i]) ? getCharById(t.chars[i]) : null);
  const mains = [0,1,2].map(i => (t.mainPatterns && t.mainPatterns[i]) ? getPatternById(t.mainPatterns[i]) : null);
  const subs = [0,1,2].map(i => (t.subPatterns && t.subPatterns[i]) ? getPatternById(t.subPatterns[i]) : null);
  const charSlots = chars.map(c => c
    ? '<span class="ut-char" title="' + escapeHtml(c.name) + '">' + renderPortrait(c, 'ut-char-img') + '</span>'
    : '<span class="ut-char ut-empty">+</span>').join('');
  const patSlots = (arr, cls) => arr.map(p => p
    ? '<span class="ut-pat ' + cls + '">' + (p.portrait ? '<img loading="lazy" decoding="async" src="' + escapeHtml(p.portrait) + '" alt="">' : '') + '</span>'
    : '<span class="ut-pat ut-empty ' + cls + '"></span>').join('');
  const filled = chars.filter(Boolean).length;
  const potTotal = (t.pots || []).reduce((sum, p) => {
    if (!p) return sum;
    return sum + Object.values(p).reduce((s, v) => s + (Array.isArray(v) ? v.length : (typeof v === 'number' ? v : 0)), 0);
  }, 0);
  const tg = t.tags || {};
  const tagChips = [
    tg.element ? '<span class="ut-tag ut-tag-el" title="' + escapeHtml(tg.element) + '元素">' + elIcon(elKeyByName(tg.element)) + '</span>' : '',
    tg.style ? '<span class="ut-tag">流派 · ' + escapeHtml(tg.style) + '</span>' : '',
    normPower(tg.power) ? '<span class="ut-tag ut-tag-pow">强度 · ' + escapeHtml(normPower(tg.power)) + '</span>' : '',
    teamScenes(t).length ? '<span class="ut-tag ut-tag-scene">适用 · ' + escapeHtml(teamScenes(t).join(' / ')) + '</span>' : '',
  ].filter(Boolean).join('');
  return `
    <div class="team-card user-team${(__pending && __pending[t.id]) ? ' is-pending' : ''}">
      <a class="ut-link" href="team.html?id=${t.id}">
        <div class="team-card-head">
          <span class="team-card-name">${escapeHtml(t.name || '未命名配队')}</span>
          <span class="tier-badge tier-none">${filled}/3</span>
        </div>
        <div class="ut-chars">${charSlots}</div>
        <div class="ut-pats">
          <div class="ut-pat-row">${patSlots(mains, 'main')}</div>
          <div class="ut-pat-row">${patSlots(subs, 'sub')}</div>
        </div>
        <div class="ut-pot-total">潜能总等级 <b>${potTotal}</b></div>
        ${tagChips ? '<div class="ut-tags">' + tagChips + '</div>' : ''}
        ${t.presetCode ? '<div class="ut-code">✓ 已设置预设码</div>' : '<div class="ut-code ut-code-empty">未设置预设码</div>'}
      </a>
      <div class="ut-actions">${(typeof isAdmin === 'function' && isAdmin())
        ? '<a class="team-edit-btn" href="team.html?id=' + t.id + '&edit=1">编辑</a>'
          + '<button class="team-del" data-id="' + t.id + '" data-name="' + escapeHtml(t.name || '') + '"' + (t.isRecommended ? ' data-preset="1"' : '') + '>删除</button>'
        : '<a class="team-edit-btn" href="team.html?id=' + t.id + '">查看</a>'}<button class="team-code-btn" data-id="${t.id}" data-label="复制预设码">复制预设码</button></div>
    </div>
  `;
}

// ============ 配队详情 / 编辑 ============
// 潜能数据兼容（旧结构 {流派:[名]} -> 新结构 {名:等级}）
function normPots(sel, char) {
  const out = {};
  if (!sel || !char) return out;
  Object.entries(sel).forEach(([k, v]) => {
    if (Array.isArray(v)) {
      v.forEach(name => {
        const p = (char.potentials || []).find(x => x.name === name);
        if (p) out[name] = (p.flow && p.flow.indexOf('核心') >= 0) ? 1 : 6;
      });
    } else if (typeof v === 'number') {
      out[k] = v;
    }
  });
  return out;
}

// 潜能稀有度 → CSS 类名（核心=粉 / 彩=紫 / 金=金），旧数据没有 rarity 字段时按 type 推断
function potRarity(p) {
  if (!p) return 'common';
  if (p.rarity) return p.rarity;
  if (p.type === '核心潜能' || (p.flow && p.flow.indexOf('核心') >= 0)) return 'core';
  if (p.type === '彩潜能') return 'rare';
  return 'common';
}
function potRarityCls(p) { return 'rar-' + potRarity(p); }
// 稀有度角标（彩/金潜能有：Round 圆 / Diamond 菱形 / Triangle 三角）
function potCornerHtml(p) {
  const c = p && p.corner;
  if (!c) return '';
  const cls = { Round: 'round', Diamond: 'diamond', Triangle: 'triangle' }[c];
  return cls ? '<i class="pot-corner corner-' + cls + '"></i>' : '';
}

function elKeyByName(name) {
  for (const k of Object.keys(ELEMENTS)) if (ELEMENTS[k].name === name) return k;
  return 'none';
}

// 队伍标签的通用下拉框逻辑（元素 / 流派 / 强度 共用）
function bindTagDropdown(root, ddId, onPick) {
  const dd = root.querySelector('#' + ddId);
  if (!dd) return;
  const btn = dd.querySelector('.dd-btn');
  const menu = dd.querySelector('.dd-menu');
  if (!btn || !menu) return;
  btn.addEventListener('click', e => {
    e.stopPropagation();
    root.querySelectorAll('.tag-edit .dd').forEach(o => { if (o !== dd) o.classList.remove('open'); });
    dd.classList.toggle('open');
  });
  menu.querySelectorAll('.dd-opt').forEach(opt => {
    opt.addEventListener('click', e => {
      e.stopPropagation();
      dd.classList.remove('open');
      onPick(opt.getAttribute('data-v') || '');
    });
  });
}

function renderTeam() {
  const id = getUrlParam('id');
  const root = document.getElementById('content');
  if (!getTeamAny(id)) { root.innerHTML = notFound('未找到该配队', 'teams.html', '返回配队方案'); return; }
  let echartsPromise = null;
  function ensureEchartsLoaded() {
    if (typeof echarts !== 'undefined') return Promise.resolve();
    if (!echartsPromise) {
      echartsPromise = new Promise(function (resolve, reject) {
        const s = document.createElement('script');
        s.src = 'assets/js/echarts.min.js';
        s.onload = resolve;
        s.onerror = function () { echartsPromise = null; reject(new Error('echarts load failed')); };
        document.head.appendChild(s);
      });
    }
    return echartsPromise;
  }
  function mountTeamDpsLazily() {
    const box = document.getElementById('teamDps');
    if (!box) return;
    if (box.dataset.dpsLoading === '1') return;
    box.dataset.dpsLoading = '1';
    const preview = (DATA.teamDpsSummary && DATA.teamDpsSummary.teams && DATA.teamDpsSummary.teams[id]) || null;
    const fmtPreview = function (n) {
      n = Number(n) || 0;
      if (Math.abs(n) >= 1e8) return (n / 1e8).toFixed(2) + ' 亿';
      if (Math.abs(n) >= 1e4) return (n / 1e4).toFixed(1) + ' 万';
      return Math.round(n).toLocaleString('zh-CN');
    };
    if (preview) {
      box.innerHTML = '<h2 class="section-title">DPS 参考推算<span class="section-hint">先显示默认参数预计算值 · 正在后台加载可交互计算器</span></h2>' +
        '<div class="dps-cards"><div class="dps-card dps-main"><span>综合参考 DPS（预估）</span><b>' + fmtPreview(preview.dps) + '</b></div><div class="dps-card"><span>1 分钟参考伤害</span><b>' + fmtPreview(preview.dmg60) + '</b></div><div class="dps-card"><span>3 分钟参考伤害</span><b>' + fmtPreview(preview.dmg180) + '</b></div></div>' +
        '<p class="dps-note" style="margin:0">以上为默认参数预估值（倍率推算 × 社区评价校准，仅供参考，实际以游戏为准）。可交互参数、分角色明细与图表正在后台加载，不会阻塞配队内容。</p>';
    } else {
      box.innerHTML = '<p class="dps-note" style="margin:0">正在后台加载伤害计算数据，配队内容已可正常浏览…</p>';
    }
    // 数据与 ECharts 并行下载；DPS 数据先到就先挂载可交互计算器，ECharts 稍后到再补图表，不再让图表库阻塞 DPS 显示。
    const chartsPromise = ensureEchartsLoaded();
    loadDpsData().then(function () {
      delete box.dataset.dpsLoading;
      if (!document.body.contains(box)) return;
      try { DpsCalc.mount(box, id); } catch (e) { box.innerHTML = '<p class="dps-note">DPS 参考数据已加载，但计算器初始化失败；请刷新重试。</p>'; }
      chartsPromise.then(function () {
        if (!document.body.contains(box) || box.dataset.dpsLoading === '1') return;
        try { DpsCalc.mount(box, id); } catch (e) {}
      }).catch(function () {});
    }).catch(function () {
      delete box.dataset.dpsLoading;
      if (preview) box.insertAdjacentHTML('beforeend', '<p class="dps-note" style="margin:8px 0 0">以上预计算参考值仍可查看；完整计算器数据加载失败（网络波动），配队详情不受影响，刷新页面即可重试。</p>');
      else box.innerHTML = '<p class="dps-note">DPS 参考数据加载失败，可能是网络波动；配队详情不受影响，刷新页面即可重试。</p>';
    });
  }

  function render() {
    const __sy = (typeof window !== 'undefined' && window.scrollY) || 0;   // 重绘前记下滚动位置
    const isEdit = getUrlParam('edit') === '1' && (typeof isAdmin === 'function' && isAdmin());
    const t = getTeamAny(id);
    const isPreset = !isOwnTeam(id);
    const isEditedPreset = false;   // 现在改动直接写进 json，不再有本地覆盖层
    document.title = (t.name || '配队') + ' - 星塔旅人配队一览';
    const chars = [0,1,2].map(i => (t.chars && t.chars[i]) ? getCharById(t.chars[i]) : null);
    const mains = [0,1,2].map(i => (t.mainPatterns && t.mainPatterns[i]) ? getPatternById(t.mainPatterns[i]) : null);
    const subs = [0,1,2].map(i => (t.subPatterns && t.subPatterns[i]) ? getPatternById(t.subPatterns[i]) : null);
    const mainBk = [0,1,2,3,4].map(i => (t.mainBackup && t.mainBackup[i]) ? getPatternById(t.mainBackup[i]) : null);
    const subBk = [0,1,2,3,4].map(i => (t.subBackup && t.subBackup[i]) ? getPatternById(t.subBackup[i]) : null);
    const rawPots = t.pots || [{}, {}, {}];
    const potsArr = [0,1,2].map(i => normPots(rawPots[i], chars[i]));
    const tg = t.tags || {};
    const scenes = teamScenes(t);

    const charRow = (c, i) => {
      const sel = potsArr[i] || {};
      const keys = Object.keys(sel);
      const potIcons = keys.map(name => {
        const p = c ? (c.potentials || []).find(x => x.name === name) : null;
        const lv = sel[name];
        const isCore = !!(p && p.flow && p.flow.indexOf('核心') >= 0);
        const inner = '<span class="bpot-icon ' + potRarityCls(p) + '">' + (p && p.icon ? '<img class="bpot-img" src="' + escapeHtml(p.icon) + '" alt="" loading="lazy">' : '<span class="bpot-ph"><span class="ci ci-note"></span></span>') + potCornerHtml(p) + '<i class="bpot-lv">' + lv + '</i></span>' + '<span class="bpot-name">' + escapeHtml(name) + '</span>';
        return isEdit
          ? '<button class="bpot" data-idx="' + i + '" data-name="' + escapeHtml(name) + '"' + (isCore ? ' data-core="1"' : '') + ' title="点击调整等级">' + inner + '</button>'
          : '<span class="bpot">' + inner + '</span>';
      }).join('');
      return `
        <div class="build-row">
          <div class="build-char${isEdit ? ' editable' : ''}" data-idx="${i}"${isEdit ? ' title="点击更换旅人"' : ''}>
            ${c ? '<span class="bc-avatar">' + renderPortrait(c, 'bc-img') + '<i class="bc-pot-count">' + keys.length + '</i></span>' + '<div class="bc-name">' + escapeHtml(c.name) + '</div><div class="bc-sub">' + escapeHtml(roleName(c.role || 'balanced')) + '</div>'
                : '<div class="es-empty">＋<br>选择旅人</div>'}
          </div>
          <div class="build-pots">
            ${c ? potIcons : ''}
            ${(c && isEdit) ? '<button class="bpot-add" data-idx="' + i + '" title="编配潜能">＋</button>' : ''}
            ${(c && isEdit && !keys.length) ? '<span class="pots-hint">点 ＋ 编配该旅人的潜能</span>' : ''}
          </div>
        </div>`;
    };

    const patSlot = (p, i, kind) => `
      <div class="edit-slot${isEdit ? ' editable' : ''}" data-kind="${kind}" data-idx="${i}">
        ${p ? (p.portrait ? '<img loading="lazy" decoding="async" class="es-img es-img-pat" src="' + escapeHtml(p.portrait) + '" alt="">' : '') + '<div class="es-name">' + escapeHtml(p.name) + '</div>'
            : '<div class="es-empty">＋ 选择秘纹</div>'}
      </div>`;

    const backupRow = (arr, kind) => `
      <div class="backup-list">
        ${arr.map((p, i) => `
          <div class="edit-slot backup-slot${isEdit ? ' editable' : ''}${p ? ' filled' : ' backup-empty'}" data-kind="${kind}" data-idx="${i}">
            ${p ? (isEdit ? '<i class="es-del" title="删除这个备选">✕</i>' : '') + (p.portrait ? '<img loading="lazy" decoding="async" class="es-img es-img-pat" src="' + escapeHtml(p.portrait) + '" alt="">' : '') + '<div class="es-name">' + escapeHtml(p.name) + '</div>'
                : '<div class="es-empty">备选</div>'}
          </div>`).join('')}
      </div>`;

    const tagText = [
      tg.element ? '<span class="ut-tag ut-tag-el" title="' + escapeHtml(tg.element) + '元素">' + elIcon(elKeyByName(tg.element)) + '</span>' : '',
      tg.style ? '<span class="ut-tag">流派 · ' + escapeHtml(tg.style) + '</span>' : '',
      normPower(tg.power) ? '<span class="ut-tag ut-tag-pow">强度 · ' + escapeHtml(normPower(tg.power)) + '</span>' : '',
      teamScenes(t).length ? '<span class="ut-tag ut-tag-scene">适用 · ' + escapeHtml(teamScenes(t).join(' / ')) + '</span>' : '',
    ].filter(Boolean).join('');

    const tagEditor = (function () {
      var elBtns = '<button type="button" class="tag-pick' + (tg.element ? '' : ' on') + '" data-v="">未设置</button>' + Object.entries(ELEMENTS).map(function (en) { var k = en[0], o = en[1]; return '<button type="button" class="tag-pick el-' + k + (tg.element === o.name ? ' on' : '') + '" data-v="' + escapeHtml(o.name) + '">' + elIcon(k) + '<span>' + escapeHtml(o.name) + '</span></button>'; }).join('');
      var styleBtns = '<button type="button" class="tag-pick' + (tg.style ? '' : ' on') + '" data-v="">未设置</button>' + STYLE_OPTIONS.map(function (o) { return '<button type="button" class="tag-pick' + (tg.style === o ? ' on' : '') + '" data-v="' + escapeHtml(o) + '">' + styleIcon(o) + '<span>' + escapeHtml(o) + '</span></button>'; }).join('');
      var powerBtns = '<button type="button" class="tag-pick' + (normPower(tg.power) ? '' : ' on') + '" data-v="">未设置</button>' + POWER_OPTIONS.map(function (o) { return '<button type="button" class="tag-pick' + (normPower(tg.power) === o ? ' on' : '') + '" data-v="' + escapeHtml(o) + '">' + powerIcon(o) + '<span>' + escapeHtml(o) + '</span></button>'; }).join('');
      var sceneBtns = TEAM_SCENES.map(function (o) { return '<button type="button" class="tag-pick' + (scenes.indexOf(o) >= 0 ? ' on' : '') + '" data-v="' + escapeHtml(o) + '"><span>' + escapeHtml(o) + '</span></button>'; }).join('');
      return '<div class="tag-edit">' +
        '<div class="tag-item"><label>元素</label><div class="tag-picks" id="tagElChips">' + elBtns + '</div></div>' +
        '<div class="tag-item"><label>流派</label><div class="tag-picks" id="tagStyleChips">' + styleBtns + '</div></div>' +
        '<div class="tag-item"><label>强度</label><div class="tag-picks" id="tagPowerChips">' + powerBtns + '</div></div>' +
        '<div class="tag-item"><label>适用场合</label><div class="tag-picks" id="tagSceneChips">' + sceneBtns + '</div></div>' +
      '</div>';
    })();

    // 原攻略来源（仅编辑态显示，可选）
    const sourceEditor = !isEdit ? '' : (
      '<section class="section">' +
        '<h2 class="section-title">原攻略链接 <em class="section-hint">（可选）</em></h2>' +
        '<div class="source-edit">' +
          '<label class="source-field"><span>原攻略链接</span><input id="sourceUrlInput" class="source-input" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://..." value="' + escapeHtml(t.sourceUrl || '') + '"></label>' +
          '<p class="source-hint">可选。填写链接后，详情页「队伍简介」下方会出现「前往原攻略 ↗」按钮，点击直接打开原制作人的内容；不填则不显示按钮，填了想撤销就把链接清空。</p>' +
        '</div>' +
      '</section>'
    );

    root.innerHTML = `
      <a href="teams.html" class="back-link">← 返回配队方案</a>
      <div class="team-edit-head">
        ${isEdit
          ? '<input class="team-name-input" id="teamName" value="' + escapeHtml(t.name || '') + '" placeholder="配队名称">'
          : '<h1 class="team-title">' + escapeHtml(t.name || '未命名配队') + '</h1>'}
        ${isEdit
          ? '<button class="btn" id="saveBtn">保存</button><button class="btn-secondary" id="cancelEditBtn">取消编辑</button>'
          : ((typeof isAdmin === 'function' && isAdmin()) ? '<a class="btn" href="team.html?id=' + id + '&edit=1">编辑</a>' : '')}
        ${(typeof isAdmin === 'function' && isAdmin()) ? '<button class="btn-secondary" id="dupBtn" title="复制一份这个配队（方便做变种/派生配队）">复制配队</button><button class="btn-secondary" id="delBtn">删除配队</button>' : ''}

      </div>
      <div class="team-date-line">${isEdit
        ? '<label class="team-date-edit">更新日期 <input id="teamDate" class="team-date-input" value="' + normTeamDate(t.date) + '" placeholder="2026/09/20" maxlength="10"></label>'
        : '<span class="team-date">' + normTeamDate(t.date) + '</span>'}</div>
      ${isEdit ? '<p class="local-edit-hint">改动会直接保存到 <b>assets/data/preset-teams.json</b>（' + teamStoreLabel() + '）</p>' : ''}
      <section class="section">
        <h2 class="section-title">预设码</h2>
        ${isEdit
          ? '<div class="preset-box"><input class="preset-input" id="presetInput" value="' + escapeHtml(presetCharOnly(t.presetCode || '')) + '" placeholder="粘贴游戏内预设码，或点右侧一键生成"><button class="copy-btn" id="presetImport">一键导入</button><button class="copy-btn" id="presetGen">一键生成</button></div>'
          : '<div class="preset-box"><input class="preset-input" id="presetInput" value="' + escapeHtml(presetCharOnly(t.presetCode || '')) + '" readonly placeholder="未设置预设码"><button class="copy-btn" id="presetCopy">复制</button></div>'}
      </section>
      <section class="section">
        <h2 class="section-title">队伍简介</h2>
        ${isEdit
          ? '<textarea class="team-desc-input" id="teamDesc" maxlength="1000" placeholder="介绍这个队伍的玩法、适用场景、操作要点等（最多 1000 字）">' + escapeHtml(t.description || '') + '</textarea><div class="desc-count"><span id="descCount">' + (t.description || '').length + '</span> / 1000</div>'
          : (t.description ? '<div class="team-desc-view">' + linkifyEscaped(t.description).replace(/\n/g, '<br>') + '</div>' : '<div class="team-desc-view empty">暂无简介</div>')}
        ${(!isEdit && sourceUrlOf(t)) ? '<div class="team-source-row">' + sourceBtnHtml(t) + '</div>' : ''}
      </section>
      ${!isEdit ? '<section class="section" id="teamDps"></section>' : ''}
      ${sourceEditor}
      <section class="section">
        <h2 class="section-title">上场旅人 &amp; 潜能</h2>
        <div class="build-list">${chars.map((c, i) => charRow(c, i)).join('')}</div>
      </section>
      <section class="section">
        <h2 class="section-title">主位秘纹</h2>
        <div class="slot-row">${mains.map((p, i) => patSlot(p, i, 'main')).join('')}</div>
        <div class="backup-title">主位备选秘纹 <em>（上限 5 个）</em></div>
        ${backupRow(mainBk, 'mainBk')}
      </section>
      <section class="section">
        <h2 class="section-title">辅位秘纹</h2>
        <div class="slot-row">${subs.map((p, i) => patSlot(p, i, 'sub')).join('')}</div>
        <div class="backup-title">辅位备选秘纹 <em>（上限 5 个）</em></div>
        ${backupRow(subBk, 'subBk')}
      </section>
      <section class="section">
        <h2 class="section-title">队伍标签</h2>
        ${isEdit ? tagEditor : (tagText ? '<div class="ut-tags">' + tagText + '</div>' : '<div class="team-desc-view empty">暂无标签</div>')}
      </section>
    `;

    // 读写当前配队：推荐配队的改动会自动落到本地覆盖层
    const cur = () => getTeamAny(id) || {};
    const save = patch => saveTeamEdit(id, patch);


    if (isEdit) {
      const descEl = document.getElementById('teamDesc');
      if (descEl) {
        descEl.addEventListener('input', () => { const c = document.getElementById('descCount'); if (c) c.textContent = descEl.value.length; });
        descEl.addEventListener('change', () => { save({ description: descEl.value }); });
      }
      // 标签：点一下直接生效并保存（单选用高亮 on，适用场合可多选）；只更新按钮高亮，不整页重绘
      function bindTagChips(groupId, apply) {
        const grp = document.getElementById(groupId);
        if (!grp) return;
        grp.addEventListener('click', function (ev) {
          const b = ev.target && ev.target.closest ? ev.target.closest('.tag-pick') : null;
          if (!b || (grp.contains && !grp.contains(b))) return;
          apply(b, grp);
        });
      }
      bindTagChips('tagElChips', function (b, grp) {
        const tgg = Object.assign({}, cur().tags || {}); tgg.element = b.dataset.v || '';
        save({ tags: tgg });
        grp.querySelectorAll('.tag-pick').forEach(function (x) { x.classList.toggle('on', x === b); });
      });
      bindTagChips('tagStyleChips', function (b, grp) {
        const tgg = Object.assign({}, cur().tags || {}); tgg.style = b.dataset.v || '';
        save({ tags: tgg });
        grp.querySelectorAll('.tag-pick').forEach(function (x) { x.classList.toggle('on', x === b); });
      });
      bindTagChips('tagPowerChips', function (b, grp) {
        const tgg = Object.assign({}, cur().tags || {}); tgg.power = b.dataset.v || '';
        save({ tags: tgg });
        grp.querySelectorAll('.tag-pick').forEach(function (x) { x.classList.toggle('on', x === b); });
      });
      bindTagChips('tagSceneChips', function (b, grp) {
        const tgg = Object.assign({}, cur().tags || {});
        const arr = (Array.isArray(tgg.scene) ? tgg.scene : []).filter(function (s) { return TEAM_SCENES.indexOf(s) >= 0; });
        const v = b.dataset.v || '';
        const i = arr.indexOf(v);
        if (i >= 0) arr.splice(i, 1); else arr.push(v);
        tgg.scene = arr;
        save({ tags: tgg });
        b.classList.toggle('on', arr.indexOf(v) >= 0);
      });
      const nameEl = document.getElementById('teamName');
      if (nameEl) nameEl.addEventListener('change', async () => {
        await save({ name: nameEl.value.trim() || '未命名配队' });
        showToast('队名已保存', 'ok');
      });
      // 原攻略链接（可选，只对填了链接的配队显示按钮）
      const sourceUrlEl = document.getElementById('sourceUrlInput');
      if (sourceUrlEl) sourceUrlEl.addEventListener('change', async () => {
        const v = normSourceUrl(sourceUrlEl.value);
        if (v === null) { showToast('链接格式不对，请填写 http(s):// 开头的网址', 'err'); return; }
        sourceUrlEl.value = v;
        await save({ sourceUrl: v });
        showToast(v ? '原攻略链接已保存' : '已清除原攻略链接', 'ok');
      });
      const presetEl = document.getElementById('presetInput');
      if (presetEl) {
        const c0 = presetEl.value;
        const c1 = presetCharOnly(c0);
        if (c0 && c1 !== c0) { try { presetEl.value = c1; save({ presetCode: c1 }); } catch (e) {} }
        presetEl.addEventListener('change', () => { save({ presetCode: presetEl.value.trim() }); });
      }
      const genBtn = document.getElementById('presetGen');
      if (genBtn) genBtn.addEventListener('click', () => {
        const r = teamToPresetCode(cur());
        if (!r.code || !/[^A]/.test(r.code.slice(6))) {
          alert('还生成不了：' + (r.missing.length ? r.missing.join('；') : '请先选好 3 名旅人'));
          return;
        }
        const outCode = presetCharOnly(r.code);
        presetEl.value = outCode;
        save({ presetCode: outCode });
        if (presetEl.select) { try { presetEl.select(); } catch (e) {} }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(outCode).then(
            () => setStatus('已生成预设码并复制到剪贴板' + (r.missing.length ? '（注意：' + r.missing.join('；') + '）' : '')),
            () => setStatus('已生成预设码' + (r.missing.length ? '（注意：' + r.missing.join('；') + '）' : ''))
          );
        } else {
          setStatus('已生成预设码' + (r.missing.length ? '（注意：' + r.missing.join('；') + '）' : ''));
        }
      });

      root.querySelectorAll('.build-char.editable').forEach(el => el.addEventListener('click', () => {
        const i = parseInt(el.dataset.idx, 10);
        const used = (cur().chars || []).filter((x, idx) => x && idx !== i);
        openPicker('选择旅人', DATA.characters,
          c => renderPortrait(c, 'pk-img') + '<span>' + escapeHtml(c.name) + '</span><em>' + elementName(c.element) + ' ' + roleName(c.role || 'balanced') + '</em>',
          c => {
            const arr = (cur().chars || [null, null, null]).slice(); arr[i] = c.id;
            const pots = (cur().pots || [{},{},{}]).slice(); pots[i] = {};
            save({ chars: arr, pots: pots }); render();
          }, { exclude: used });
      }));

      root.querySelectorAll('.bpot').forEach(el => el.addEventListener('click', ev => {
        ev.stopPropagation();
        const i = parseInt(el.dataset.idx, 10), name = el.dataset.name, isCore = el.dataset.core === '1';
        const curLv = normPots((cur().pots || [])[i], getCharById((cur().chars || [])[i]))[name] || 6;
        openLvPicker(name, curLv, isCore, lv => {
          const pots = (cur().pots || [{},{},{}]).map((x, idx) => idx === i ? normPots(x, getCharById((cur().chars || [])[idx])) : x);
          pots[i][name] = lv;
          save({ pots: pots });
          render();
        });
      }));

      root.querySelectorAll('.bpot-add').forEach(el => el.addEventListener('click', ev => {
        ev.stopPropagation();
        const i = parseInt(el.dataset.idx, 10);
        const c = getCharById((cur().chars || [])[i]);
        if (!c) return;
        openPotPicker(c, normPots((cur().pots || [])[i], c), i === 0, sel => {
          const pots = (cur().pots || [{},{},{}]).map((x, idx) => idx === i ? normPots(x, getCharById((cur().chars || [])[idx])) : x);
          pots[i] = sel;
          save({ pots: pots });
          render();
        });
      }));

      // 所有秘纹槽位（主位 / 主位备选 / 辅位 / 辅位备选）互斥：已放在别处的秘纹在弹窗里显示为已用
      const usedEverywhere = skip => {
        const out = [];
        ['mainPatterns', 'mainBackup', 'subPatterns', 'subBackup'].forEach(k => {
          (cur()[k] || []).forEach((x, idx) => {
            if (x && !(skip && skip.k === k && skip.i === idx)) out.push(x);
          });
        });
        return out;
      };
      const pickMain = (kind, key, i, max) => {
        const used = usedEverywhere({ k: key, i: i });
        const isBk = (key === 'mainBackup' || key === 'subBackup');
        openPicker(kind === 'main' || kind === 'mainBk' ? (kind === 'main' ? '选择主位秘纹' : '选择主位备选秘纹') : (kind === 'sub' ? '选择辅位秘纹' : '选择辅位备选秘纹'), DATA.patterns,
          p => (p.portrait ? '<img loading="lazy" decoding="async" class="pk-img pk-img-pat" src="' + escapeHtml(p.portrait) + '">' : '') + '<span>' + escapeHtml(p.name) + '</span><em>' + (p.funcs || []).join('/') + '</em>',
          list => {
            const arr = (cur()[key] || []).slice();
            const n = isBk ? 5 : 3;
            while (arr.length < n) arr.push(null);
            const picked = (list || []).map(p => p.id);
            for (let k = 0; k < n; k++) arr[k] = picked[k] || null;
            // 兜底：万一同组里出现重复，只保留第一个
            const seen = {};
            for (let k = 0; k < arr.length; k++) {
              if (!arr[k]) continue;
              if (seen[arr[k]]) arr[k] = null; else seen[arr[k]] = 1;
            }
            save({ [key]: arr }); render();
          },
          { exclude: used, multi: true, max: max });
      };
      root.querySelectorAll('.edit-slot.editable').forEach(el => el.addEventListener('click', ev => {
        const kind = el.dataset.kind, i = parseInt(el.dataset.idx, 10);
        const isBk = (kind === 'mainBk' || kind === 'subBk');
        // 点 ✕ = 删除这个秘纹（只清空槽位，不动秘纹数据）
        if (isBk && ev.target.closest('.es-del')) {
          ev.stopPropagation();
          const key = kind === 'mainBk' ? 'mainBackup' : 'subBackup';
          const arr = (cur()[key] || []).slice();
          arr[i] = null;
          save({ [key]: arr });
          render();
          return;
        }
        if (kind === 'main') pickMain('main', 'mainPatterns', i, 3);
        else if (kind === 'sub') pickMain('sub', 'subPatterns', i, 3);
        else if (kind === 'mainBk') pickMain('mainBk', 'mainBackup', i, 5);
        else if (kind === 'subBk') pickMain('subBk', 'subBackup', i, 5);
      }));

      const importBtn = document.getElementById('presetImport');
      if (importBtn) importBtn.addEventListener('click', () => {
        const code = document.getElementById('presetInput').value.trim();
        if (!code) { alert('请先粘贴预设码'); return; }
        const res = applyPreset(code, id);
        alert(res.msg);
        if (res.ok) render();
      });
      // 推荐配队：把本地改动写回 preset-teams.json（选过一次文件后就是一键覆盖）
      const saveBtn = document.getElementById('saveBtn');
      if (saveBtn) saveBtn.addEventListener('click', async () => {
        const patch = {};
        const ne = document.getElementById('teamName');
        if (ne) patch.name = ne.value.trim() || '未命名配队';
        const de = document.getElementById('teamDesc');
        if (de) patch.description = de.value;
        const dEl = document.getElementById('teamDate');
        if (dEl) patch.date = normTeamDate(dEl.value);
        saveBtn.disabled = true;
        saveBtn.textContent = '保存中…';
        try {
          await save(patch);                 // 等数据真的写进去
          await waitPendingWrites();         // 提交也要等，避免下一页读到旧数据
          showToast('已保存', 'ok');
          const sp = new URLSearchParams(location.search);
          sp.delete('edit');
          location.search = sp.toString();   // 回到队伍详情页
        } catch (e) {
          // 写入失败：按钮恢复，让用户可以重试（改动已存在本机，不会丢）
          saveBtn.disabled = false;
          saveBtn.textContent = '保存';
          showToast('保存失败：' + (e && e.message ? e.message : '未知错误'), 'err');
        }
      });
    } else {
      const copyBtn = document.getElementById('presetCopy');
      if (copyBtn) copyBtn.addEventListener('click', () => {
        const v = document.getElementById('presetInput').value;
        if (!v) { alert('未设置预设码'); return; }
        copyToClipboard(presetCharOnly(v));
      });
    }

    const cancelBtn = document.getElementById('cancelEditBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', () => {
      const sp = new URLSearchParams(location.search);
      sp.delete('edit');
      location.search = sp.toString();   // 退出编辑，回到详情页
    });

    const delBtn = document.getElementById('delBtn');
    if (delBtn) delBtn.addEventListener('click', () => {
      const nm = cur().name || '这个配队';
      if (confirm('确定删除「' + nm + '」吗？')) {
        deleteTeam(id);
        location.href = 'teams.html';   // 立刻返回列表，提交在后台进行
      }
    });

    const dupBtn = document.getElementById('dupBtn');
    if (dupBtn) dupBtn.addEventListener('click', async function () {
      const src = cur();
      if (!src) return;
      dupBtn.disabled = true;
      dupBtn.textContent = '复制中…';
      try {
        const t2 = await createTeam((src.name || '未命名配队') + '（副本）');
        const patch = {};
        ['date', 'presetCode', 'description', 'tags', 'chars', 'mainPatterns', 'mainBackup', 'subPatterns', 'subBackup', 'pots', 'sourceUrl'].forEach(function (k) {
          if (src[k] !== undefined) patch[k] = JSON.parse(JSON.stringify(src[k]));
        });
        patch.name = (src.name || '未命名配队') + '（副本）';
        patch.isRecommended = false;
        await saveTeamEdit(t2.id, patch);
        await waitPendingWrites();
        showToast('已复制，正在打开副本…', 'ok');
        window.location.href = 'team.html?id=' + t2.id + '&edit=1';
      } catch (e) {
        dupBtn.disabled = false;
        dupBtn.textContent = '复制配队';
        showToast('复制失败：' + (e && e.message ? e.message : '未知错误'), 'err');
      }
    });

    // 伤害期望计算器：首屏渲染后再懒加载 DPS 数据与 ECharts，避免阻塞配队详情。
    if (!isEdit && typeof DpsCalc !== 'undefined' && DpsCalc && typeof DpsCalc.mount === 'function') mountTeamDpsLazily();

    // 重绘后保持滚动位置（选完旅人/秘纹、换标签后不跳回顶部）
    if (__sy) { try { window.scrollTo(0, __sy); } catch (e) {} }
  }
  render();
}

function openPicker(title, items, html, onPick, opts) {
  opts = opts || {};
  const multi = !!opts.multi;
  const maxPick = opts.max || 3;
  const old = document.getElementById('pickerModal'); if (old) old.remove();
  const exclude = opts.exclude || [];
  const picked = [];
  const state = { element: 'all', rarity: 'all', q: '' };
  const modal = document.createElement('div');
  modal.id = 'pickerModal';
  modal.className = 'picker-modal';
  const elChips = Object.entries(ELEMENTS).map(([v]) => '<button class="chip" data-v="' + v + '">' + elIcon(v) + '</button>').join('') + '<button class="chip" data-v="none">' + elIcon('none') + '</button>';
  const starChips = [5,4,3].map(n => '<button class="chip" data-v="' + n + '">' + renderStars(n) + '</button>').join('');
  modal.innerHTML = `
    <div class="picker-panel">
      <div class="picker-head"><span>${escapeHtml(title)}${multi ? ' <em class="pick-multi-hint">（可多选，最多 ' + maxPick + ' 个）</em>' : ''}</span><button class="picker-close">✕</button></div>
      <div class="picker-filters">
        <div class="pf-row"><span class="pf-label">属性</span><div class="pf-chips" data-key="element"><button class="chip active" data-v="all">全部</button>${elChips}</div></div>
        <div class="pf-row"><span class="pf-label">星级</span><div class="pf-chips" data-key="rarity"><button class="chip active" data-v="all">全部</button>${starChips}</div></div>
      </div>
      <input class="picker-search" placeholder="搜索名称…">
      <div class="picker-list" id="pickerList"></div>
      ${multi ? '<div class="picker-foot"><span class="pick-count" id="pickCount">已选 0 / ' + maxPick + '</span><button class="btn" id="pickOk">确定</button></div>' : ''}
    </div>`;
  document.body.appendChild(modal);

  function renderList() {
    const list = items.filter(it => {
      if (state.element !== 'all' && (it.element || 'none') !== state.element) return false;
      if (state.rarity !== 'all' && it.rarity !== parseInt(state.rarity, 10)) return false;
      if (state.q) {
        const lab = ((it.name || '') + (it.nameEn || '')).toLowerCase();
        if (!lab.includes(state.q)) return false;
      }
      return true;
    });
    const listEl = document.getElementById('pickerList');
    listEl.innerHTML = list.map(it => {
      const used = exclude.indexOf(it.id) >= 0;
      const on = picked.indexOf(it.id) >= 0;
      return '<button class="picker-item' + (used ? ' used' : '') + (on ? ' picked' : '') + '" data-id="' + escapeHtml(it.id) + '"' + (used ? ' disabled' : '') + '>' + html(it) + (used ? '<em class="pk-used">已用</em>' : (on ? '<em class="pk-picked">✓</em>' : '')) + '</button>';
    }).join('') || '<div class="picker-empty">没有符合条件的项</div>';
    listEl.querySelectorAll('.picker-item:not(.used)').forEach(b => b.addEventListener('click', () => {
      const it = items.find(x => x.id === b.dataset.id);
      if (!it) return;
      if (multi) {
        const idx = picked.indexOf(it.id);
        if (idx >= 0) picked.splice(idx, 1);
        else {
          if (picked.length >= maxPick) { alert('最多选 ' + maxPick + ' 个'); return; }
          picked.push(it.id);
        }
        const pc = document.getElementById('pickCount');
        if (pc) pc.textContent = '已选 ' + picked.length + ' / ' + maxPick;
        renderList();
      } else { onPick(it); modal.remove(); }
    }));
  }
  modal.querySelectorAll('.pf-chips').forEach(row => row.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    row.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
    b.classList.add('active');
    state[row.dataset.key] = b.dataset.v;
    renderList();
  }));
  modal.querySelector('.picker-search').addEventListener('input', e => { state.q = e.target.value.trim().toLowerCase(); renderList(); });
  modal.querySelector('.picker-close').addEventListener('click', () => modal.remove());
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  const okBtn = document.getElementById('pickOk');
  if (okBtn) okBtn.addEventListener('click', () => {
    if (!picked.length) { alert('请至少选择 1 个'); return; }
    onPick(picked.map(id => items.find(x => x.id === id)).filter(Boolean));
    modal.remove();
  });
  renderList();
}

// ============ 潜能等级选择 ============
function openLvPicker(name, cur, isCore, onPick) {
  const old = document.getElementById('lvModal'); if (old) old.remove();
  const modal = document.createElement('div');
  modal.id = 'lvModal';
  modal.className = 'picker-modal';
  const btns = isCore
    ? '<button class="lv-btn on" data-lv="1">1</button>'
    : [1,2,3,4,5,6].map(n => '<button class="lv-btn' + (n === cur ? ' on' : '') + '" data-lv="' + n + '">' + n + '</button>').join('');
  modal.innerHTML = '<div class="lv-panel">' +
    '<div class="lv-title">' + escapeHtml(name) + '</div>' +
    '<div class="lv-hint">' + (isCore ? '核心潜能固定 1 级' : '选择潜能等级') + '</div>' +
    '<div class="lv-grid">' + btns + '</div>' +
    '<button class="btn-secondary" id="lvClose">关闭</button></div>';
  document.body.appendChild(modal);
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  modal.querySelector('#lvClose').addEventListener('click', () => modal.remove());
  modal.querySelectorAll('.lv-btn').forEach(b => b.addEventListener('click', () => { onPick(parseInt(b.dataset.lv, 10)); modal.remove(); }));
}

function openPotPicker(char, selected, isFront, onSave) {
  const old = document.getElementById('potModal'); if (old) old.remove();
  const CORE = ['前排核心', '后排核心'];
  const flowOrder = isFront ? ['前排核心', '前排特有', '通用'] : ['后排核心', '后排特有', '通用'];
  const isCoreFlow = f => CORE.indexOf(f) >= 0;
  const sel = Object.assign({}, selected || {});
  const allPots = char.potentials || [];
  const isCoreName = n => { const p = allPots.find(x => x.name === n); return p && isCoreFlow(p.flow); };
  const coreCount = () => Object.keys(sel).filter(isCoreName).length;
  let savedScroll = 0;

  function buildBody() {
    return flowOrder.map(f => {
      const items = allPots.filter(p => p.flow === f);
      if (!items.length) return '';
      const core = isCoreFlow(f);
      const cells = items.map(p => {
        const on = sel[p.name] != null;
        const lv = sel[p.name];
        let lvCtl = '';
        if (on) {
          lvCtl = core
            ? '<span class="pot-lv-fixed">固定 1 级</span>'
            : '<select class="pot-lv-select" data-name="' + escapeHtml(p.name) + '">' + [1,2,3,4,5,6].map(n => '<option value="' + n + '"' + (n === lv ? ' selected' : '') + '>' + n + ' 级</option>').join('') + '</select>';
        }
        return '<div class="pot-cell' + (on ? ' on' : '') + '" data-flow="' + escapeHtml(f) + '" data-name="' + escapeHtml(p.name) + '">' +
          '<span class="pot-cell-icon ' + potRarityCls(p) + '">' + (p.icon ? '<img class="pot-cell-img" src="' + escapeHtml(p.icon) + '" alt="" loading="lazy">' : '<span class="pot-cell-ph"><span class="ci ci-note"></span></span>') + (on ? '<i class="pot-cell-badge">' + lv + '</i>' : '') + '</span>' +
          '<span class="pot-cell-name">' + escapeHtml(p.name) + '</span>' + lvCtl + '</div>';
      }).join('');
      return '<div class="pot-group"><div class="pot-group-title">' + escapeHtml(f) + ' <em class="core-hint">' + (core ? '(限选 2 · 固定 1 级)' : '(可选 1-6 级)') + '</em></div><div class="pot-grid2">' + cells + '</div></div>';
    }).join('');
  }

  const modal = document.createElement('div');
  modal.id = 'potModal';
  modal.className = 'picker-modal';
  modal.innerHTML = '<div class="picker-panel">' +
    '<div class="picker-head"><span>' + escapeHtml(char.name) + ' · 潜能编配（' + (isFront ? '前排' : '后排') + '）</span><button class="picker-close">✕</button></div>' +
    '<div class="pot-body" id="potBody">' + buildBody() + '</div>' +
    '<div class="pot-foot"><span class="pot-hint">' + (isFront ? '前排角色可选：前排核心 / 前排特有 / 通用' : '后排角色可选：后排核心 / 后排特有 / 通用') + '；核心限选 2 个且固定 1 级，其余可调 1-6 级</span><button class="btn" id="potSave">确定</button></div>' +
    '</div>';
  document.body.appendChild(modal);

  function bindBody() {
    const bodyEl = document.getElementById('potBody');
    bodyEl.querySelectorAll('.pot-cell').forEach(cell => cell.addEventListener('click', ev => {
      if (ev.target.closest('.pot-lv-select')) return;
      const f = cell.dataset.flow, name = cell.dataset.name;
      if (sel[name] != null) delete sel[name];
      else {
        const core = isCoreFlow(f);
        if (core && coreCount() >= 2) { alert('核心潜能最多选 2 个'); return; }
        sel[name] = core ? 1 : 6;
      }
      savedScroll = bodyEl.scrollTop;
      bodyEl.innerHTML = buildBody();
      bindBody();
      bodyEl.scrollTop = savedScroll;
    }));
    bodyEl.querySelectorAll('.pot-lv-select').forEach(sl => {
      sl.addEventListener('click', ev => ev.stopPropagation());
      sl.addEventListener('change', () => { sel[sl.dataset.name] = parseInt(sl.value, 10); });
    });
  }
  bindBody();
  modal.querySelector('.picker-close').addEventListener('click', () => modal.remove());
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
  modal.querySelector('#potSave').addEventListener('click', () => { onSave(sel); modal.remove(); });
}

// 预设码精简：游戏码 = 旅人+潜能（前 27 字节=3 个旅人 id + 潜能位域）+ 秘纹段（0xb7 + 6 个 4 字节秘纹 id + 0）。只保留前 27 字节。
function presetCharOnly(code) {
  try {
    const s = String(code || '').replace(/\s+/g, '');
    let b64 = s.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
    while (b64.length % 4 !== 0) b64 += '=';
    const raw = atob(b64);
    if (raw.length <= 27) return s;
    let out = '';
    for (let i = 0; i < 27; i++) out += raw.charAt(i);
    return btoa(out);
  } catch (e) { return String(code || ''); }
}
// ============ 预设码：解包 / 生成 ============
// 生成：把当前配队（3 名旅人 + 已选潜能及等级）编码成游戏内可用的预设码。
// 位布局与 unpackPreset 严格对应，已用 23 个真实游戏预设码做过往返验证。
function packPreset(entries) {
  const bits = [];
  const w = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  entries.forEach(e => w((e.charId || 0) >>> 0, 32));
  const packP = (sel, ids, special) => {
    for (const id of (ids || [])) {
      if (special) { w(sel[id] != null ? 1 : 0, 1); }
      else {
        let lv = sel[id] != null ? (parseInt(sel[id], 10) || 1) : 0;
        if (lv > 7) lv = 7;
        w(lv, 3);
      }
    }
  };
  entries.forEach((e, k) => {
    const cfg = DATA.potentialCfg && DATA.potentialCfg.chars[String(e.charId)];
    if (!cfg) return;
    if (k === 0) { packP(e.sel, cfg.mainCore, true); packP(e.sel, cfg.mainNormal, false); }
    else { packP(e.sel, cfg.assistCore, true); packP(e.sel, cfg.assistNormal, false); }
    packP(e.sel, cfg.common, false);
  });
  const bytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] || 0);
    bytes.push(b);
  }
  let s = '';
  bytes.forEach(b => { s += String.fromCharCode(b); });
  return btoa(s);
}

// 把队伍数据（chars + pots）转成预设码；missing 是没配全的部分
function teamToPresetCode(team) {
  const missing = [];
  const entries = [0, 1, 2].map(i => {
    const cid = (team.chars || [])[i];
    const ch = cid ? DATA.characters.find(c => c.id === cid) : null;
    if (!ch) missing.push('第 ' + (i + 1) + ' 名旅人未选');
    const sel = {};
    const potSel = (team.pots || [])[i] || {};
    Object.keys(potSel).forEach(nm => {
      const p = (ch && ch.potentials || []).find(x => x.name === nm);
      if (p && p.potId != null) sel[p.potId] = potSel[nm];
      else if (ch) missing.push(ch.name + ' 的「' + nm + '」找不到编号，已跳过');
    });
    if (ch && !Object.keys(sel).length) missing.push(ch.name + ' 还没配潜能');
    return { charId: ch ? ch.sid : 0, sel: sel };
  });
  if (!DATA.potentialCfg) return { code: '', missing: ['缺少预设码字典'] };
  return { code: packPreset(entries), missing: missing };
}

// ============ 预设码解包 / 一键导入 ============
function unpackPreset(code) {
  const cfgData = DATA.potentialCfg;
  if (!cfgData) return null;
  let b64 = String(code).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
  while (b64.length % 4 !== 0) b64 += '=';
  let raw;
  try { raw = atob(b64); } catch (e) { return null; }
  const bits = [];
  for (let i = 0; i < raw.length; i++) { const b = raw.charCodeAt(i); for (let j = 7; j >= 0; j--) bits.push((b >> j) & 1); }
  let bi = 0;
  const rb = n => { let v = 0; for (let i = 0; i < n; i++) { if (bi >= bits.length) return null; v = v * 2 + bits[bi++]; } return v; };
  const res = [];
  for (let i = 0; i < 3; i++) { const id = rb(32); if (id === null) return null; res.push({ charId: id, pots: [] }); }
  const unpackP = (arr, ids, special) => {
    for (const id of (ids || [])) {
      if (special) { if (rb(1) === 1) arr.push({ id: id, level: 1 }); }
      else { const lv = rb(3); if (lv > 0) arr.push({ id: id, level: lv }); }
    }
  };
  for (let k = 0; k < 3; k++) {
    const e = res[k], cfg = cfgData.chars[String(e.charId)];
    if (!cfg) continue;
    if (k === 0) { unpackP(e.pots, cfg.mainCore, true); unpackP(e.pots, cfg.mainNormal, false); }
    else { unpackP(e.pots, cfg.assistCore, true); unpackP(e.pots, cfg.assistNormal, false); }
    unpackP(e.pots, cfg.common, false);
  }
  return res;
}

function applyPreset(code, teamId) {
  const r = unpackPreset(code);
  if (!r) return { ok: false, msg: '预设码格式错误' };
  const chars = [null, null, null];
  const pots = [{}, {}, {}];
  let found = 0;
  r.forEach((e, i) => {
    const ch = DATA.characters.find(c => c.sid === e.charId);
    if (!ch) return;
    chars[i] = ch.id;
    found++;
    const sel = {};
    (e.pots || []).forEach(p => {
      const nm = DATA.potentialCfg.pots[p.id];
      const cp = (ch.potentials || []).find(x => x.name === nm);
      if (cp) sel[cp.name] = p.level || 1;
    });
    pots[i] = sel;
  });
  if (!found) return { ok: false, msg: '未识别到旅人（可能是外服预设码）' };
  // 一键导入后只保留「旅人 + 潜能」那一段（前 27 字节），去掉游戏码后面的秘纹段
  let charCode = code;
  try {
    let b64 = String(code).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
    while (b64.length % 4 !== 0) b64 += '=';
    const raw = atob(b64);
    if (raw.length > 27) { let out = ''; for (let i = 0; i < 27; i++) out += raw.charAt(i); charCode = btoa(out); }
  } catch (e) {}
  // 用 saveTeamEdit：我的配队走 localStorage，推荐配队走本地覆盖层（直接调 updateTeam 会静默失败）
  saveTeamEdit(teamId, { chars: chars, pots: pots, presetCode: charCode });
  return { ok: true, msg: '已导入 ' + found + ' 名旅人及其潜能（预设码已精简为旅人+潜能部分）' };
}

// ============ 秘纹图鉴 ============
function renderPatterns() {
  const funcs = [...new Set(DATA.patterns.flatMap(p => p.funcs || []))];
  const defs = [
    { key: 'notes', label: '音符', kind: 'array', options: [{ value: 'all', label: '全部' }].concat(Object.entries(NOTE_TYPES).map(([v, n]) => ({ value: v, label: n, html: noteIcon(v) }))) },
    { key: 'rarity', label: '品质', kind: 'int', options: [{ value: 'all', label: '全部' }, { value: '5', label: '5星', html: renderStars(5) }, { value: '4', label: '4星', html: renderStars(4) }, { value: '3', label: '3星', html: renderStars(3) }] },
    { key: 'element', label: '属性', options: [{ value: 'all', label: '全部' }].concat(Object.entries(ELEMENTS).map(([v, o]) => ({ value: v, label: o.name, cls: 'el-' + v, html: elIcon(v) }))).concat([{ value: 'none', label: '无', html: elIcon('none') }]) },
    { key: 'funcs', label: '功能', kind: 'array', options: [{ value: 'all', label: '全部' }].concat(funcs.map(f => ({ value: f, label: f }))) }
  ];
  setupListPage(defs, DATA.patterns.slice().sort((a, b) => (b.sid || 0) - (a.sid || 0)), renderPatternCard, 'grid', 'count', 'empty');
}

// ============ 秘纹详情 ============
function renderPattern() {
  const p = getPatternById(getUrlParam('id'));
  const root = document.getElementById('content');
  if (!p) { root.innerHTML = notFound('未找到该秘纹', 'patterns.html', '返回秘纹图鉴'); return; }

  document.title = p.name + ' - 星塔旅人配队一览';
  const elBadge = elIcon(p.element || 'none');
  const funcStr = (p.funcs || []).join('、');
  const attrItems = [
    p.rarity ? p.rarity + '星' : null,
    (p.element && p.element !== 'none') ? elementName(p.element) + '元素' : null,
    funcStr || null
  ].filter(Boolean);

  const melody = p.melody || {};
  const harmony = (p.harmony || []);
  const ds = (DATA.discSkills || {})[p.id] || {};
  const statRows = ds.stat || [];
  const noteRows = ds.supportNote || [];
  const lvMax = statRows.length || 90;
  const tierMax = p.maxLevel || (melody.params ? melody.params.length : 5);
  const elCls = 'ico-el el-' + escapeHtml(p.element || 'none');
  const dmgKey = (p.element && p.element !== 'none') ? elementName(p.element) + '元素伤害' : '伤害加成';

  function renderTpl(tpl, paramStr) {
    if (!tpl) return '';
    const vals = String(paramStr || '').split(',');
    return descText(tpl).replace(/\{(\d+)\}/g, (m, n) => '<span class="pv">' + escapeHtml(vals[parseInt(n, 10) - 1] || '') + '</span>');
  }
  const buffRow = (buffs) => (buffs && buffs.length)
    ? '<div class="eff-buffs">' + buffs.map(b => '<img class="buff-icon" src="' + escapeHtml(b) + '" alt="" loading="lazy">').join('') + '</div>'
    : '';
  const notesHtml = (row) => {
    const ents = Object.entries(row || {});
    if (!ents.length) return '<em class="note-empty">无音符需求</em>';
    return ents.map(([n, c]) => { const k = noteKeyFromEn(n) || n; return '<span class="note-chip" title="' + escapeHtml(noteName(k)) + '">' + noteIcon(k) + ' ×' + c + '</span>'; }).join('');
  };
  // 数值格子：按数据里的真实字段名显示（5星 = 攻击/元素伤害，4·3星 = 生命/攻击）
  const statKeys = ds.statKeys || [];
  const statCells = (row, bonus) => {
    const vals = Array.isArray(row) ? row : [];
    if (!vals.length || !statKeys.length) return '';
    const cells = [];
    statKeys.forEach((k, idx) => {
      const label = statLabel(k);
      let v = vals[idx];
      if (v == null || v === '') return;
      // 只有攻击列吃阶数加成
      if (k === 'ATK' && bonus) v = Number(v) + Number(bonus);
      // 数值也可能是英文标签，翻成中文
      const shown = (typeof v === 'string') ? tr(v) : v;
      cells.push('<div class="ds-cell"><span class="ds-k">' + escapeHtml(label) + '</span><span class="ds-v">' + escapeHtml(String(shown)) + '</span></div>');
    });
    if (!cells.length) return '';
    return '<div class="ds-grid">' + cells.join('') + '</div>';
  };
  // 阶数加成的额外攻击：1 阶不加，2 阶起按 dupe 累加
  // 阶数加成：1 阶不加，2 阶起用 dupe 数组（dupe[0]=2阶 … dupe[4]=6阶）
  const tierBonus = (tier) => {
    if (!melody.dupe || tier < 2) return 0;
    return melody.dupe[Math.min(tier - 2, melody.dupe.length - 1)] || 0;
  };
  // 音符档位：档0 是基础（1~9 级），档1~8 分别对应 10/20/30/40/50/60/70/80 级
  const noteIdxFor = (lv) => {
    const idx = Math.floor(lv / 10);
    return Math.max(0, Math.min(idx, noteRows.length - 1));
  };
  const s0 = statRows[0] || [];
  const n0 = noteRows[0] || null;

  const melodyHtml = melody.name ? [
    '<div class="lvctl"><span class="lvctl-k">秘纹等级</span>',
    '<input type="range" class="lvslider" id="lvSlider" min="1" max="' + lvMax + '" value="1" step="1">',
    '<b class="lvctl-v" id="lvOut">1</b></div>',
    '<div class="lvctl"><span class="lvctl-k">秘纹阶数</span>',
    '<input type="range" class="lvslider" id="tierSlider" min="1" max="' + tierMax + '" value="1" step="1">',
    '<b class="lvctl-v" id="tierOut">1</b></div>',
    '<div class="eff-card">',
    (melody.skillImg ? '<span class="eff-icon ' + elCls + '"><img loading="lazy" decoding="async" src="' + escapeHtml(melody.skillImg) + '" alt=""></span>' : '<div class="eff-icon eff-icon-ph"><span class="ci ci-note"></span></div>'),
    '<div class="eff-body">',
    '<div class="eff-name">' + escapeHtml(melody.name) + '</div>',
    '<div class="eff-desc" id="melodyDesc">' + renderTpl(melody.tpl, (melody.params || [])[0]) + '</div>',
    '<div class="eff-notes" id="melodyNotes">' + notesHtml(n0) + '</div>',
    '<div class="eff-split"></div>',
    '<div id="melodyStats">' + statCells(s0, tierBonus(1)) + '</div>',
    buffRow(melody.buffs),
    '</div></div>'
  ].join('') : emptyHint('主效果待补充');

  const harmonyCards = harmony.map((h, i) => [
    '<div class="eff-card">',
    (h.skillImg ? '<span class="eff-icon ' + elCls + '"><img loading="lazy" decoding="async" src="' + escapeHtml(h.skillImg) + '" alt=""></span>' : '<div class="eff-icon eff-icon-ph"><span class="ci ci-note"></span></div>'),
    '<div class="eff-body">',
    '<div class="eff-name">' + escapeHtml(h.name || '') + '</div>',
    '<div class="eff-toolbar"><span class="tool-label">协奏等级</span>',
    '<input type="range" class="hSlider" min="1" max="' + ((h.params || []).length || tierMax) + '" value="1" data-idx="' + i + '">',
    '<span class="tool-val hVal">1</span></div>',
    '<div class="eff-desc harmony-desc" data-params="' + escapeHtml((h.params || []).join('|')) + '" data-tpl="' + escapeHtml(h.tpl || '') + '">' + renderTpl(h.tpl, (h.params || [])[0]) + '</div>',
    '<div class="eff-notes harmony-notes" data-levels="' + escapeHtml(JSON.stringify(h.levels || [])) + '"></div>',
    buffRow(h.buffs),
    '</div></div>'
  ].join('')).join('');
  // 3 星秘纹游戏里本来就没有协奏效果，不必提示"待补充"
  const harmonyHtml = harmony.length
    ? harmonyCards
    : (Number(p.rarity) <= 3 ? '' : emptyHint('协奏效果待补充'));

  root.innerHTML = [
    '<a href="patterns.html" class="back-link">← 返回秘纹图鉴</a>',
    '<div class="detail-head">',
    (p.portrait ? '<span class="pattern-big ' + elCls + '"><img loading="lazy" decoding="async" src="' + escapeHtml(p.portrait) + '" alt="' + escapeHtml(p.name) + '"></span>' : ''),
    '<div class="detail-info"><h1 class="detail-name">' + escapeHtml(p.name) + '</h1>',
    '<div class="badge-row">' + renderStars(p.rarity) + elBadge + '</div>',
    '<div class="pattern-attrs">' + attrItems.map(a => '<span class="attr-chip">' + escapeHtml(a) + '</span>').join('') + '</div>',
    '</div></div>',
    '<section class="section"><h2 class="section-title">主效果</h2>' + melodyHtml + '</section>',
    '<section class="section"><h2 class="section-title">协奏效果</h2>' + harmonyHtml + '</section>'
  ].join('');

  const refreshStats = () => {
    const ms = document.getElementById('melodyStats');
    if (!ms) return;
    const lvEl = document.getElementById('lvSlider');
    const tEl = document.getElementById('tierSlider');
    const lv = lvEl ? parseInt(lvEl.value, 10) : 1;
    const tt = tEl ? parseInt(tEl.value, 10) : 1;
    ms.innerHTML = statCells(statRows[Math.min(lv - 1, statRows.length - 1)], tierBonus(tt));
  };

  const lvSlider = document.getElementById('lvSlider');
  if (lvSlider) lvSlider.addEventListener('input', () => {
    const lv = parseInt(lvSlider.value, 10);
    const out = document.getElementById('lvOut'); if (out) out.textContent = lv;
    const i = Math.min(lv - 1, statRows.length - 1);
    const mn = document.getElementById('melodyNotes');
    if (mn) mn.innerHTML = notesHtml(noteRows[noteIdxFor(lv)]);
    refreshStats();
  });

  const tierSlider = document.getElementById('tierSlider');
  if (tierSlider) tierSlider.addEventListener('input', () => {
    const t = parseInt(tierSlider.value, 10);
    const i = Math.min(t - 1, tierMax - 1);
    const out = document.getElementById('tierOut'); if (out) out.textContent = t;
    const md = document.getElementById('melodyDesc');
    if (md) md.innerHTML = renderTpl(melody.tpl, (melody.params || [])[i]);
    refreshStats();
  });

  root.querySelectorAll('.hSlider').forEach(slider => {
    const update = () => {
      const lv = parseInt(slider.value, 10);
      slider.parentElement.querySelector('.hVal').textContent = lv;
      const card = slider.closest('.eff-card');
      const desc = card.querySelector('.harmony-desc');
      const params = (desc.dataset.params || '').split('|');
      desc.innerHTML = renderTpl(desc.dataset.tpl, params[lv - 1] || params[0]);
      const notes = card.querySelector('.harmony-notes');
      let levels = [];
      try { levels = JSON.parse(notes.dataset.levels || '[]'); } catch (e) {}
      notes.innerHTML = notesHtml(levels[Math.min(lv - 1, levels.length - 1)] || {});
    };
    update();
    slider.addEventListener('input', update);
  });
}

// ============ 通用小部件 ============
function notFound(msg, backHref, backLabel) {
  return '<div class="empty center"><div class="empty-icon"><span class="ci ci-info"></span></div><p class="empty-text">' + escapeHtml(msg) + '</p><a class="btn" href="' + backHref + '">' + escapeHtml(backLabel) + '</a></div>';
}
function emptyHint(text) {
  return '<p class="hint">' + escapeHtml(text) + '</p>';
}

// ============ 更新日志 ============
// 数据在 assets/data/updates.json，管理员编辑后直接提交到仓库
function updateEntries() {
  const list = (DATA.updates && Array.isArray(DATA.updates.entries)) ? DATA.updates.entries.slice() : [];
  return list.sort((a, b) => {
    const d = String(b.date || '').localeCompare(String(a.date || ''));
    if (d) return d;
    return String(b.id || '').localeCompare(String(a.id || ''));
  });
}
function latestUpdate() { return updateEntries()[0] || null; }

async function saveUpdates(entries) {
  const payload = { entries: entries, updatedAt: new Date().toISOString() };
  DATA.updates = payload;
  const json = JSON.stringify(payload, null, 2);
  // 先存本机：即使没连仓库，换页面/刷新也不会丢
  let cached = false;
  try { localStorage.setItem('ss_updates', json); cached = true; } catch (e) {}
  if (!cached && typeof showToast === 'function') showToast('本机缓存已满（图片太大？），刷新后可能丢失', 'err');
  // 本地服务器在跑 → 直接写进 assets/data/updates.json（发布时会一起推上去）
  const local = await localApiPut('/api/updates', payload);
  if (local) { showToast('已写入本地文件（发布时会一起推上去）', 'ok'); return { ok: true, where: 'localFile' }; }
  if (typeof ghConfigured === 'function' && ghConfigured()) {
    // 先读云端日志，按 id 合并后再写，避免手里的旧数据把云端的条目冲掉
    const cfg = ghGetCfg();
    let merged = payload;
    try {
      const cur = await ghReadFile(cfg, 'assets/data/updates.json');
      if (cur && cur.content) {
        const remote = JSON.parse(b64ToUtf8(cur.content));
        const t = s => { const v = Date.parse(s || ''); return isNaN(v) ? 0 : v; };
        const map = {};
        ((remote && remote.entries) || []).forEach(e => { if (e && e.id) map[e.id] = e; });
        (entries || []).forEach(e => {
          if (!e || !e.id) return;
          const old = map[e.id];
          if (!old || t(e.updatedAt) >= t(old.updatedAt)) map[e.id] = e;
        });
        merged = { entries: Object.keys(map).map(k => map[k]), updatedAt: new Date().toISOString() };
      }
    } catch (e) { /* 读不到就按本地写 */ }
    await ghWriteFile(cfg, 'assets/data/updates.json', JSON.stringify(merged, null, 2), '更新日志：' + ((entries[0] && entries[0].title) || '修改'));
    DATA.updates = merged;
    showToast('已同步到线上仓库', 'ok');
    return { ok: true, where: 'github' };
  }
  showToast('已存到本机（未连接仓库，别人看不到）', 'err');
  return { ok: true, where: 'local' };
}

// 正文与图片：只有展开时才渲染；正文里的 [图:id] 决定图片插在哪
function updateBodyHtml(entry) {
  const text = String(entry.body || '');
  const imgs = (entry.images || []).filter(im => im && im.src);
  const byId = {};
  imgs.forEach((im, i) => { byId[String(im.id != null ? im.id : ('i' + i))] = im; });
  // 图片地址带上版本号：Cloudflare 对不存在的图片也会回 200 + immutable，
  // 一旦被缓存成「坏图」会卡 7 天，加 ?v= 保证拿到新地址
  const ver = encodeURIComponent(String(entry.updatedAt || entry.id || ''));
  const imgSrc = (src) => {
    const s = String(src || '');
    if (!s || s.indexOf('data:') === 0) return s;
    return s + (s.indexOf('?') >= 0 ? '&' : '?') + 'v=' + ver;
  };
  const fig = (im) => [
    '<figure class="upd-fig">',
    '<img loading="lazy" decoding="async" src="' + escapeHtml(imgSrc(im.src)) + '" alt="' + escapeHtml(im.caption || '') + '" onerror="this.classList.add(\'upd-img-broken\')">',
    im.caption ? '<figcaption>' + escapeHtml(im.caption) + '</figcaption>' : '',
    '</figure>'
  ].join('');
  const used = {};
  let html = '';
  let buf = [];
  const flush = () => {
    const chunk = buf.join('\n');
    buf = [];
    chunk.split(/\n{2,}/).map(s => s.trim()).filter(Boolean).forEach(p => {
      html += '<p>' + escapeHtml(p).replace(/\n/g, '<br>') + '</p>';
    });
  };
  const re = /\[图:([^\]]+)\]/g;
  text.split('\n').forEach(line => {
    let last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(line))) {
      const chunk = line.slice(last, m.index);
      if (chunk.trim()) buf.push(chunk);
      if (byId[m[1]]) { flush(); html += fig(byId[m[1]]); used[m[1]] = 1; }
      last = re.lastIndex;
    }
    const rest = line.slice(last);
    if (rest.trim()) buf.push(rest);
    else if (last === 0 && !line.trim()) buf.push('');
  });
  flush();
  // 没插进正文的图片，统一补在最后，避免丢图
  imgs.forEach((im, i) => {
    const k = String(im.id != null ? im.id : ('i' + i));
    if (!used[k]) html += fig(im);
  });
  return html;
}
function renderUpdates() {
  const listEl = document.getElementById('updatesList');
  const tlEl = document.getElementById('updatesTimeline');
  const cnt = document.getElementById('updCount');
  const adminEl = document.getElementById('updatesAdmin');
  const entries = updateEntries();
  if (cnt) cnt.textContent = entries.length;

  // 左侧时间轴：同一天只显示一次
  const dates = Array.from(new Set(entries.map(e => normTeamDate(e.date))));
  if (tlEl) {
    tlEl.innerHTML = dates.length
      ? dates.map(d => '<button type="button" class="tl-item" data-date="' + escapeHtml(d) + '">' + escapeHtml(d) + '</button>').join('')
      : '<span class="tl-empty">暂无记录</span>';
    tlEl.querySelectorAll('.tl-item').forEach(b => b.addEventListener('click', () => {
      const card = listEl && listEl.querySelector('.update-card[data-date="' + b.dataset.date + '"]');
      if (card) { expand(card); card.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      tlEl.querySelectorAll('.tl-item').forEach(x => x.classList.toggle('on', x === b));
    }));
  }

  if (!listEl) return;
  if (!entries.length) {
    listEl.innerHTML = '<div class="upd-empty">还没有更新日志</div>';
  } else {
    listEl.innerHTML = entries.map(e => {
      const d = normTeamDate(e.date);
      const adm = isAdmin();
      return [
        '<article class="update-card" data-id="' + escapeHtml(e.id) + '" data-date="' + escapeHtml(d) + '">',
        '<div class="update-head">',
        '<div class="update-title">' + escapeHtml(e.title || '未命名更新') + '</div>',
        '<div class="update-date">' + escapeHtml(d) + '<span class="update-caret">▾</span></div>',
        '</div>',
        '<div class="update-body" hidden></div>',
        adm ? '<div class="update-actions"><button type="button" class="team-edit-btn upd-edit" data-id="' + escapeHtml(e.id) + '">编辑</button><button type="button" class="team-del upd-del" data-id="' + escapeHtml(e.id) + '">删除</button></div>' : '',
        '</article>'
      ].join('');
    }).join('');

    listEl.querySelectorAll('.update-card').forEach(card => {
      const head = card.querySelector('.update-head');
      if (head) head.addEventListener('click', () => expand(card));
    });

    if (isAdmin()) {
      listEl.querySelectorAll('.upd-edit').forEach(b => b.addEventListener('click', async ev => {
        ev.stopPropagation();
        await openUpdateEditor(b.dataset.id);
      }));
      listEl.querySelectorAll('.upd-del').forEach(b => b.addEventListener('click', async ev => {
        ev.stopPropagation();
        if (!confirm('确定删除这条更新日志吗？')) return;
        try {
          await saveUpdates(updateEntries().filter(x => x.id !== b.dataset.id));
          renderUpdates();
        } catch (err) { showToast('删除失败：' + (err && err.message ? err.message : '未知错误'), 'err'); }
      }));
    }
  }

  function expand(card) {
    const body = card.querySelector('.update-body');
    if (!body) return;
    const open = card.classList.toggle('open');
    if (open) {
      if (!body.dataset.filled) {
        const e = updateEntries().find(x => String(x.id) === String(card.dataset.id));
        body.innerHTML = e ? updateBodyHtml(e) : '';
        body.dataset.filled = '1';
      }
      body.hidden = false;
    } else {
      body.hidden = true;
    }
    const caret = card.querySelector('.update-caret');
    if (caret) caret.textContent = open ? '▴' : '▾';
  }

  // 管理员：新增按钮
  if (adminEl) {
    if (isAdmin()) {
      adminEl.innerHTML = '<button type="button" class="btn" id="updAdd">＋ 新增更新日志</button>';
      const addBtn = document.getElementById('updAdd');
      if (addBtn) addBtn.addEventListener('click', () => openUpdateEditor(null));
    } else adminEl.innerHTML = '';
  }
}

// 管理员编辑弹窗：标题 / 日期 / 正文 / 配图
// 北京时区的今天：2026/10/19
function beijingToday() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date()).replace(/-/g, '/');
  } catch (e) {
    const d = new Date();
    const p = n => (String(n).length < 2 ? '0' + n : String(n));
    return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate());
  }
}

// 单张配图上限 1MB
const UPD_MAX_BYTES = 1024 * 1024;

function fileToB64(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result || '');
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : '');
    };
    fr.onerror = () => reject(new Error('读取图片失败'));
    fr.readAsDataURL(file);
  });
}

// 上传一张配图：已连接仓库就传进 assets/img/updates/，否则退回本机 data URL
async function uploadUpdateImage(file) {
  if (!file) throw new Error('没有选择图片');
  if (file.size > UPD_MAX_BYTES) {
    throw new Error('图片超过 1 MB（当前 ' + (file.size / 1024).toFixed(0) + ' KB），请先压缩到 1 MB 以内再上传');
  }
  if (!/^image\//.test(file.type || '')) throw new Error('不是图片文件');
  const b64 = await fileToB64(file);
  const ext = file.type === 'image/jpeg' ? '.jpg' : (file.type === 'image/webp' ? '.webp' : '.png');
  const stamp = beijingToday().replace(/\//g, '_') + '_' + Date.now().toString().slice(-6);
  const path = 'assets/img/updates/xtlr_update_' + stamp + ext;
  // 本地服务器在跑 → 直接把图片写进 assets/img/updates/（随发布一起提交）
  if (isLocalServer()) {
    try {
      const resp = await fetch('/api/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'xtlr_update_' + stamp, dataUrl: 'data:' + (file.type || 'image/png') + ';base64,' + b64 })
      });
      if (resp.ok) {
        const j = await resp.json();
        if (j && j.ok && j.path) return j.path;
      }
    } catch (e) { /* 落到后面的兜底 */ }
  }
  if (typeof ghConfigured === 'function' && ghConfigured()) {
    await ghWriteFileB64(ghGetCfg(), path, b64, '上传更新日志配图');
    return path;
  }
  return 'data:' + (file.type || 'image/png') + ';base64,' + b64;
}

// 管理员编辑弹窗：标题 / 日期 / 正文 / 配图（可上传、可写图注、可选插入位置）
async function openUpdateEditor(id) {
  const entries = updateEntries();
  const cur = id ? entries.find(e => String(e.id) === String(id)) : null;
  let imgs = ((cur && cur.images) || []).map((x, i) => typeof x === 'string'
    ? { id: 'i' + i, src: x, caption: '' }
    : { id: x.id || ('i' + i), src: x.src || '', caption: x.caption || '' });

  const old = document.getElementById('updModal');
  if (old) old.remove();
  const modal = document.createElement('div');
  modal.id = 'updModal';
  modal.className = 'picker-modal';
  modal.innerHTML = [
    '<div class="picker-panel upd-panel">',
    '<div class="picker-head"><b>' + (cur ? '编辑更新日志' : '新增更新日志') + '</b><button type="button" class="picker-close" id="updClose">✕</button></div>',
    '<div class="upd-form">',
    '<label class="upd-row"><span>标题</span><input id="updTitle" class="admin-input" value="' + escapeHtml((cur && cur.title) || '') + '" placeholder="写个标题吧~" maxlength="80"></label>',
    '<label class="upd-row"><span>日期</span><input id="updDate" class="admin-input" value="' + escapeHtml(normTeamDate((cur && cur.date) || beijingToday())) + '" placeholder="2026/10/19" maxlength="10"></label>',
    '<div class="upd-row upd-row-area"><span>正文</span><textarea id="updBody" class="team-desc-input" rows="8" placeholder="写这次更新了什么（空行分段）">' + escapeHtml((cur && cur.body) || '') + '</textarea></div>',
    '<div class="upd-row upd-row-area"><span>配图</span>',
      '<div class="upd-imgbox">',
      '<div class="upd-imglist" id="updImgList"></div>',
      '<div class="upd-imgbar">',
      '<button type="button" class="btn-secondary" id="updPick">＋ 上传图片</button>',
      '<input type="file" id="updFile" accept="image/png,image/jpeg,image/webp" multiple hidden>',
      '<span class="upd-hint">选电脑里的图片，单张不超过 1 MB；上传后可写图注，点「插入正文」可放到任何位置</span>',
      '</div></div>',
    '</div>',
    '</div>',
    '<div class="picker-foot"><button type="button" class="btn" id="updSave">保存</button><button type="button" class="btn-secondary" id="updCancel">取消</button></div>',
    '</div>'
  ].join('');
  document.body.appendChild(modal);

  const bodyEl = document.getElementById('updBody');
  const listEl = document.getElementById('updImgList');

  // 在光标处插入 [图:id]，正文里按这个标记决定图片位置
  const insertMarker = (marker) => {
    const v = bodyEl.value || '';
    const s = typeof bodyEl.selectionStart === 'number' ? bodyEl.selectionStart : v.length;
    const e2 = typeof bodyEl.selectionEnd === 'number' ? bodyEl.selectionEnd : v.length;
    const before = v.slice(0, s);
    const after = v.slice(e2);
    const pre = (before && !/\n$/.test(before)) ? '\n' : '';
    const ins = pre + marker + '\n';
    bodyEl.value = before + ins + after;
    const pos = (before + ins).length;
    try { bodyEl.setSelectionRange(pos, pos); } catch (err) {}
    bodyEl.focus();
    renderImgs();
  };

  const renderImgs = () => {
    if (!imgs.length) { listEl.innerHTML = '<div class="upd-noimg">还没有配图</div>'; return; }
    listEl.innerHTML = imgs.map((im, i) => {
      const inBody = (bodyEl.value || '').indexOf('[图:' + im.id + ']') >= 0;
      return [
        '<div class="upd-imgitem" data-i="' + i + '">',
        '<img class="upd-imgthumb" src="' + escapeHtml(im.src + (String(im.src).indexOf('data:') === 0 ? '' : (String(im.src).indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(String((cur && cur.updatedAt) || Date.now())))) + '" alt="" loading="lazy">',
        '<div class="upd-imgmeta">',
        '<input class="admin-input upd-cap" data-i="' + i + '" placeholder="图注（显示在图片下方）" value="' + escapeHtml(im.caption || '') + '" maxlength="80">',
        '<div class="upd-imgtag">' + (inBody ? '✓ 已放进正文（想换位置就直接拖正文里的 [图:…] 那行）' : '还没放进正文：把光标放在正文里想插图的位置，再点「插入正文」') + '</div>',
        '</div>',
        '<button type="button" class="btn-secondary upd-ins" data-i="' + i + '">插入正文</button>',
        '<button type="button" class="team-del upd-imgdel" data-i="' + i + '">删除</button>',
        '</div>'
      ].join('');
    }).join('');

    listEl.querySelectorAll('.upd-cap').forEach(inp => inp.addEventListener('input', () => {
      imgs[Number(inp.dataset.i)].caption = inp.value;
    }));
    listEl.querySelectorAll('.upd-ins').forEach(b => b.addEventListener('click', () => {
      insertMarker('[图:' + imgs[Number(b.dataset.i)].id + ']');
    }));
    listEl.querySelectorAll('.upd-imgdel').forEach(b => b.addEventListener('click', () => {
      imgs.splice(Number(b.dataset.i), 1);
      renderImgs();
    }));
  };
  renderImgs();

  // 正文改动后刷新「第 N 段之后」的选项
  let t = null;
  bodyEl.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(renderImgs, 350);
  });

  // 上传图片
  const fileEl = document.getElementById('updFile');
  const pickBtn = document.getElementById('updPick');
  if (pickBtn) pickBtn.addEventListener('click', () => fileEl.click());
  if (fileEl) fileEl.addEventListener('change', async () => {
    const files = Array.from(fileEl.files || []);
    fileEl.value = '';
    if (!files.length) return;
    pickBtn.disabled = true;
    const oldLabel = pickBtn.textContent;
    for (const f of files) {
      if (f.size > UPD_MAX_BYTES) {
        alert('上传失败：' + f.name + ' 有 ' + (f.size / 1024).toFixed(0) + ' KB\n单张图片请控制在 1 MB 以内（可以先用「压缩更新图片.bat」压一下）');
        continue;
      }
      pickBtn.textContent = '上传中…';
      try {
        const src = await uploadUpdateImage(f);
        const id = 'i' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100);
        imgs.push({ id: id, src: src, caption: '' });
        insertMarker('[图:' + id + ']');
        if (src.indexOf('data:') === 0) showToast('未连接仓库：图片只存在本机，别人看不到', 'err');
      } catch (err) {
        alert('上传失败：' + (err && err.message ? err.message : '未知错误'));
      }
    }
    pickBtn.disabled = false;
    pickBtn.textContent = oldLabel;
  });

  const close = () => modal.remove();
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  document.getElementById('updClose').addEventListener('click', close);
  document.getElementById('updCancel').addEventListener('click', close);

  const saveBtn = document.getElementById('updSave');
  saveBtn.addEventListener('click', async () => {
    const title = (document.getElementById('updTitle').value || '').trim();
    if (!title) { showToast('请填写标题', 'err'); return; }
    const date = normTeamDate(document.getElementById('updDate').value || beijingToday());
    const body = bodyEl.value || '';
    const next = updateEntries().filter(e => !cur || String(e.id) !== String(cur.id));
    next.push({
      id: (cur && cur.id) || ('u_' + Date.now().toString(36)),
      title: title,
      date: date,
      body: body,
      images: imgs.filter(im => im.src).map(im => ({ id: im.id, src: im.src, caption: im.caption || '' })),
      updatedAt: new Date().toISOString()
    });
    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';
    try {
      await saveUpdates(next);
      close();
      renderUpdates();
    } catch (err) {
      saveBtn.disabled = false;
      saveBtn.textContent = '保存';
      showToast('保存失败：' + (err && err.message ? err.message : '未知错误'), 'err');
    }
  });
}
// 首页：填最新一条更新日志
function fillLatestUpdate() {
  const el = document.getElementById('latestUpdate');
  if (!el) return;
  const e = latestUpdate();
  if (!e) { el.hidden = true; return; }
  el.hidden = false;
  const t = el.querySelector('.lu-title');
  const d = el.querySelector('.lu-date');
  if (t) t.textContent = e.title || '未命名更新';
  if (d) d.textContent = normTeamDate(e.date);
}
