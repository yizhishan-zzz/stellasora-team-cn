/**
 * data.js —— 数据加载器 + 展示元数据常量
 * 所有 JSON 数据统一通过 loadData() 加载到全局 DATA 对象。
 */

// ===== 展示元数据（元素/职业/音符的固定映射，非「数据」，故写在前端） =====
const ELEMENTS = {
  water: { name: '水', color: '#4A9EFF' },
  fire:  { name: '火', color: '#FF6B4A' },
  wind:  { name: '风', color: '#52C878' },
  earth: { name: '土', color: '#D4A542' },
  light: { name: '光', color: '#FFD966' },
  dark:  { name: '暗', color: '#9B6BFF' }
};

const ROLES = {
  vanguard: { name: '先锋', desc: '只能触发印记' },
  balanced: { name: '均衡', desc: '后台挂印记，前台触发印记' },
  support:  { name: '辅助', desc: '只能挂印记' }
};

const NOTE_TYPES = {
  focus: '专注之音', stamina: '体力之音', light: '光之音', earth: '地之音',
  luck: '幸运之音', power: '强攻之音', technique: '技巧之音', dark: '暗之音',
  burst: '暴发之音', water: '水之音', fire: '火之音', ultimate: '绝招之音', wind: '风之音'
};

// ss-data 里的音符英文名 -> 内部键（用于查图标与中文名）
const NOTE_BY_EN = {
  'Focus': 'focus', 'Stamina': 'stamina', 'Lux': 'light', 'Terra': 'earth',
  'Luck': 'luck', 'Pummel': 'power', 'Skill': 'technique', 'Umbra': 'dark',
  'Burst': 'burst', 'Aqua': 'water', 'Ignis': 'fire', 'Ultimate': 'ultimate', 'Ventus': 'wind'
};
// 'Melody of Luck' -> 'luck'
function noteKeyFromEn(name) {
  const m = /^Melody of ([A-Za-z]+)$/.exec(String(name || '').trim());
  if (!m) return null;
  return NOTE_BY_EN[m[1]] || null;
}

// ===== 全局数据容器 =====
const DATA = {
  characters: [],
  patterns: [],
  potentialCfg: null,
  presetTeams: [],
  presetTeamsUpdatedAt: '',  // 数据文件里的 updatedAt，用于判断本地改动是否比线上新
  charSkills: {},            // 旅人技能（普攻/主控/援护/绝招）的文本与各级数值
  charStats: {},             // 旅人各级基础数值 [等级, 生命, 攻击, 防御]
  potentialLevels: {},       // 潜能各级数值与等级上限
  discSkills: {},            // 秘纹各级数值与音符表
  dict: {},                  // 翻译字典（英文 → 中文）
  charMeta: { chars: {} },   // 旅人附加信息（加强状态等，管理员可编辑）
  charBuilds: { builds: {} }, // 技能加点：旅人 → 流派 → 普攻/主控/援护/绝招
  emblems: { attrs: [] },     // 纹章（Emblem）属性表（中文名 + 数值阶梯）
  charEmblems: { emblems: {} }, // 旅人的纹章推荐：旅人 → 70/80/90 段 → 词条
  updates: { entries: [] },  // 更新日志
  dpsData: { chars: {} },   // 伤害计算补充数据（技能冷却、基础暴击等，来自原始 ss-data）
  dpsScope: { chars: {} },  // 潜能静态加成的来源与作用域（自己/全队/主位/元素/敌方）
  talentScope: { chars: {} }, // 天赋逐条作用域：静态被动去重 + 主动天赋条件/有效值
  hitSchedule: { chars: {} }, // HitDamage 时间轴：每段命中的每轮次数/证据/缺失行
  noteEffects: { patterns: {} }, // 秘纹主调与协奏的结构化常驻效果（含 scope）
  teamDpsSummary: { teams: {} } // 65 队预计算 DPS 摘要（配队详情页首屏立即显示参考值）
};

// 数据文件表：每个文件 40~530 KB，按页面按需加载（首屏能省一大半）
const DATA_FILES = {
  characters:      'assets/data/characters.json',
  patterns:        'assets/data/patterns.json',
  potentialCfg:    'assets/data/potential-cfg.json',
  presetTeams:     'assets/data/preset-teams.json',
  charSkills:      'assets/data/character-skills.json',
  charStats:       'assets/data/character-stats.json',
  potentialLevels: 'assets/data/potential-levels.json',
  discSkills:      'assets/data/disc-skills.json',
  dict:            'assets/data/dict.json',
  charMeta:        'assets/data/char-meta.json',
  charBuilds:      'assets/data/char-builds.json',
  emblems:         'assets/data/emblems.json',
  charEmblems:     'assets/data/char-emblems.json',
  updates:         'assets/data/updates.json',
  dpsData:         'assets/data/dps-data.json',
  potExtra:        'assets/data/pot-extra.json',
  dpsScope:        'assets/data/dps-scope.json',
  talentScope:     'assets/data/talent-scope.json',
  hitSchedule:     'assets/data/hit-schedule.json',
  noteEffects:     'assets/data/note-effects.json',
  teamDpsSummary:  'assets/data/team-dps-summary.json'
};

