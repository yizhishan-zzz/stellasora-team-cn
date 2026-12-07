/**
 * analytics.js —— 轻量埋点（页面访问 + 点击）
 *
 * 数据先攒在内存里，每 8 秒或离开页面时批量发给 /api/track。
 * 后端没配置也不会报错（Cloudflare Pages Function 返回 noop）。
 * 本机始终另存一份到 localStorage，管理员在「统计」页可看自己的浏览记录。
 */
(function () {
  'use strict';
  var PAGE = (document.body && document.body.dataset && document.body.dataset.page) || 'unknown';
  var QUEUE = [];
  var LOCAL_KEY = 'ss_stats_local';
  var FLUSH_MS = 8000;

  function today() {
    var d = new Date();
    var m = String(d.getMonth() + 1); if (m.length < 2) m = '0' + m;
    var day = String(d.getDate()); if (day.length < 2) day = '0' + day;
    return d.getFullYear() + '-' + m + '-' + day;
  }

  // 本机镜像：{ days: { '2026-10-31': { pv: n, clk: n } }, items: { 'cat:id': n } }
  function localBump(cat, id, isPv) {
    try {
      var raw = localStorage.getItem(LOCAL_KEY);
      var s = raw ? JSON.parse(raw) : { days: {}, items: {}, page: {}, sections: {} };
      if (!s.days) s.days = {};
      if (!s.items) s.items = {};
      if (!s.page) s.page = {};
      var d = today();
      if (!s.days[d]) s.days[d] = { pv: 0, clk: 0 };
      if (isPv) s.days[d].pv++; else s.days[d].clk++;
      if (cat === 'page') s.page[id] = (s.page[id] || 0) + 1;
      else s.items[cat + ':' + id] = (s.items[cat + ':' + id] || 0) + 1;
      localStorage.setItem(LOCAL_KEY, JSON.stringify(s));
    } catch (e) {}
  }

  function push(ev) {
    QUEUE.push(ev);
    localBump(ev.k, ev.id, ev.t === 'pv');
  }

  function flush(useBeacon) {
    if (!QUEUE.length) return;
    var batch = QUEUE.slice();
    QUEUE.length = 0;
    var body = JSON.stringify({ events: batch });
    try {
      if (useBeacon && navigator.sendBeacon) {
        navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }));
        return;
      }
      fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true }).catch(function () {});
    } catch (e) {}
  }

  // ===== 页面访问 =====
  push({ t: 'pv', k: 'page', id: PAGE });

  // ===== 点击采集：从点击目标往上找线索 =====
  function classify(el) {
    var a = el && el.closest ? el.closest('a[href]') : null;
    if (a) {
      var href = a.getAttribute('href') || '';
      var m;
      if ((m = href.match(/character\.html\?id=([^&#]+)/))) return { k: 'character', id: decodeURIComponent(m[1]) };
      if ((m = href.match(/pattern\.html\?id=([^&#]+)/))) return { k: 'pattern', id: decodeURIComponent(m[1]) };
      if ((m = href.match(/team\.html\?id=([^&#]+)/))) return { k: 'team', id: decodeURIComponent(m[1]) };
      if ((m = href.match(/teams\.html(\?(.*))?/))) return { k: 'nav', id: 'teams' };
      if (/characters\.html/.test(href)) return { k: 'nav', id: 'characters' };
      if (/patterns\.html/.test(href)) return { k: 'nav', id: 'patterns' };
      if (/(^|\/)index\.html|^\.\/$/.test(href)) return { k: 'nav', id: 'home' };
      if (/updates\.html/.test(href)) return { k: 'nav', id: 'updates' };
      return null;
    }
    var sec = el && el.closest ? el.closest('[data-analytics]') : null;
    if (sec) return { k: 'section', id: sec.getAttribute('data-analytics') };
    return null;
  }

  document.addEventListener('click', function (ev) {
    var hit = classify(ev.target);
    if (hit) push({ t: 'clk', k: hit.k, id: hit.id, p: PAGE });
  }, true);

  // ===== 定时 / 离开时上报 =====
  setInterval(function () { flush(false); }, FLUSH_MS);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flush(true);
  });
  window.addEventListener('pagehide', function () { flush(true); });
})();