// 每个页面真正需要的数据（rest = 基础数据，所有页面都要）
// dict 很小（53 KB）且每个页面都可能用到，所以归入基础数据
const BASE_DATA = ['characters', 'patterns', 'presetTeams', 'dict'];
const PAGE_DATA = {
  home:       ['characters', 'patterns', 'presetTeams', 'updates'],        // 首页要显示最新一条更新日志
  characters: ['characters', 'charMeta'],                      // 卡片 + 加强状态筛选
  character:  ['characters', 'charSkills', 'charStats', 'potentialLevels', 'charMeta', 'charBuilds', 'emblems', 'charEmblems'],
  patterns:   ['patterns'],
  pattern:    ['patterns', 'discSkills'],
  teams:      ['characters', 'patterns', 'presetTeams', 'potentialCfg'],   // 卡片要用（复制/搜索预设码需要配置）
  team:       ['characters', 'patterns', 'presetTeams', 'potentialCfg', 'teamDpsSummary'],   // DPS 专用大数据在首屏渲染后按需懒加载
  updates:    ['updates', 'charMeta'],                         // 更新日志页
  stats:      ['characters', 'patterns', 'presetTeams', 'updates']   // 统计页（名称回显 + 内容数据统计用）
};
function dataKeysForPage() {
  const pg = (document.body && document.body.dataset && document.body.dataset.page) || 'home';
  const need = (PAGE_DATA[pg] || BASE_DATA).slice();
  // 基础数据（含翻译字典）每个页面都要，避免漏加载
  BASE_DATA.forEach(function (k) { if (need.indexOf(k) < 0) need.push(k); });
  return need;
}

// 这些文件缺失时不应该让整页崩掉（比如还没添加过更新日志）
const OPTIONAL_DATA = ['charMeta', 'charBuilds', 'charEmblems', 'updates'];
// 仅伤害计算器需要的数据（约 3.4 MB）：不让它们阻塞配队详情首屏。
const DPS_EXTRA_DATA = ['charBuilds', 'emblems', 'charEmblems', 'potentialLevels', 'charSkills', 'charStats', 'discSkills', 'dpsData', 'potExtra', 'dpsScope', 'talentScope', 'hitSchedule', 'noteEffects'];
let dpsDataPromise = null;

// ===== 数据缓存（Cache Storage，stale-while-revalidate）=====
// 线上慢的主因：每次打开页面都要对每个 JSON 做一次网络协商（移动端 RTT 高、pages.dev 偶尔抖动）。
// 现在：命中本地 Cache Storage 就直接用缓存（毫秒级），过期后在后台静默刷新，下次访问就是新数据；
// 管理员会话 / 本机服务器不走旧缓存，保证后台编辑立刻看到自己的改动。
const DATA_CACHE_NAME = 'ss-data-v3';
const DATA_CACHE_TTL = 6 * 3600 * 1000;   // 6 小时内视为新鲜；过期后先用缓存渲染再后台更新
function isAdminCacheBypass() {
  try { if (sessionStorage && sessionStorage.getItem('ss_admin_session') === '1') return true; } catch (e) {}
  try { if (typeof isLocalServer === 'function' && isLocalServer()) return true; } catch (e) {}
  return false;
}
async function fetchJsonNetwork(url) {
  const resp = await fetch(url, { cache: 'no-cache' });
  if (!resp.ok) { const err = new Error('加载 ' + url + ' 失败: ' + resp.status); err.status = resp.status; throw err; }
  return await resp.json();
}
function cachePut(url, json) {
  try {
    if (typeof caches === 'undefined' || !caches.open) return;
    caches.open(DATA_CACHE_NAME).then(function (cache) {
      try { cache.put(url, new Response(JSON.stringify(json), { headers: { 'Content-Type': 'application/json', 'x-ss-cached-at': String(Date.now()) } })); } catch (e) {}
    }).catch(function () {});
  } catch (e) {}
}
async function fetchDataKeys(keys) {
  const list = keys.filter(k => DATA_FILES[k]);
  return await Promise.all(list.map(async (key) => {
    const url = DATA_FILES[key];
    const optional = OPTIONAL_DATA.indexOf(key) >= 0;
    let cached = null;
    if (typeof caches !== 'undefined' && caches.open && !isAdminCacheBypass()) {
      try {
        const cache = await caches.open(DATA_CACHE_NAME);
        const r = await cache.match(url);
        if (r) {
          const json = await r.json();   // 缓存坏了会抛错，落到下面的网络请求
          const at = Number(r.headers.get('x-ss-cached-at') || 0);
          cached = json;
          if (!at || Date.now() - at > DATA_CACHE_TTL) {
            // 过期：后台静默刷新，不阻塞本次渲染
            fetchJsonNetwork(url).then(function (fresh) { cachePut(url, fresh); }).catch(function () {});
          }
        }
      } catch (e) { cached = null; }
    }
    if (cached !== null) return [key, cached];
    try {
      const json = await fetchJsonNetwork(url);
      cachePut(url, json);
      return [key, json];
    } catch (e) {
      if (optional) return [key, null];
      throw e;
    }
  }));
}

function applyDataEntries(entries) {
  for (const [key, json] of entries) {
    if (json == null) continue;
    if (key === 'potentialCfg') DATA.potentialCfg = json;
    else if (key === 'presetTeams') { DATA.presetTeams = json.teams || []; DATA.presetTeamsUpdatedAt = json.updatedAt || ''; }
    else if (key === 'charMeta') DATA.charMeta = json || { chars: {} };
    else if (key === 'charBuilds') DATA.charBuilds = json || { builds: {} };
    else if (key === 'emblems') DATA.emblems = json || { attrs: [] };
    else if (key === 'charEmblems') DATA.charEmblems = json || { emblems: {} };
    else if (key === 'updates') DATA.updates = json || { entries: [] };
    else if (key === 'dpsData') DATA.dpsData = json || { chars: {} };
    else if (key === 'potExtra') DATA.potExtra = json || { chars: {} };
    else if (key === 'dpsScope') DATA.dpsScope = json || { chars: {} };
    else if (key === 'talentScope') DATA.talentScope = json || { chars: {} };
    else if (key === 'hitSchedule') DATA.hitSchedule = json || { chars: {} };
    else if (key === 'noteEffects') DATA.noteEffects = json || { patterns: {} };
    else if (key === 'teamDpsSummary') DATA.teamDpsSummary = json || { teams: {} };
    else if (key === 'charSkills' || key === 'charStats' || key === 'potentialLevels' || key === 'discSkills' || key === 'dict') DATA[key] = json;
    else DATA[key] = json[key];
  }
}

async function loadData() {
  // 只加载当前页面需要的数据文件
  const entries = await fetchDataKeys(dataKeysForPage());
  applyDataEntries(entries);

  // ===== 本机改动覆盖：管理员在本机编辑过、但还没提交到仓库的内容不能丢 =====
  // （换页面/刷新都会重新走这里，所以必须把 localStorage 里的版本合并回来）
  DATA.updates = preferLocalCopy('ss_updates', DATA.updates);
  DATA.charMeta = preferLocalCopy('ss_char_meta', DATA.charMeta);
  DATA.charBuilds = preferLocalCopy('ss_char_builds', DATA.charBuilds);
  DATA.charEmblems = preferLocalCopy('ss_char_emblems', DATA.charEmblems);
}

// 配队详情页首屏渲染完成后再调用：懒加载 DPS 专用 JSON，只拉一次。
async function loadDpsData() {
  if (!dpsDataPromise) {
    dpsDataPromise = (async function () {
      const missing = DPS_EXTRA_DATA.filter(function (k) { return DATA_FILES[k]; });
      const entries = await fetchDataKeys(missing);
      applyDataEntries(entries);
      DATA.charBuilds = preferLocalCopy('ss_char_builds', DATA.charBuilds);
      DATA.charEmblems = preferLocalCopy('ss_char_emblems', DATA.charEmblems);
      return DATA;
    })().catch(function (err) { dpsDataPromise = null; throw err; });
  }
  return dpsDataPromise;
}

function readLocalJson(key) {
  try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}

// 本机版本比文件新 → 用本机的；否则用文件里的
function preferLocalCopy(key, fromFile) {
  const local = readLocalJson(key);
  if (!local) return fromFile;
  const f = (fromFile && fromFile.updatedAt) || '';
  const l = local.updatedAt || '';
  if (!f || !l || l >= f) return local;
  return fromFile;
}

// 加载失败时的友好提示
function showLoadError(err) {
  const el = document.querySelector('#app') || document.body;
  el.innerHTML = `
    <div style="max-width:640px;margin:80px auto;padding:32px;background:#1a1d26;border:1px solid #333;border-radius:12px;text-align:center;">
      <h2 style="margin:0 0 12px;">数据加载失败</h2>
      <p style="color:#aab;line-height:1.7;">无法通过 file:// 协议读取 JSON 数据。<br>
      请使用本地服务器打开本站（双击运行项目根目录的 <code>serve.bat</code>，或命令行执行 <code>node serve.js</code>）。</p>
      <p style="color:#667;font-size:12px;margin-top:16px;">错误信息：${escapeHtml(err.message)}</p>
    </div>
  `;
}
