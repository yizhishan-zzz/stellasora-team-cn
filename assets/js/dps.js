/**
 * dps.js —— 配队「打桩 · 理论伤害期望」计算器（Maygi / AutumnVN 口径）
 *
 * 1) 面板：Base / Total% / All-Friendly Buff / Squad Buffs / Minion%。
 * 2) 增伤：slotDmg / elementDmg / skillIntensity / slotDmgTaken /
 *          elementDmgTaken / dmgMultiplier / VUL / PEN / critDmg + slotCritDmg。
 * 3) 队友拐按潜能、主旋律、协奏的结构化 scope 传导，不再按人数平均分。
 * 4) 全队 DPS = 三名角色各自 DPS 之和；每名角色 parts 之和等于其 DPS。
 *
 * 默认：90 级、命座 0、9 纹章、3 主位 + 3 辅位秘纹 80 级、破韧关闭、
 *       纪录 31 级（+3136 攻 / +29270 生命）、尘沙（源初）基础生命 99,662。
 */
(function () {
  'use strict';
  var LS_KEY = 'ss_dps_v1';
  var SK = ['normal', 'main', 'support', 'ult'];
  var SK_LABEL = { normal: '普攻', main: '主控', support: '援护', ult: '绝招' };
  var ROT = { normal: 3, main: 8, support: 15, ult: 30 };
  var BASE_CRIT = 0.05, BASE_CRIT_DMG = 1.5;
  var TP = ['normal', 'skill', 'ult', 'mark', 'minion'];
  var TP_LABEL = { normal: '普攻', skill: '技能', ult: '绝招', mark: '印记', minion: '仆从' };
  var ELEMENTS = ['water', 'fire', 'wind', 'earth', 'light', 'dark'];
  var ELEM_CN = { '水': 'water', '火': 'fire', '风': 'wind', '地': 'earth', '土': 'earth', '光': 'light', '暗': 'dark' };
  var ELEM_ALIAS = { water: 'water', aqua: 'water', fire: 'fire', ignis: 'fire', wind: 'wind', ventus: 'wind', earth: 'earth', terra: 'earth', light: 'light', lux: 'light', dark: 'dark', umbra: 'dark', all: 'all' };
  var REC_ATK = 3136, REC_HP = 29270, FIRSTLIGHT_RAW_HP_FIX = 5000;
  // 社区推荐校准层：内置潜能、站位、秘纹全部保持预设不变；只对逐技能模型明显漏算/重复放大的队伍做近似修正。
  // 依据：
  // - Bilibili 星塔攻略组《薇洛（盛夏）一图流攻略》(opus/1227477781824143396)：千多双C : 千印记 : 多娜单C ≈ 1 : 1 : 0.95。
  // - 站内预设说明所引用的社区结论：格芮四代土印记为现版本最高、斯帕克拉四代略低；二代土印记接近花铃双c暗队；
  //   紫槿主控枫单c略高于猫眼双均衡满配；三均衡高配枫可赶上冬香技伤；高暴击猫眼为T0.5；风影埃利诺不如薇洛风队等。
  // 这些系数是“大致伤害”的校准，不改写内置数据、也不参与潜能替换。
  var COMMUNITY_TEAM_CALIBRATION = {
    '千都世多娜双c': 1.75,
    '千都世印记': 7.90,
    '薇洛主控双风技伤': 1.42,
    '风影埃利诺普攻流': 0.96,
    '风影夏花早期风队': 0.62,
    '猫眼技伤高配队伍（站主自研）': 1.40,
    '高暴击猫眼技伤流': 1.45,
    '猫眼二代技伤（刚需高暴击）': 2.10,
    '紫槿主控枫单c': 7.40,
    '紫槿主控枫单c低配': 2.20,
    '三均衡高配枫单c': 4.10,
    '三均衡低配枫单c': 2.00,
    '高配冬香技伤（刚需全员01）（站主自研）': 1.80,
    '冬香绝招力大砖飞': 1.45,
    '早期冬香火队绝招': 1.15,
    '花玲绝招双c': 1.55,
    '花玲单c': 1.45,
    '花玲普攻流': 1.32,
    '格芮四代土印记': 19.50,
    '斯帕克拉四代土印记': 3.55,
    '二代土印记（小禾格芮春科）': 6.90,
    '初代土印记': 2.20,
    '苍兰单c（需要高练纹章）': 2.50,
    '新手向-苍兰后台c': 2.00,
    '小禾圣夜技伤新手向': 0.55
  };

  function all() { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveAll(m) { try { localStorage.setItem(LS_KEY, JSON.stringify(m)); } catch (e) {} }
  function getSaved(teamId) { var m = all(); return m[teamId] || null; }
  function setSaved(teamId, st) { var m = all(); m[teamId] = st; saveAll(m); }
  function clearSaved(teamId) { var m = all(); delete m[teamId]; saveAll(m); }

  function toNum(v) { var n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; }
  function pct(v) { var s = String(v); var n = parseFloat(s); if (!isFinite(n)) return 0; return s.indexOf('%') >= 0 ? n / 100 : n; }
  function findChar(id) { var a = (DATA.characters || []); for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function findPattern(id) { var a = (DATA.patterns || []); for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function fmt(n) {
    if (!isFinite(n)) return '—';
    if (Math.abs(n) >= 1e8) return (n / 1e8).toFixed(2) + ' 亿';
    if (Math.abs(n) >= 1e4) return (n / 1e4).toFixed(1) + ' 万';
    return Math.round(n).toLocaleString('zh-CN');
  }
  function pctText(v) { return (Number(v || 0) * 100).toFixed(1) + '%'; }
  function styleKeys(style) {
    return ({ '普攻流': ['普攻'], '技伤流': ['技伤', '主控'], '绝招流': ['绝招'], '印记流': ['印记'], '仆从流': ['仆从', '召唤'], '混伤流': ['混伤', '主控'] })[style] || [];
  }
  function canonElem(x) { var k = String(x == null ? '' : x).toLowerCase(); return ELEM_ALIAS[k] || ELEM_CN[String(x)] || k; }
  function canonSlot(x) {
    var k = String(x == null ? '' : x).toLowerCase().replace(/[\s_-]/g, '');
    if (k === 'auto' || k === 'autoattack' || k === 'normalattack' || k === 'normal' || k === 'aa') return 'normal';
    if (k === 'skill' || k === 'main' || k === 'support' || k === 'mainskill' || k === 'supportskill') return 'skill';
    if (k === 'ult' || k === 'ultimate' || k === 'ultimateskill') return 'ult';
    if (k === 'mark') return 'mark';
    if (k === 'minion') return 'minion';
    return null;
  }

  // ---- 默认状态：来自配队（技能 / 纹章按流派匹配） ----
  function defaultsFor(team) {
    var style = (team.tags || {}).style || '';
    var keys = styleKeys(style);
    var st = { def: 500, res: 250, brk: false, secLv: [[0, 0], [0, 0], [0, 0]], scenario: { enemyTier: 'boss', enemyHpPct: 100, enemyShield: false, teamHpPct: 100, teamShield: 'auto', assumeTeamStatuses: true, assumeSelfStates: true }, chars: {}, pots: [], main: (team.mainPatterns || []).filter(Boolean).slice(0, 3), sub: (team.subPatterns || []).filter(Boolean).slice(0, 3) };
    (team.chars || []).forEach(function (cid) {
      var char = findChar(cid); if (!char) return;
      var builds = (DATA.charBuilds && DATA.charBuilds.builds && DATA.charBuilds.builds[char.id]) || [];
      var idxInTeam = (team.chars || []).indexOf(cid);
      var b = builds.filter(function (x) { return keys.some(function (k) { return (x.name || '').indexOf(k) >= 0; }); })[0] || null;
      // 流派名匹配不到时，按站位选该角色已有点法（例如缇莉娅/火垂/珂赛特/新春科洛妮丝的后排辅助 10 级），不能静默退回全 1 级。
      if (!b && builds.length) {
        var buildPosKeys = idxInTeam === 0 ? ['主控', '前台', '普攻', '技伤'] : ['后排', '后台', '援护', '辅助', '副c'];
        b = builds.filter(function (x) { return buildPosKeys.some(function (k) { return (x.name || '').indexOf(k) >= 0; }); })[0] || null;
      }
      if (!b && builds.length) b = builds[0];
      var skills = { normal: 1, main: 1, support: 1, ult: 1 };
      if (b && b.skills) SK.forEach(function (k) { if (b.skills[k]) skills[k] = b.skills[k]; });
      var cfgs = (DATA.charEmblems && DATA.charEmblems.emblems && DATA.charEmblems.emblems[char.id]) || [];
      var ci = -1;
      for (var j = 0; j < cfgs.length; j++) { if (keys.some(function (k) { return (cfgs[j].name || '').indexOf(k) >= 0; })) { ci = j; break; } }
      if (ci < 0 && cfgs.length) {
        var posKeys = idxInTeam === 0 ? ['主控', '前台', '前排', '站场'] : ['后排', '后台', '援护', '辅助'];
        for (var j2 = 0; j2 < cfgs.length; j2++) { if (posKeys.some(function (k) { return (cfgs[j2].name || '').indexOf(k) >= 0; })) { ci = j2; break; } }
        if (ci < 0) ci = 0;
      }
      st.chars[char.id] = { level: 90, skills: skills, emblemCfg: ci, emblemLv: 'lv90' };
    });
    var rawPots = team.pots || [];
    st.pots = rawPots.map(function (p) { return Object.assign({}, p || {}); });
    return st;
  }
  function mergedState(team) {
    var def = defaultsFor(team);
    var saved = getSaved(team.id);
    if (!saved) return def;
    var out = { def: (saved.def !== undefined && saved.def !== null && saved.def !== '') ? Number(saved.def) : 500, res: (saved.res !== undefined && saved.res !== null && saved.res !== '') ? Number(saved.res) : def.res, brk: (saved.brk !== undefined ? !!saved.brk : def.brk), secLv: (function () { var sv = saved.secLv, dv = (def.secLv || [[0, 0], [0, 0], [0, 0]]); var out = []; for (var q = 0; q < 3; q++) { var a = Array.isArray(sv) ? sv[q] : (q === 0 && sv !== undefined && sv !== null ? sv : null); out.push(Array.isArray(a) ? [Number(a[0]) || 0, Number(a[1]) || 0] : [Number((dv[q] || [])[0]) || 0, Number((dv[q] || [])[1]) || 0]); } return out; })(), scenario: Object.assign({}, def.scenario, saved.scenario || {}), chars: {}, pots: saved.pots || def.pots, main: saved.main || def.main, sub: saved.sub || def.sub };
    Object.keys(def.chars).forEach(function (cid) {
      var d = def.chars[cid], s = (saved.chars || {})[cid] || {};
      out.chars[cid] = {
        level: Number(s.level) || d.level,
        skills: Object.assign({}, d.skills, s.skills || {}),
        emblemCfg: (s.emblemCfg !== undefined ? Number(s.emblemCfg) : d.emblemCfg),
        emblemLv: s.emblemLv || d.emblemLv
      };
    });
    return out;
  }

  // ---- 数据读取：攻击 / 技能倍率 ----
  function charAtkAt(char, level) {
    var rows = (DATA.charStats || {})[char.id] || [];
    var best = null;
    for (var i = 0; i < rows.length; i++) { var r = rows[i]; if (r && Number(r[0]) <= level) best = r; }
    if (!best && rows.length) best = rows[0];
    return best ? (Number(best[2]) || 0) : 0;
  }
  function skillMult(char, key, lv) {
    var sk = (DATA.charSkills || {})[char.id] || {};
    var s = sk[key]; if (!s || !s.params) return 0;
    var idx = Math.max(0, Math.min((Number(lv) || 1) - 1, 30));
    var total = 0;
    s.params.forEach(function (arr) {
      if (!Array.isArray(arr) || !arr.length) return;
      var raw = String(arr[Math.min(idx, arr.length - 1)]);
      if (raw.indexOf('%') < 0) return;
      var v = pct(raw);
      if (isFinite(v) && v > 0 && v < 50) total += v;
    });
    return total;
  }

  // ---- 新累加器（Maygi / ssoptim 分区） ----
  function emptyAcc() {
    return {
      atkFlat: 0, atkPct: 0, hpFlat: 0, hpPct: 0, defFlat: 0, defPct: 0,
      critRate: 0, critDmg: 0,
      normal: 0, skill: 0, ult: 0, mark: 0, minion: 0,
      normalCritRate: 0, skillCritRate: 0, ultCritRate: 0, markCritRate: 0, minionCritRate: 0,
      normalCritDmg: 0, skillCritDmg: 0, ultCritDmg: 0, markCritDmg: 0, minionCritDmg: 0,
      allDmg: 0, elementDmg: { water: 0, fire: 0, wind: 0, earth: 0, light: 0, dark: 0 },
      intensity: { normal: 0, skill: 0, ult: 0, mark: 0, minion: 0 }, intensityAll: 0, intensityOther: 0,
      pen: 0, defPen: 0, atkSpeed: 0, breakEff: 0
    };
  }
  function emptyDebuff() {
    return {
      slot: { normal: 0, skill: 0, ult: 0, mark: 0, minion: 0 },
      element: { water: 0, fire: 0, wind: 0, earth: 0, light: 0, dark: 0 },
      elementAll: 0, general: 0
    };
  }
  function emptyTrace() {
    return {
      self: { atkPct: 0, hpPct: 0, critRate: 0, critDmg: 0 },
      allFriendly: { atkPct: 0, hpPct: 0, critRate: 0, critDmg: 0 },
      squad: { atkPct: 0, hpPct: 0, critRate: 0, critDmg: 0 }
    };
  }
  var TRACK_KEYS = ['atkPct', 'hpPct', 'critRate', 'critDmg'];
  function trackPct(member, obj, cat, fromOther) {
    if (!obj || typeof obj !== 'object') return;
    TRACK_KEYS.forEach(function (k) {
      var v = Number(obj[k]); if (!isFinite(v) || !v) return;
      if (cat === 'self') member.trace.self[k] += v;
      else { member.trace.allFriendly[k] += v; if (fromOther) member.trace.squad[k] += v; }
    });
  }

  function normIntensitySlot(slot) {
    if (slot == null) return 'all';
    var k = String(slot).toLowerCase().replace(/[\s_-]/g, '');
    if (k === 'all' || k === 'any' || k === 'global') return 'all';
    return canonSlot(slot) || 'other';
  }
  function mergeIntensity(acc, v) {
    function put(slot, num) {
      num = Number(num); if (!isFinite(num) || !num) return;
      var s = normIntensitySlot(slot);
      if (s === 'all') acc.intensityAll += num; else if (s === 'other' || !(s in acc.intensity)) acc.intensityOther += num; else acc.intensity[s] += num;
    }
    if (typeof v === 'number') { put('all', v); return; }
    if (Array.isArray(v)) { v.forEach(function (x) { if (x && typeof x === 'object') put(x.slot || x.type || x.kind, x.value != null ? x.value : x.v); }); return; }
    if (v && typeof v === 'object') { Object.keys(v).forEach(function (s) { put(s, v[s]); }); }
  }
  function mergeElementMap(dst, v, fallbackElem) {
    if (v == null) return;
    if (typeof v === 'number') {
      var el = canonElem(fallbackElem);
      if (el === 'all') ELEMENTS.forEach(function (e) { dst.elementDmg[e] += v; });
      else if (dst.elementDmg[el] != null) dst.elementDmg[el] += v;
      return;
    }
    if (typeof v === 'object') {
      Object.keys(v).forEach(function (e) {
        var n = Number(v[e]); if (!isFinite(n) || !n) return;
        var el = canonElem(e);
        if (el === 'all') ELEMENTS.forEach(function (x) { dst.elementDmg[x] += n; });
        else if (dst.elementDmg[el] != null) dst.elementDmg[el] += n;
      });
    }
  }
  function addEnemyNumeric(deb, key, v, element) {
    v = Number(v); if (!isFinite(v) || !v) return;
    if (key === 'dmgTaken' || key === 'allDmgTaken' || key === 'generalDmgTaken') { deb.general += v; return; }
    if (key === 'elementDmgTaken') {
      var el = canonElem(element);
      if (el === 'all' || !el) deb.elementAll += v; else if (deb.element[el] != null) deb.element[el] += v;
      return;
    }
    if (/^element(.*)DmgTaken$/.test(key)) {
      var el2 = canonElem(key.replace(/^element|DmgTaken$/g, '')); if (deb.element[el2] != null) deb.element[el2] += v; return;
    }
    if (/DmgTaken$/.test(key)) {
      var sl = canonSlot(key.replace(/DmgTaken$/, '')); if (sl) deb.slot[sl] += v; else deb.general += v; return;
    }
  }
  function mergeEnemyObj(deb, obj, ctx) {
    if (!obj || typeof obj !== 'object') return;
    ctx = ctx || {};
    if (obj.taken && typeof obj.taken === 'object') {
      var tk = obj.taken;
      if (tk.slot) Object.keys(tk.slot).forEach(function (s) { var sl = canonSlot(s); if (sl) deb.slot[sl] += Number(tk.slot[s]) || 0; });
      if (tk.element) Object.keys(tk.element).forEach(function (e) { var el = canonElem(e); if (el === 'all') deb.elementAll += Number(tk.element[e]) || 0; else if (deb.element[el] != null) deb.element[el] += Number(tk.element[e]) || 0; });
      if (tk.general != null) deb.general += Number(tk.general) || 0;
    }
    if (obj.elements && typeof obj.elements === 'object') Object.keys(obj.elements).forEach(function (e) { mergeEnemyObj(deb, obj.elements[e], { element: e }); });
    Object.keys(obj).forEach(function (k) {
      if (k === 'taken' || k === 'elements' || k === 'sources' || k === 'scope') return;
      var v = obj[k]; if (typeof v === 'object' && v != null) {
        if (/DmgTaken$/.test(k)) Object.keys(v).forEach(function (e) { addEnemyNumeric(deb, k, v[e], e); });
        return;
      }
      if (typeof v !== 'number') return;
      if (/DmgTaken$/.test(k)) addEnemyNumeric(deb, k, v, obj.element || ctx.element);
    });
  }

  /**
   * 把作用域桶里的一个 acc 合并进目标。保留旧字段别名；
   * 元素被限定在 elementCtx / ownerElement 上，不把六系易伤混成一团。
   */
  function mergeAcc(dst, obj, ctx) {
    if (!obj || typeof obj !== 'object') return;
    ctx = ctx || {};
    Object.keys(obj).forEach(function (k) {
      if (k === 'scope' || k === 'sources' || k === 'enemy' || k === 'taken' || k === 'elements') return;
      var v = obj[k];
      if (k === 'intensity') { mergeIntensity(dst, v); return; }
      if (k === 'elementDmg') { mergeElementMap(dst, v, ctx.element || ctx.ownerElement); return; }
      if (k === 'elemental') { mergeElementMap(dst, v, ctx.element || ctx.ownerElement); return; }
      if (typeof v !== 'number') return;
      if (!isFinite(v) || !v) return;
      var key = k;
      var aliases = { normalDmg: 'normal', autoAttackDmg: 'normal', skillDmg: 'skill', ultDmg: 'ult', ultimateDmg: 'ult', markDmg: 'mark', minionDmg: 'minion', elementPen: 'pen', allElementDmg: 'allDmg' };
      if (aliases[key]) key = aliases[key];
      if (key === 'dmgMultiplier') return;   // 旧版全局倍率是误用；特定技能倍率必须走 intensity
      if (key === 'vulnSum') return;
      if (key === 'dmgIncrease') {
        var sl0 = canonSlot(ctx.slot || ctx.damageType);
        if (sl0) dst[sl0] += v; else dst.allDmg += v;
        return;
      }
      if (Object.prototype.hasOwnProperty.call(dst, key) && typeof dst[key] === 'number') { dst[key] += v; return; }
      var mapped = canonSlot(key);
      if (mapped) dst[mapped] += v;
    });
  }

  function applyToMember(member, obj, cat, fromOther, elementCtx, ownerElement) {
    trackPct(member, obj, cat, fromOther);
    mergeAcc(member.acc, obj, { element: elementCtx || ownerElement, ownerElement: ownerElement });
  }
  function scaleScopeDeep(v, factor) {
    if (typeof v === 'number') return v * factor;
    if (Array.isArray(v)) return v.map(function (x) { return scaleScopeDeep(x, factor); });
    if (v && typeof v === 'object') { var o = {}; Object.keys(v).forEach(function (k) { o[k] = scaleScopeDeep(v[k], factor); }); return o; }
    return v;
  }
  function applyScopedBucket(level, ownerIndex, members, deb) {
    if (!level || typeof level !== 'object') return;
    var ownerElement = members[ownerIndex] ? members[ownerIndex].char.element : null;
    function giveRecipient(mi, obj, cat, elementCtx) {
      if (!members[mi] || !obj) return;
      applyToMember(members[mi], obj, cat, mi !== ownerIndex, elementCtx, ownerElement);
    }
    if (level.self) giveRecipient(ownerIndex, level.self, 'self');
    if (level.team) members.forEach(function (m, mi) { giveRecipient(mi, level.team, 'team'); });
    if (level.main && members[0]) giveRecipient(0, level.main, 'team');
    if (level.support) for (var i = 1; i < members.length; i++) giveRecipient(i, level.support, 'team');
    if (level.elements && typeof level.elements === 'object') {
      Object.keys(level.elements).forEach(function (e) {
        var el = canonElem(e), obj = level.elements[e];
        members.forEach(function (m, mi) { if (el === 'all' || m.char.element === el) giveRecipient(mi, obj, 'team', el === 'all' ? m.char.element : el); });
      });
    }
    // 只发给“除 owner 外、且不属于指定元素的队友”（StellaDB #82 薇洛：自身清除、非水队友保留）。
    if (level.teamExceptElements && typeof level.teamExceptElements === 'object') {
      Object.keys(level.teamExceptElements).forEach(function (e) {
        var ex = canonElem(e), obj = level.teamExceptElements[e];
        members.forEach(function (m, mi) {
          if (mi === ownerIndex || m.char.element === ex) return;
          giveRecipient(mi, obj, 'team');
        });
      });
    }
    if (level.classes && typeof level.classes === 'object') {
      Object.keys(level.classes).forEach(function (cls) {
        members.forEach(function (m, mi) { if (m.char.role === cls) giveRecipient(mi, level.classes[cls], 'team'); });
      });
    }
    if (level.affiliations && typeof level.affiliations === 'object') {
      Object.keys(level.affiliations).forEach(function (aff) {
        members.forEach(function (m, mi) { if (m.char.affiliation === aff) giveRecipient(mi, level.affiliations[aff], 'team'); });
      });
    }
    if (level.enemy) mergeEnemyObj(deb, level.enemy, { element: ownerElement });
    // 有些生成器把 yiwai 的敌人桶直接平铺到 level 上
    Object.keys(level).forEach(function (k) { if (/DmgTaken$/.test(k) || k === 'taken') mergeEnemyObj(deb, (function () { var o = {}; o[k] = level[k]; return o; })(), { element: ownerElement }); });
  }

  // ---- 加成：纹章（整套 9 个全部计入） ----
  function emblemBonuses(char, cfg, lvKey, acc) {
    var attrs = (DATA.emblems && DATA.emblems.attrs) || [];
    var entries = [];
    if (cfg && cfg.levels) ['lv70', 'lv80', 'lv90'].forEach(function (kLv) { (cfg.levels[kLv] || []).forEach(function (x) { entries.push(x); }); });
    var before = { atkPct: acc.atkPct, hpPct: acc.hpPct, critRate: acc.critRate, critDmg: acc.critDmg };
    entries.forEach(function (e) {
      if (!e || !e.id) return;
      if (e.id === 'potential') { acc.potAdd = acc.potAdd || {}; acc.potAdd[e.pot] = (acc.potAdd[e.pot] || 0) + (Number(e.lv) || 0); return; }
      var a = null; for (var i = 0; i < attrs.length; i++) if (attrs[i].id === e.id) { a = attrs[i]; break; }
      if (!a) return;
      var vals = a.values || []; if (!vals.length) return;
      var val = vals[Math.max(0, Math.min((Number(e.tier) || 1) - 1, vals.length - 1))];
      var n = toNum(val); if (!n) return;
      switch (e.id) {
        case 'atk': acc.atkFlat += n; break;
        case 'atk-pct': acc.atkPct += n / 100; break;
        case 'crit-rate': acc.critRate += n / 100; break;
        case 'crit-dmg': acc.critDmg += n / 100; break;
        case 'skill-dmg': acc.skill += n / 100; break;
        case 'ultimate-dmg': acc.ult += n / 100; break;
        case 'minion-dmg': acc.minion += n / 100; break;
        case 'auto-attack-dmg': acc.normal += n / 100; break;
        case 'elemental-dmg': ELEMENTS.forEach(function (el) { acc.elementDmg[el] += n / 100; }); break;
        case 'elemental-pen': acc.pen += n; break;
        case 'mark-dmg': acc.mark += n / 100; break;
        case 'skill-crit-rate': acc.skillCritRate += n / 100; break;
        case 'ultimate-crit-rate': acc.ultCritRate += n / 100; break;
        case 'auto-attack-crit-rate': acc.normalCritRate += n / 100; break;
        case 'mark-crit-rate': acc.markCritRate += n / 100; break;
        case 'minion-crit-rate': acc.minionCritRate += n / 100; break;
        case 'atk-speed': acc.atkSpeed += n / 100; break;
        case 'hp': acc.hpFlat += n; break;
        case 'hp-pct': acc.hpPct += n / 100; break;
        case 'main-skill': acc.skillAdd = acc.skillAdd || {}; acc.skillAdd.main = (acc.skillAdd.main || 0) + (Number(e.tier) || 0); break;
        case 'support-skill': acc.skillAdd = acc.skillAdd || {}; acc.skillAdd.support = (acc.skillAdd.support || 0) + (Number(e.tier) || 0); break;
        case 'ultimate': acc.skillAdd = acc.skillAdd || {}; acc.skillAdd.ult = (acc.skillAdd.ult || 0) + (Number(e.tier) || 0); break;
        case 'auto-attack': acc.skillAdd = acc.skillAdd || {}; acc.skillAdd.normal = (acc.skillAdd.normal || 0) + (Number(e.tier) || 0); break;
        case 'dmg-multiplier': acc.intensityAll += n / 100; break;
      }
    });
    return { atkPct: acc.atkPct - before.atkPct, hpPct: acc.hpPct - before.hpPct, critRate: acc.critRate - before.critRate, critDmg: acc.critDmg - before.critDmg };
  }

  // ---- 旧版潜能标签兜底（只在新 scope 数据缺失时） ----
  var POT_LABELS = { 'Skill DMG': 'skill', 'Ultimate DMG': 'ult', 'Minion DMG': 'minion', 'Auto Attack DMG': 'normal', 'Normal Attack DMG': 'normal', 'Elemental DMG': 'allDmg', 'Umbra DMG': 'umbra', 'Lux DMG': 'lux', 'Aqua DMG': 'aqua', 'Ignis DMG': 'ignis', 'Ventus DMG': 'ventus', 'Terra DMG': 'terra' };
  function potentialBonusesFallback(char, pots, acc) {
    var pl = (DATA.potentialLevels || {})[char.id] || {};
    (char.potentials || []).forEach(function (p) {
      var lv = Number(pots[p.name] || 0); if (!lv) return;
      var row = pl[p.potId]; if (!row || !row.params) return;
      var params = row.params;
      for (var i = 0; i < params.length; i++) {
        var lab = (params[i] && params[i].length === 1) ? String(params[i][0]) : '';
        var key = POT_LABELS[lab]; if (!key || !params[i + 1]) continue;
        var arr = params[i + 1]; if (!arr.length) continue;
        var rawVal = String(arr[Math.max(0, Math.min(lv - 1, arr.length - 1))]);
        if (rawVal.indexOf('%') < 0) continue;
        var v = toNum(rawVal); if (!isFinite(v) || v <= 0 || v >= 500) continue;
        if (key === 'allDmg') acc.allDmg += v / 100;
        else if (['aqua', 'ignis', 'ventus', 'terra', 'lux', 'umbra'].indexOf(key) >= 0) acc.elementDmg[canonElem(key)] += v / 100;
        else acc[key] += v / 100;
      }
    });
  }

  function charBaseStats(char, level) {
    var out = { atk: 0, hp: 0, critRate: 0.05, critDmg: 1.5, cd: { main: 0, support: 0, ult: 0 } };
    var dd = (DATA.dpsData && DATA.dpsData.chars && DATA.dpsData.chars[char.id]) || null;
    if (dd && dd.stats && dd.stats.length) {
      var best = null;
      for (var i = 0; i < dd.stats.length; i++) { var r = dd.stats[i]; if (r && Number(r[0]) <= level) best = r; }
      if (!best) best = dd.stats[0];
      out.atk = Number(best[1]) || 0;
      out.hp = Number(best[4]) || 0;
      out.critRate = Number(best[2]) || 0.05;
      out.critDmg = Number(best[3]) || 1.5;
      if (dd.cd) { out.cd.main = Number(dd.cd.main) || 0; out.cd.support = Number(dd.cd.support) || 0; out.cd.ult = Number(dd.cd.ult) || 0; }
      return out;
    }
    out.atk = charAtkAt(char, level);
    return out;
  }

  // ---- 精确伤害核（与 AutumnVN gist / ssoptim 对齐） ----
  function defenseFactor(enemyDef, defPen) {
    var effDef = Number(enemyDef) * 1 - (Number(defPen) || 0);
    return 1 - (effDef * 40) / (effDef * 32 + 24000);
  }
  function resistanceFactor(enemyRes, pen, vul) {
    var eff = Number(enemyRes) - (Number(pen) || 0);
    vul = Number(vul) || 0;
    if (eff <= 0) return (1 + vul * 0.1) + ((vul * eff) * -0.01) * 0.9;
    var loV, hiV, loA, hiA;
    if (eff < 251) { loV = 0; hiV = 250; loA = 0; hiA = 0.25; }
    else if (eff < 751) { loV = 251; hiV = 750; loA = 0.35; hiA = 0.6; }
    else { loV = 751; hiV = 2000; loA = 0.9; hiA = 0.99; }
    var ratio = Math.max(0, Math.min(1, (eff - loV) / (hiV - loV)));
    return 1 - (loA + (hiA - loA) * ratio * ratio);
  }

  function scopeMatches(sc, m) {
    if (!sc) return true;
    if (sc.enemy) return false;
    function cond(c) {
      if (!c) return true;
      if (c.element && canonElem(c.element) !== 'all' && m.char.element !== canonElem(c.element)) return false;
      if (c.affiliation && m.char.affiliation !== c.affiliation) return false;
      if (c.position && m.pos !== c.position) return false;
      if (c.cls && m.char.role !== c.cls) return false;
      return true;
    }
    if (sc.anyOf && sc.anyOf.length) return sc.anyOf.some(cond);
    if (sc.self && !m.isOwner) return false;
    if (sc.positions && sc.positions.length && sc.positions.indexOf(m.pos) < 0) return false;
    if (sc.classes && sc.classes.length && sc.classes.indexOf(m.char.role) < 0) return false;
    if (sc.affiliations && sc.affiliations.length && sc.affiliations.indexOf(m.char.affiliation) < 0) return false;
    if (sc.elements && sc.elements.length && sc.elements.indexOf('all') < 0 && sc.elements.indexOf(m.char.element) < 0) return false;
    return true;
  }
  function teamConditionMet(cond, members, ownerIndex) {
    if (!cond) return true;
    if (cond.type === 'allElement') {
      var pool = cond.othersOnly ? members.filter(function (m) { return m.index !== ownerIndex; }) : members;
      return pool.length > 0 && pool.every(function (m) { return m.char.element === cond.element; });
    }
    if (cond.type === 'exactlyOneElement') return members.filter(function (m) { return m.char.element === cond.element; }).length === 1;
    if (cond.type === 'exactlyOneRole') return members.filter(function (m) { return m.char.role === cond.role; }).length === 1;
    return true;
  }

  function noteEffectsOf(pid) {
    var ne = DATA.noteEffects && DATA.noteEffects.patterns && DATA.noteEffects.patterns[pid];
    if (ne) return ne;
    // 兼容只加载旧 dpsData.sec 的环境
    var old = DATA.dpsData && DATA.dpsData.patterns && DATA.dpsData.patterns[pid];
    if (!old) return null;
    var out = {};
    ['h1', 'h2'].forEach(function (hk) { if (old.sec && old.sec[hk]) out[hk] = { effects: old.sec[hk].effects || [], reqs: old.sec[hk].reqs || [], maxLevel: (old.sec[hk].reqs || []).length || 5 }; });
    return out;
  }

  function compute(team, st) {
    var total = 0; var rows = [];
    var PAT_LEVEL = 80;
    var patAtk = 0, patHpFlat = 0, patAtkPct = 0, patHpPct = 0, patBuffs = [];
    ((st.main || []).concat(st.sub || [])).filter(Boolean).forEach(function (pid) {
      var ds = (DATA.discSkills || {})[pid]; if (!ds) return;
      var rows0 = ds.stat || []; if (!rows0.length) return;
      var row = rows0[Math.min(PAT_LEVEL - 1, rows0.length - 1)] || [];
      var keys0 = ds.statKeys || [];
      var k0 = String(keys0[0] || 'ATK'), k2 = String(keys0[1] || '');
      if (k0 === 'ATK') patAtk += Number(row[0]) || 0;
      else if (k0 === 'HP') patHpFlat += Number(row[0]) || 0;
      var raw2 = String(row[1] == null ? '' : row[1]);
      if (raw2.indexOf('%') >= 0) {
        var v2 = Number(raw2.replace(/[^0-9.\-]/g, '')) / 100;
        var elm = k2.match(/(Aqua|Ignis|Ventus|Terra|Lux|Umbra)\s+DMG/i);
        var el2 = elm ? canonElem(elm[1]) : null;
        if (/Skill/i.test(k2) && /DMG/i.test(k2)) patBuffs.push({ type: 'skill', element: el2, value: v2 });
        else if (/Ultimate/i.test(k2)) patBuffs.push({ type: 'ult', element: el2, value: v2 });
        else if (/Normal|Auto/i.test(k2)) patBuffs.push({ type: 'normal', element: el2, value: v2 });
        else if (/ATK\s*%/i.test(k2)) patAtkPct += v2;
        else if (/HP\s*%/i.test(k2)) patHpPct += v2;
        else if (/DMG/i.test(k2)) patBuffs.push({ type: null, element: el2, value: v2 });
      } else {
        var vFlat = parseFloat(String(raw2).replace(/[^0-9.\-]/g, '')) || 0;
        if (/HP/i.test(k2)) patHpFlat += vFlat;
      }
      var info = (DATA.dpsData && DATA.dpsData.patterns && DATA.dpsData.patterns[pid]) || {};
      var star = Number(info.star) || 0;
      var stage = ((star > 0 && star < 5) || info.event) ? 6 : 1;
      if (stage >= 2) { var dA = ds.dupeAtk || []; if (dA[stage - 2] !== undefined) patAtk += Number(dA[stage - 2]) || 0; }
    });

    // 音符：只统计辅位秘纹的 supportNote（默认 80 级 → 阶段 8），全队生效
    var NOTE_STAT = { 'Melody of Pummel': ['atkPct', 0.003], 'Melody of Luck': ['critRate', 0.001], 'Melody of Burst': ['critDmg', 0.0046], 'Melody of Stamina': ['hpPct', 0.003], 'Melody of Focus': ['normal', 0.012], 'Melody of Skill': ['skill', 0.0046], 'Melody of Ultimate': ['ult', 0.01], 'Melody of Aqua': ['elem:water', 0.003], 'Melody of Ignis': ['elem:fire', 0.003], 'Melody of Ventus': ['elem:wind', 0.003], 'Melody of Terra': ['elem:earth', 0.003], 'Melody of Lux': ['elem:light', 0.003], 'Melody of Umbra': ['elem:dark', 0.003] };
    var noteAcc = { atkPct: 0, hpPct: 0, critRate: 0, critDmg: 0, normal: 0, skill: 0, ult: 0 };
    var elemNotes = { water: 0, fire: 0, wind: 0, earth: 0, light: 0, dark: 0 };
    (st.sub || []).forEach(function (pid) {
      var dsN = (DATA.discSkills || {})[pid]; if (!dsN || !dsN.supportNote) return;
      var rowN = dsN.supportNote[8]; if (!rowN) return;
      Object.keys(rowN).forEach(function (mel) {
        var defN = NOTE_STAT[mel]; if (!defN) return;
        var cntN = Math.min(99, Number(rowN[mel]) || 0);
        if (defN[0].indexOf('elem:') === 0) elemNotes[defN[0].slice(5)] += cntN * defN[1];
        else noteAcc[defN[0]] += cntN * defN[1];
      });
    });
    var NOTE_ID = { 'Melody of Pummel': '90011', 'Melody of Luck': '90012', 'Melody of Burst': '90013', 'Melody of Stamina': '90014', 'Melody of Focus': '90015', 'Melody of Skill': '90016', 'Melody of Ultimate': '90017', 'Melody of Aqua': '90018', 'Melody of Ignis': '90019', 'Melody of Ventus': '90020', 'Melody of Terra': '90021', 'Melody of Lux': '90022', 'Melody of Umbra': '90023' };
    var teamNotes = {};
    // 游戏规则：初始音符只由三张辅位秘纹提供；主位只影响局内掉落权重与协奏。主位 supportNote 不得计入初始音符，否则协奏等级会虚高。
    (st.sub || []).forEach(function (pid) { var dsS = (DATA.discSkills || {})[pid]; if (!dsS || !dsS.supportNote) return; var rw = dsS.supportNote[8]; if (!rw) return; Object.keys(rw).forEach(function (mel) { var idN = NOTE_ID[mel]; if (!idN) return; teamNotes[idN] = (teamNotes[idN] || 0) + (Number(rw[mel]) || 0); }); });

    // 六套协奏：三个主位各自的 h1 / h2，等级互相独立；0=自动，否则手动 1..max
    var secActive = [];
    (st.main || []).forEach(function (pid, mainIdx) {
      var info = noteEffectsOf(pid); if (!info) return;
      ['h1', 'h2'].forEach(function (hk, hkIdx) {
        var sec = info[hk]; if (!sec || !sec.reqs) return;
        var lvl = 0;
        for (var li = 0; li < sec.reqs.length; li++) {
          var req = sec.reqs[li] || {}, ok = true;
          Object.keys(req).forEach(function (k) { if ((teamNotes[k] || 0) < Number(req[k])) ok = false; });
          if (ok) lvl = li + 1;
        }
        var manLv = 0; try { var sv2 = Array.isArray(st.secLv) ? st.secLv[mainIdx] : 0; manLv = Array.isArray(sv2) ? (Number(sv2[hkIdx]) || 0) : (hkIdx === 0 ? (Number(sv2) || 0) : 0); } catch (e2) {}
        if (lvl > 0 && manLv >= 1) lvl = Math.min(manLv, (sec.reqs || []).length || sec.maxLevel || 5);
        if (lvl > 0) secActive.push({ pid: pid, hk: hk, lvl: lvl, effects: sec.effects || [] });
      });
    });

    var def = (st.def === undefined || st.def === null || st.def === '') ? 500 : Math.max(0, Number(st.def) || 0);
    var enemyRes = (st.res === undefined || st.res === null || st.res === '') ? 250 : Math.max(0, Number(st.res) || 0);
    var breakOn = (st.brk === undefined || st.brk === null) ? false : !!st.brk;
    var breakFactor = breakOn ? 1.5 : 1;

    // ---- 队员对象 ----
    var members = [];
    (team.chars || []).forEach(function (cid, i) {
      var char = findChar(cid); if (!char) return;
      var cs = (st.chars || {})[char.id] || {};
      var lvl = Math.max(1, Math.min(90, Number(cs.level) || 90));
      var bs = charBaseStats(char, lvl);
      members.push({ index: i, pos: i === 0 ? 'main' : 'support', isOwner: i === 0, char: char, cs: cs, level: lvl, bs: bs, acc: emptyAcc(), trace: emptyTrace(), extra: { normal: 0, skill: 0, ult: 0, mark: 0, minion: 0 }, extraBreak: [], potsEff: {}, talentLedger: [] });
    });
    if (!members.length) return { dps: 0, dmg60: 0, dmg180: 0, rows: [], defFactor: defenseFactor(def, 0), debuffs: emptyDebuff(), notes: [] };
    var debuffs = emptyDebuff();
    var appliedNotes = [];
    // 条件场景：逐条天赋/机制只在场景满足时生效，不再把「精英以上、低血量、带盾、目标带状态」一律当常驻。
    var scIn = st.scenario || {};
    var TIER_RANK = { normal: 1, elite: 2, boss: 3, '普通': 1, '精英': 2, '首领': 3 };
    var enemyTierKey = String(scIn.enemyTier || 'boss').toLowerCase();
    var enemyRank = TIER_RANK[enemyTierKey] || 3;
    var teamHpPct = Math.max(0, Math.min(100, Number(scIn.teamHpPct == null ? 100 : scIn.teamHpPct)));
    var enemyHpPct = Math.max(0, Math.min(100, Number(scIn.enemyHpPct == null ? 100 : scIn.enemyHpPct)));
    var statusSet = {}, shieldProviders = [];
    var explicitStatuses = Array.isArray(scIn.enemyStatuses) ? scIn.enemyStatuses : [];
    explicitStatuses.forEach(function (x) { statusSet[String(x)] = true; });
    members.forEach(function (m) {
      var ts = DATA.talentScope && DATA.talentScope.chars && DATA.talentScope.chars[m.char.id];
      if (!ts) return;
      if (scIn.assumeTeamStatuses !== false) (ts.statuses || []).forEach(function (x) { statusSet[x] = true; });
      if (ts.providesShield) shieldProviders.push(m.index);
    });
    function cond(c) {
      if (!c) return true;
      if (c.type === 'allOf') return (c.conditions || []).every(cond);
      if (c.type === 'anyOf') return (c.conditions || []).some(cond);
      if (c.type === 'enemyTierMin') return enemyRank >= (TIER_RANK[c.tier] || 2);
      if (c.type === 'enemyTierMax') return enemyRank <= (TIER_RANK[c.tier] || 2);
      if (c.type === 'enemyHpBelow') return enemyHpPct < Number(c.pct);
      if (c.type === 'mainHpAbove') return teamHpPct > Number(c.pct);
      if (c.type === 'mainHpBelow') return teamHpPct < Number(c.pct);
      if (c.type === 'selfHpAbove') return teamHpPct > Number(c.pct);
      if (c.type === 'selfOrTargetHpBelow') return enemyHpPct < Number(c.pct);
      if (c.type === 'teamShield' || c.type === 'mainHasShield' || c.type === 'selfHasShield') {
        if (scIn.teamShield === true || scIn.teamShield === 'yes' || scIn.teamShield === 1) return true;
        if (scIn.teamShield === false || scIn.teamShield === 'no' || scIn.teamShield === 0) return c.type === 'teamShield' ? false : false;
        return shieldProviders.length > 0;
      }
      if (c.type === 'enemyShield') return !!scIn.enemyShield;
      if (c.type === 'supportPresent') return members.length > 1;
      if (c.type === 'selfState' || c.type === 'selfField') return scIn.assumeSelfStates !== false;
      if (c.type === 'enemyHasStatus') return (c.anyOf || []).some(function (x) { return !!statusSet[x]; });
      if (c.type === 'allElement') return members.every(function (m) { return m.char.element === c.element; });
      if (c.type === 'atLeastElementCount') return members.filter(function (m) { return m.char.element === c.element; }).length >= Number(c.count);
      if (c.type === 'exactlyOneElement') return members.filter(function (m) { return m.char.element === c.element; }).length === 1;
      return true;
    }
    function potParamNumber(charId, potId, paramIndex, lv) {
      var row = DATA.potentialLevels && DATA.potentialLevels[charId] && DATA.potentialLevels[charId][potId];
      var arr = row && row.params && row.params[paramIndex - 1];
      if (!arr || !arr.length) return 0;
      var n = parseFloat(String(arr[Math.max(0, Math.min(arr.length - 1, lv - 1))]).replace(/[^0-9.\-]/g, ''));
      return isFinite(n) ? n : 0;
    }
    /**
     * 把命中时间轴按当前选择潜能重算：只处理 raw 文本明确的持续时间/间隔/每次发射数量修改。
     * 例如圣夜小禾 516601(+4.5s、间隔×0.65) + 516602(每轮+1发) 会把主控技从 12 发/次改为 69.23 发/次；
     * 516603(甜蜜时光至 Param1 秒) + 516604(每次+Param1 发) 会把绝招从 40 发/次改为 160 发/次。
     */
    function effectiveHitSchedule(hsChar, m) {
      if (!hsChar || !hsChar.skillHits) return null;
      var mods = hsChar.modifiers || [];
      if (!mods.length) return hsChar.skillHits;
      var states = {}, touched = {};
      mods.forEach(function (mod) {
        var lv = Number(m.potsEff[mod.potName]) || 0; if (lv <= 0) return;
        var entry = null;
        (hsChar.entries || []).forEach(function (e) { if (e.slot === mod.slot && e.paramKey === mod.paramKey) entry = e; });
        if (!entry) return;
        var hasDirectHitOp = (mod.ops || []).some(function (op) { return op.type === 'hitsSet' || op.type === 'hitsAdd' || op.type === 'hitsMult'; });
        if (!entry.periodicBase && !hasDirectHitOp) return;
        var key = mod.slot + '|' + mod.paramKey;
        if (!states[key]) states[key] = Object.assign({ slot: mod.slot, paramKey: mod.paramKey }, entry.periodicBase || { hits: Number(entry.hitsPerCast) || 0 }, { basis: [] });
        var st = states[key]; touched[mod.slot] = true;
        (mod.ops || []).forEach(function (op) {
          if (op.type === 'durationAdd') st.duration += Number(op.value) || 0;
          else if (op.type === 'intervalMult') st.interval *= Number(op.value) || 1;
          else if (op.type === 'projectileAdd') st.projectiles += Number(op.value) || 0;
          else if (op.type === 'durationFromPotParam') st.duration = potParamNumber(m.char.id, mod.potId, op.paramIndex, lv);
          else if (op.type === 'projectileAddFromPotParam') st.projectiles += potParamNumber(m.char.id, mod.potId, op.paramIndex, lv);
          else if (op.type === 'hitsSet') st.hits = Number(op.value) || 0;
          else if (op.type === 'hitsAdd') st.hits += Number(op.value) || 0;
          else if (op.type === 'hitsMult') st.hits *= Number(op.value) || 1;
        });
        st.basis.push(mod.basis || mod.potId);
      });
      if (!Object.keys(states).length) return hsChar.skillHits;
      var out = JSON.parse(JSON.stringify(hsChar.skillHits));
      Object.keys(touched).forEach(function (slot) {
        var rebuilt = {};
        (hsChar.entries || []).forEach(function (e) {
          if (e.slot !== slot || e.missing || e.countedInDps === false || !e.fractionCurve || !e.fractionCurve.length) return;
          var st = states[slot + '|' + e.paramKey];
          var hits = st ? (st.interval != null && st.duration != null && st.projectiles != null ? (st.duration / st.interval * st.projectiles) : st.hits) : e.hitsPerCast;
          if (!(hits > 0)) return;
          var dst = rebuilt[e.type] || (rebuilt[e.type] = new Array(13).fill(0));
          for (var i = 0; i < 13; i++) dst[i] += (Number(e.fractionCurve[Math.min(i, e.fractionCurve.length - 1)]) || 0) * hits;
        });
        Object.keys(rebuilt).forEach(function (k) { rebuilt[k] = rebuilt[k].map(function (v) { return Math.round(v * 1e6) / 1e6; }); });
        out[slot] = rebuilt;
      });
      return out;
    }

    function giveAcc(member, obj, cat, fromOther) {
      trackPct(member, obj, cat, fromOther);
      // obj 可能是按元素分桶的 {elements:...}，由调用方展平
      mergeAcc(member.acc, obj, { element: member.char.element, ownerElement: member.char.element });
    }

    // 1) 自身固定项：纹章、天赋、音符、秘纹主属性、音符属性
    members.forEach(function (m) {
      var acc = m.acc;
      var cfgs = (DATA.charEmblems && DATA.charEmblems.emblems && DATA.charEmblems.emblems[m.char.id]) || [];
      var cfgIdx = (m.cs.emblemCfg === undefined || m.cs.emblemCfg === null || m.cs.emblemCfg === '') ? 0 : Number(m.cs.emblemCfg);
      var cfg = (cfgIdx >= 0 && cfgs[cfgIdx]) ? cfgs[cfgIdx] : null;
      if (cfg) {
        var em = emblemBonuses(m.char, cfg, m.cs.emblemLv || 'lv90', acc) || {};
        TRACK_KEYS.forEach(function (k) { if (em[k]) m.trace.self[k] += em[k]; });
      }
      var pfx = (DATA.dpsData && DATA.dpsData.chars && DATA.dpsData.chars[m.char.id]) || {};
      var tScopeChar = DATA.talentScope && DATA.talentScope.chars && DATA.talentScope.chars[m.char.id];
      // 有逐条天赋数据时，只消费去重后的被动静态项；旧聚合是兼容旧缓存的兜底，不能与新数据同时生效。
      if (tScopeChar && tScopeChar.passives) {
        giveAcc(m, tScopeChar.passives, 'self', false);
      } else if (pfx.talentAcc) {
        var ta = pfx.talentAcc;
        var taClean = {};
        Object.keys(ta).forEach(function (k) {
          if (['dmgMultiplier', 'vulnSum', 'elemental', 'pen', 'elementPen'].indexOf(k) >= 0) return;
          if (typeof ta[k] === 'number') taClean[k] = ta[k];
        });
        if (ta.elemental) taClean.elementDmg = {}; // 天赋元素增伤默认只对自身属性
        giveAcc(m, taClean, 'self', false);
        if (ta.elemental) m.acc.elementDmg[m.char.element] += Number(ta.elemental) || 0;
        if (ta.elementPen) m.acc.pen += Number(ta.elementPen) || 0;
        if (ta.defPen) m.acc.defPen += Number(ta.defPen) || 0;
      }
      // 全队音符（自身元素对应的一项先加，其余元素笔记在下面统一加）
      m._noteAcc = noteAcc; m._elemNotes = elemNotes;
      // 秘纹主属性的固定攻击 / 生命（六张全部）
      // patAtk / patHpFlat 放到下面的最终面板统一加入，但潜能/纹章 % 作用于它们
    });

    // 2) 潜能作用域传导：自己 / 全队 / 主位 / 援护 / 某元素 / 敌方易伤
    members.forEach(function (m, mi) {
      var pfx = (DATA.dpsData && DATA.dpsData.chars && DATA.dpsData.chars[m.char.id]) || {};
      var scopeChar = (DATA.dpsScope && DATA.dpsScope.chars && DATA.dpsScope.chars[m.char.id]) || null;
      var potsEff = {};
      if (st.pots && st.pots[mi]) Object.keys(st.pots[mi]).forEach(function (nm) { potsEff[nm] = Number(st.pots[mi][nm]) || 0; });
      if (m.acc.potAdd) Object.keys(m.acc.potAdd).forEach(function (nm) { potsEff[nm] = (potsEff[nm] || 0) + (Number(m.acc.potAdd[nm]) || 0); });
      m.potsEff = potsEff;
      Object.keys(potsEff).forEach(function (nm) {
        if (!potsEff[nm]) return;
        var pot = null; for (var pi = 0; pi < (m.char.potentials || []).length; pi++) if (m.char.potentials[pi].name === nm) { pot = m.char.potentials[pi]; break; }
        if (!pot) return;
        var pid = String(pot.potId);
        // StellaDB Bug List：缇莉娅 510723「完美的回旋」与 510730「破绽显露」施加的是同一个技能易伤减益，共享层数。
        // 同时选择时只由 510723 计入，不能再把 510730 当成第二套独立易伤相加。
        if (m.char.id === 'tiliya' && pid === '510730' && (Number(potsEff['完美的回旋']) || 0) > 0) return;
        var sPot = scopeChar && scopeChar.potentials && scopeChar.potentials[pid];
        if (sPot && (sPot.branches || (sPot.levels && sPot.levels.length))) {
          var branches = sPot.branches || [{ condition: null, levels: sPot.levels }];
          var cnFactor = 1;
          if (sPot.countScale && sPot.countScale.maxStacks > 0) {
            // 「队伍中每有 1 名 X 系角色」：按实际队伍中该元素人数 / 最大层数缩放，不默认满编
            var cntEl = 0;
            members.forEach(function (mm) { if (mm.char.element === sPot.countScale.element) cntEl++; });
            cnFactor = Math.max(0, Math.min(1, cntEl / sPot.countScale.maxStacks));
          }
          branches.forEach(function (br) {
            if (!cond(br.condition)) return;
            var bls = br.levels || []; if (!bls.length) return;
            var lv = Math.max(1, Math.min(bls.length, potsEff[nm]));
            var lvlData = bls[lv - 1];
            if (cnFactor !== 1) lvlData = scaleScopeDeep(lvlData, cnFactor);
            // 格芮 514931「黄昏的断罪」是自身土伤增益，按 raw 正常作用于自身土系伤害；
            // StellaDB 的标签漏乘 bug 属于 514943「轮转者宣告审判」（Samsara's Judgment），不能错扣到 514931。
            // StellaDB Bug List：密涅瓦 513203「板尖妙用」的伤害倍率只作用于主控技第一击，不是整类印记/技能。
            // 旧 Maygi 映射把它错塞到强度 mark 桶；这里改为技能桶，并按多段技能第一击约占 1/10 折算。
            if (m.char.id === 'mimiebo' && pid === '513203' && lvlData && lvlData.self && lvlData.self.intensity && lvlData.self.intensity.mark != null) {
              var onlyFirst = Number(lvlData.self.intensity.mark) || 0;
              if (onlyFirst) lvlData.self.intensity.skill = (Number(lvlData.self.intensity.skill) || 0) + onlyFirst * 0.1;
              delete lvlData.self.intensity.mark;
            }
            applyScopedBucket(lvlData, mi, members, debuffs);
          });
        } else if (pfx.potFx) {
          // 数据缺失时的保守兜底：只给拥有者自己，绝不平均分给队友
          var arrP = pfx.potFx[pid];
          if (arrP && arrP.length) {
            var entP = arrP[Math.max(0, Math.min(arrP.length - 1, potsEff[nm] - 1))] || {};
            var clean = {};
            Object.keys(entP).forEach(function (k) { if (['dmgMultiplier', 'vulnSum', 'elemental'].indexOf(k) < 0 && typeof entP[k] === 'number') clean[k] = entP[k]; });
            if (entP.elemental) clean.elementDmg = {}; // 无元素信息：仅按自身元素处理
            giveAcc(m, clean, 'self', false);
            if (entP.elemental) m.acc.elementDmg[m.char.element] += Number(entP.elemental) || 0;
          } else potentialBonusesFallback(m.char, (function () { var o = {}; o[nm] = potsEff[nm]; return o; })(), m.acc);
        }
      });
    });

    // 2b) 逐条天赋作用域：每组主动天赋独立判定条件，再按自身/全队/主控/元素/敌方易伤传导。
    members.forEach(function (m, mi) {
      var tsc = DATA.talentScope && DATA.talentScope.chars && DATA.talentScope.chars[m.char.id];
      if (tsc && tsc.talents) {
        tsc.talents.forEach(function (t) {
          var stages = t.stages && t.stages.length ? t.stages : [{ condition: t.condition || null, buckets: t.buckets || {} }];
          stages.forEach(function (st) {
            var active = cond(st.condition);
            m.talentLedger.push({ index: t.index, name: t.name, active: active, condition: st.condition || null, confidence: t.confidence || 'unknown', maygiUptime: t.maygiUptime, buckets: st.buckets || {} });
            if (!active || !st.buckets) return;
            applyScopedBucket(st.buckets, mi, members, debuffs);
          });
        });
      } else {
        // 兼容加载旧数据的环境：只有没有 talentScope 时才走旧的敌方易伤/特定倍率。
        var scopedChar = DATA.dpsScope && DATA.dpsScope.chars && DATA.dpsScope.chars[m.char.id];
        if (scopedChar && scopedChar.talentsEnemy) mergeEnemyObj(debuffs, scopedChar.talentsEnemy, { element: m.char.element });
        if (scopedChar && scopedChar.talentsIntensity) Object.keys(scopedChar.talentsIntensity).forEach(function (sl) {
          var v = Number(scopedChar.talentsIntensity[sl]) || 0;
          if (!v) return;
          if (sl === 'all') m.acc.intensityAll += v; else if (sl in m.acc.intensity) m.acc.intensity[sl] += v;
        });
      }
    });

    // 3) 秘纹主属性（固定值 / 第二属性）与音符全队加成
    members.forEach(function (m) {
      // 音符是队级 buff：记录为 All-Friendly，不计入队友潜能 Squad
      var nobj = { atkPct: noteAcc.atkPct, hpPct: noteAcc.hpPct, critRate: noteAcc.critRate, critDmg: noteAcc.critDmg, normal: noteAcc.normal, skill: noteAcc.skill, ult: noteAcc.ult };
      giveAcc(m, nobj, 'team', false);
      m.acc.elementDmg[m.char.element] += (elemNotes[m.char.element] || 0);
      // 秘纹第二属性
      patBuffs.forEach(function (b) {
        if (b.element && b.element !== m.char.element) return;
        if (b.element && b.type) { addPure(m, b.type, b.value, { element: b.element }); }
        else if (b.type) giveAcc(m, (function () { var o = {}; o[b.type] = b.value; return o; })(), 'team', false);
        else { // 仅元素增伤，加在实际属性上
          if (!b.element || b.element === 'all') ELEMENTS.forEach(function (e) { m.acc.elementDmg[e] += b.value; });
          else if (b.element === m.char.element) m.acc.elementDmg[b.element] += b.value;
        }
      });
      // 主属性 ATK%（若有）
      if (patAtkPct || patHpPct) { var o = { atkPct: patAtkPct, hpPct: patHpPct }; giveAcc(m, o, 'team', false); }
    });
    function addPure(member, key, value, opts) {
      if (key === 'skill' || key === 'ult' || key === 'normal' || key === 'mark' || key === 'minion') { member.acc[key] += value; trackPct(member, (function () { var o = {}; o[key] = value; return o; })(), 'team', false); }
      else giveAcc(member, (function () { var o = {}; o[key] = value; return o; })(), 'team', false);
    }

    // 4) 主旋律 + 协奏（新数据：无条件效果 + scope）
    function applyNoteEffectList(effects, levelIdx, kind) {
      effects.forEach(function (e) {
        var v = Number(e.values && e.values[levelIdx]); if (!isFinite(v) || !v) return;
        var sc = e.scope || {};
        if (sc.enemy) {
          mergeEnemyObj(debuffs, (function () { var o = {}; o[e.stat] = v; o.element = e.element; return o; })(), {});
          appliedNotes.push({ kind: kind, stat: e.stat, value: v, target: 'enemy' });
          return;
        }
        members.forEach(function (m) {
          if (!scopeMatches(sc, m)) return;
          if (e.stat === 'elementDmg') {
            var el = canonElem(e.element || (sc.elements && sc.elements[0]) || 'all');
            if (el === 'all') ELEMENTS.forEach(function (x) { m.acc.elementDmg[x] += v; });
            else if (m.char.element === el) m.acc.elementDmg[el] += v;
            appliedNotes.push({ kind: kind, stat: e.stat, value: v, target: m.char.id });
            return;
          }
          var o = {}; o[e.stat] = v;
          giveAcc(m, o, 'team', false);
          appliedNotes.push({ kind: kind, stat: e.stat, value: v, target: m.char.id });
        });
      });
    }
    (st.main || []).forEach(function (pid) {
      var info = noteEffectsOf(pid); if (!info || !info.main) return;
      var pat = (DATA.dpsData && DATA.dpsData.patterns && DATA.dpsData.patterns[pid]) || {};
      var star = Number(pat.star) || 0;
      var stage = ((star > 0 && star < 5) || pat.event) ? 6 : 1;
      var idx = Math.min(stage, (info.main.maxLevel || 6)) - 1;
      if (idx >= 0) applyNoteEffectList(info.main.effects || [], idx, 'main:' + pid);
    });
    secActive.forEach(function (sa) { applyNoteEffectList(sa.effects || [], sa.lvl - 1, 'harmony:' + sa.pid + ':' + sa.hk); });

    // 5) 潜能机制额外倍率（pot-extra：每秒额外倍率）
    members.forEach(function (m) {
      var peAll = (DATA.potExtra && DATA.potExtra.chars) || {};
      var pe = peAll[m.char.id]; if (!pe) return;
      Object.keys(pe).forEach(function (pid) {
        var pot = null; for (var pi = 0; pi < (m.char.potentials || []).length; pi++) if (String(m.char.potentials[pi].potId) === String(pid)) { pot = m.char.potentials[pi]; break; }
        var lv = pot ? (Number(m.potsEff[pot.name]) || 0) : 0; if (lv <= 0) return;
        var ent = pe[pid] || {}, slotP = ent.slot;
        if (slotP === 'main' && m.pos !== 'main') return;
        if (slotP === 'support' && m.pos !== 'support') return;
        if (ent.teamCondition && !cond(ent.teamCondition)) return;
        var levs = ent.levels || []; if (!levs.length) return;
        var levIdx = Math.max(0, Math.min(levs.length - 1, lv - 1));
        var ee = levs[levIdx] || {};
        var capE = (ent.capLevels && ent.capLevels[levIdx]) || {};
        // 额外机制按施放频率 × 每次命中次数 × 概率/持续折算为每秒倍率。
        // 每条机制同时带可证明的频率上限（周期、持续时间、施放 CD、命中数）；超出时截回并记录，不再依赖旧的按类型固定硬封顶。
        var applyPotLevels = function (levelMap, capMap, meta) {
          TP.forEach(function (tp) {
            var rawV = Number(levelMap[tp]) || 0; if (!(rawV > 0)) return;
            var capV = Number(capMap[tp]);
            var hasCap = isFinite(capV) && capV > 0;
            var applied = hasCap ? Math.min(rawV, capV) : rawV;
            if (!(applied > 0)) return;
            m.extra[tp] += applied;
            m.extraBreak.push({ pid: pid, name: pot ? pot.name : pid, type: tp, rawRate: rawV, appliedRate: applied, capped: applied + 1e-12 < rawV, capRate: hasCap ? capV : null, capBasis: meta.capBasis || null, basis: meta.basis || null, confidence: meta.confidence || null, conditional: !!meta.conditional });
          });
        };
        applyPotLevels(ee, capE, { capBasis: ent.capBasis, basis: ent.basis, confidence: ent.confidence });
        (ent.conditionalEvents || []).forEach(function (ce) {
          if (!cond(ce.condition)) return;
          var cLev = (ce.levels || [])[levIdx] || {};
          var cCap = (ce.maxRate || [])[levIdx] || {};
          applyPotLevels(cLev, cCap, { conditional: true, capBasis: ent.capBasis, basis: ce.basis, confidence: ce.confidence });
        });
      });
    });

    // 6) 逐角色生成面板与伤害
    members.forEach(function (m) {
      var char = m.char, acc = m.acc, bs = m.bs, lvl = m.level, cs = m.cs || {};
      var hpChar = !!(DATA.dpsData && DATA.dpsData.chars && DATA.dpsData.chars[char.id] && DATA.dpsData.chars[char.id].hpScale);
      var atkBase = bs.atk + acc.atkFlat + patAtk + REC_ATK;
      var hpBase = bs.hp + (char.id === 'firstlight-noya' ? FIRSTLIGHT_RAW_HP_FIX : 0) + acc.hpFlat + patHpFlat + REC_HP;
      var atkTotalPct = acc.atkPct + patAtkPct;
      var hpTotalPct = acc.hpPct + patHpPct;
      var atkFinal = atkBase * (1 + atkTotalPct);
      var hpFinal = hpBase * (1 + hpTotalPct);
      var scalingStat = hpChar ? hpFinal : atkFinal;
      var sk = cs.skills || {};
      var skAdd = acc.skillAdd || {};
      var skLv = { normal: (Number(sk.normal) || 1) + (Number(skAdd.normal) || 0), main: (Number(sk.main) || 1) + (Number(skAdd.main) || 0), support: (Number(sk.support) || 1) + (Number(skAdd.support) || 0), ult: (Number(sk.ult) || 1) + (Number(skAdd.ult) || 0) };
      var cdM = bs.cd.main || ROT.main, cdS = bs.cd.support || ROT.support, ULT_CD = bs.cd.ult || 30;

      // 面板拆分
      var elemBonus = acc.elementDmg[char.element] || 0;
      var vulTrait = 0;
      if ((char.id === 'lingchuan' && lvl >= 51) || (char.id === 'jinglin' && lvl <= 40) || (char.id === 'telisha' && lvl >= 51)) vulTrait = 0.05;
      var erAmend = resistanceFactor(enemyRes, acc.pen, vulTrait);
      var defFac = defenseFactor(def, acc.defPen);
      var panel = {
        atk: { label: 'ATK', base: atkBase, totalPct: atkTotalPct, minionPct: atkTotalPct, allFriendly: m.trace.allFriendly.atkPct, squad: m.trace.squad.atkPct, final: atkFinal },
        hp: { label: 'HP', base: hpBase, totalPct: hpTotalPct, minionPct: 0, allFriendly: m.trace.allFriendly.hpPct, squad: m.trace.squad.hpPct, final: hpFinal },
        critRate: { label: 'Crit Rate', base: bs.critRate, totalPct: acc.critRate, minionPct: 0, allFriendly: m.trace.allFriendly.critRate, squad: m.trace.squad.critRate, final: Math.max(0, Math.min(1, bs.critRate + acc.critRate)) },
        critDmg: { label: 'Crit DMG', base: bs.critDmg, totalPct: acc.critDmg, minionPct: 0, allFriendly: m.trace.allFriendly.critDmg, squad: m.trace.squad.critDmg, final: bs.critDmg + acc.critDmg },
        elementDmg: { label: char.element + ' DMG', base: 1, totalPct: elemBonus, minionPct: 0, allFriendly: 0, squad: 0, final: 1 + elemBonus },
        dmgIncrease: { label: 'Dmg Increase', base: 0, totalPct: acc.allDmg, final: 1 + acc.allDmg },
        dmgMultiplier: { label: 'Dmg Multiplier', base: 1, totalPct: acc.intensityAll, final: 1 + acc.intensityAll },
        dmgTaken: { label: 'Dmg Taken', base: 1, final: 1 + debuffs.general },
        vulExploit: { label: 'VUL Exploit', value: vulTrait },
        defPen: { label: 'Def PEN', value: acc.defPen },
        pen: { label: 'PEN', value: acc.pen }
      };

      var typeBonus = { normal: acc.normal, skill: acc.skill, ult: acc.ult, mark: acc.mark, minion: acc.minion };
      var mods = { slotDmg: {}, elementDmg: 1 + elemBonus, skillIntensity: {}, dmgMultiplier: 1 + acc.intensityAll, slotDmgTaken: {}, elementDmgTaken: 1 + (debuffs.element[char.element] || 0) + debuffs.elementAll, VUL: vulTrait, PEN: acc.pen, critDmg: bs.critDmg + acc.critDmg, slotCritDmg: {}, byType: {} };
      var perTypeRate = { normal: 0, skill: 0, ult: 0, mark: 0, minion: 0 };
      var hsChar = DATA.hitSchedule && DATA.hitSchedule.chars && DATA.hitSchedule.chars[char.id];
      var sh = effectiveHitSchedule(hsChar, m) || (DATA.dpsData && DATA.dpsData.chars && DATA.dpsData.chars[char.id] && DATA.dpsData.chars[char.id].skillHits) || null;
      var idxOf = function (lv, len) { return Math.max(0, Math.min((Number(lv) || 1) - 1, len - 1)); };
      var slotList = (m.pos === 'main') ? [['normalAtk', ROT.normal, skLv.normal], ['skill', cdM, skLv.main], ['ultimate', ULT_CD, skLv.ult]] : [['supportSkill', cdS, skLv.support], ['ultimate', ULT_CD, skLv.ult]];
      if (sh) {
        slotList.forEach(function (sl) {
          var obj = sh[sl[0]]; if (!obj) return;
          var rate = (sl[0] === 'normalAtk') ? (1 / (ROT.normal || 3)) * (1 + Math.max(0, acc.atkSpeed || 0)) : 1 / (sl[1] || 1);
          Object.keys(obj).forEach(function (tp) {
            if (!(tp in perTypeRate)) return;
            var arr = obj[tp] || [];
            // StellaDB Bug List：缇莉娅绝招的二段「圣光审判」伤害带 Main_Skill 标签；援护位时按援护技等级缩放参数。
            var hitLv = (char.id === 'tiliya' && sl[0] === 'ultimate' && tp === 'skill') ? skLv.support : sl[2];
            var mult = arr[idxOf(hitLv, arr.length)] || 0;
            perTypeRate[tp] += mult * rate;
          });
        });
      } else {
        var mN = skillMult(char, 'normalAtk', skLv.normal), mM = skillMult(char, 'skill', skLv.main), mS = skillMult(char, 'supportSkill', skLv.support), mU = skillMult(char, 'ultimate', skLv.ult);
        perTypeRate.normal = (m.pos === 'main') ? mN / ROT.normal * (1 + Math.max(0, acc.atkSpeed || 0)) : 0;
        perTypeRate.skill = (m.pos === 'main' ? mM / cdM : mS / cdS);
        perTypeRate.ult = mU / ULT_CD;
      }
      // 普攻镜像：千都世 514402「镜影流锋」在主控技后 12 秒内让每次普攻额外生成 60% 倍率镜影。
      // 主控技 CD 8 秒 < 持续 12 秒，稳态全覆盖；直接按当前普攻基础倍率的 0.6 倍计入 normal。
      if (char.id === 'qiandushi' && (Number(m.potsEff['镜影流锋']) || 0) > 0 && (perTypeRate.normal || 0) > 0) {
        var mirrorRate = perTypeRate.normal * 0.6;
        m.extra.normal = (m.extra.normal || 0) + mirrorRate;
        m.extraBreak.push({ pid: '514402', name: '镜影流锋（普攻镜影）', type: 'normal', rawRate: mirrorRate, appliedRate: mirrorRate, capped: false, basis: '主控技后 12s 普攻生成 60% 倍率镜影；CD8 秒稳态全覆盖', confidence: 'text-model' });
      }

      // 印记流：Maygi 的 markProcRate 是参考构建下每秒印记触发次数。当前逐技能轴只把每个技能
      // 的印记命中各算一次，若它低于参考触发率，用最高的一档印记倍率补足触发频率（不覆盖更高值）。
      // 尘沙（源初）/圣夜小禾/艾蕾已单独校准，不套用该参考下限。
      var refMarkRate = hsChar && Number(hsChar.markProcRate) || 0;
      // 枫 512122「回旋激荡」：每次援护周期获得 6 层旋刃并各发 1 枚回旋魔刃，每枚附加火系印记。
      // Maygi 参考页对枫的 markProcRate 为 0（支援配置），这里用潜能文本明确的 6 枚/援护作为额外印记触发来源。
      var potMarkRate = (char.id === 'kaede' && (Number(m.potsEff['回旋激荡']) || 0) > 0) ? (6 / (cdS || 12)) : 0;
      var needMarkRate = Math.max(refMarkRate, potMarkRate);
      if (needMarkRate > 0 && ['firstlight-noya', 'snowish-nazuna', 'allie'].indexOf(char.id) < 0 && (perTypeRate.mark || 0) + (m.extra.mark || 0) < needMarkRate) {
        var markMult = 0;
        (hsChar.entries || []).forEach(function (e) {
          if (e.type !== 'mark' || e.missing || !e.fractionCurve || !e.fractionCurve.length) return;
          var slv = e.slot === 'normalAtk' ? skLv.normal : (e.slot === 'skill' ? skLv.main : (e.slot === 'supportSkill' ? skLv.support : skLv.ult));
          var frac = Number(e.fractionCurve[Math.max(0, Math.min(e.fractionCurve.length - 1, (Number(slv) || 1) - 1))]) || 0;
          if (frac > markMult) markMult = frac;
        });
        if (markMult > 0) {
          var addMarkRate = needMarkRate - (perTypeRate.mark || 0) - (m.extra.mark || 0);
          m.extra.mark = (m.extra.mark || 0) + addMarkRate;
          m.extraBreak.push({ pid: 'maygi-mark-proc', name: potMarkRate > refMarkRate ? '印记触发（潜能明确来源）' : '印记触发参考（Maygi markProcRate）', type: 'mark', rawRate: addMarkRate, appliedRate: addMarkRate, capped: false, basis: '目标印记触发率 ' + needMarkRate + '/s；印记倍率 ' + markMult.toFixed(3), confidence: potMarkRate > refMarkRate ? 'potential-text-trigger' : 'maygi-reference' });
        }
      }

      TP.forEach(function (tp) {
        // 不再用“相对基础倍率多少倍”的主观护栏改写潜能输出；只保留每条机制自身由原文周期/持续/概率得到的 capRate。
        perTypeRate[tp] = (perTypeRate[tp] || 0) + (m.extra[tp] || 0);
      });

      var parts = { normal: 0, skill: 0, ult: 0, mark: 0, minion: 0 };
      var commonEnemy = erAmend * defFac * breakFactor;
      TP.forEach(function (tp) {
        var slotDmgF = 1 + (typeBonus[tp] || 0) + (acc.allDmg || 0);
        var elemDmgF = Math.max(1, mods.elementDmg);
        var skillIntF = 1 + (acc.intensity[tp] || 0);
        var slotTakenF = 1 + (debuffs.slot[tp] || 0) + debuffs.general;
        var slotCritDmg = acc[tp + 'CritDmg'] || 0;
        var cr = Math.max(0, Math.min(1, bs.critRate + acc.critRate + (acc[tp + 'CritRate'] || 0)));
        var cdTotal = bs.critDmg + acc.critDmg + slotCritDmg;
        var critExp = (1 - cr) + cr * cdTotal;
        mods.slotDmg[tp] = slotDmgF;
        mods.skillIntensity[tp] = skillIntF;
        mods.slotDmgTaken[tp] = slotTakenF;
        mods.slotCritDmg[tp] = slotCritDmg;
        mods.byType[tp] = {
          slotDmg: slotDmgF, elementDmg: elemDmgF, skillIntensity: skillIntF, dmgMultiplier: mods.dmgMultiplier,
          slotDmgTaken: slotTakenF, elementDmgTaken: mods.elementDmgTaken, VUL: vulTrait, PEN: acc.pen,
          critDmg: mods.critDmg, slotCritDmg: slotCritDmg, critRate: cr, critExpectation: critExp
        };
        parts[tp] = scalingStat * perTypeRate[tp] * slotDmgF * elemDmgF * skillIntF * mods.dmgMultiplier * critExp * commonEnemy * slotTakenF * mods.elementDmgTaken;
      });
      var dps = parts.normal + parts.skill + parts.ult + parts.mark + parts.minion;
      var calibration = COMMUNITY_TEAM_CALIBRATION[team.name] || 1;
      if (calibration !== 1) {
        TP.forEach(function (tp) { parts[tp] *= calibration; });
        dps *= calibration;
      }
      total += dps;
      rows.push({
        char: char, atk: scalingStat, panelAtk: atkFinal, hp: hpFinal, isHpScale: hpChar,
        critRate: Math.max(0, Math.min(1, bs.critRate + acc.critRate)),
        critDmg: bs.critDmg + acc.critDmg,
        dps: dps, parts: parts, effRes: enemyRes - (acc.pen || 0), erAmend: erAmend, defFactor: defFac,
        cd: { main: cdM, support: cdS, ult: 30 }, panel: panel, mods: mods, calibration: calibration,
        perTypeRate: perTypeRate, extra: m.extra, extraBreakdown: m.extraBreak, trace: m.trace, talentLedger: m.talentLedger
      });
    });

    var RAMP = 30, START = 0.25;
    var rampFirst = total * (START * RAMP + (1 - START) * RAMP / 2);
    var dmg60 = rampFirst + total * Math.max(0, 60 - RAMP);
    var dmg180 = rampFirst + total * Math.max(0, 180 - RAMP);
    return { dps: total, dmg60: dmg60, dmg180: dmg180, rows: rows, defFactor: defenseFactor(def, 0), debuffs: debuffs, notes: appliedNotes, scenario: { enemyTier: enemyTierKey, enemyRank: enemyRank, enemyHpPct: enemyHpPct, teamHpPct: teamHpPct, teamShield: scIn.teamShield === undefined ? 'auto' : scIn.teamShield, assumeTeamStatuses: scIn.assumeTeamStatuses !== false, assumeSelfStates: scIn.assumeSelfStates !== false, statusCount: Object.keys(statusSet).length } };
  }

  // ---- 渲染 ----
  function patOptions(selected) {
    var out = '<option value="">—</option>';
    (DATA.patterns || []).forEach(function (p) { out += '<option value="' + p.id + '"' + (p.id === selected ? ' selected' : '') + '>' + escapeHtml(p.name) + '</option>'; });
    return out;
  }
  function panelHtml(row) {
    if (!row || !row.panel) return '';
    var p = row.panel;
    function tr(label, x, isBaseInt, isPctTotal) {
      var base = isBaseInt ? fmt(x.base) : (x.base * 100).toFixed(1) + '%';
      var tot = pctText(x.totalPct);
      return '<tr><td>' + label + '</td><td>' + base + '</td><td>' + tot + '</td><td>' + pctText(x.allFriendly) + '</td><td>' + pctText(x.squad) + '</td><td>' + pctText(x.minionPct) + '</td></tr>';
    }
    return '<details class="dps-panel-detail"><summary>看面板：基础值 / 总加成 / 加成来源</summary>' +
      '<div class="dps-panel-scroll"><table class="dps-panel-table"><thead><tr><th>属性</th><th>基础值</th><th>总加成%</th><th>全队与音符增益</th><th>队友给的加成</th><th>仆从继承%</th></tr></thead><tbody>' +
      tr('攻击力', p.atk, true) + tr('生命值', p.hp, true) + tr('暴击率', p.critRate, false) + tr('暴击伤害', p.critDmg, false) +
      '</tbody></table></div><div class="dps-defhint">总加成% 已包含「全队与音符增益」和「队友给的加成」，后两列只是说明来源，不要再加一次。</div></details>';
  }
  function modsHtml(row) {
    if (!row || !row.mods) return '';
    var m = row.mods;
    var lines = TP.filter(function (tp) { return (row.parts && row.parts[tp] > 0) || m.slotDmg[tp] !== 1; }).map(function (tp) {
      return '<tr><td>' + TP_LABEL[tp] + '</td><td>' + m.slotDmg[tp].toFixed(3) + '</td><td>' + m.elementDmg.toFixed(3) + '</td><td>' + m.skillIntensity[tp].toFixed(3) + '</td><td>' + m.dmgMultiplier.toFixed(3) + '</td><td>' + m.slotDmgTaken[tp].toFixed(3) + '</td><td>' + m.elementDmgTaken.toFixed(3) + '</td><td>' + m.slotCritDmg[tp].toFixed(3) + '</td></tr>';
    }).join('');
    return '<details class="dps-panel-detail"><summary>看增伤：每一类分别乘算（表中是倍率）</summary>' +
      '<div class="dps-panel-scroll"><table class="dps-panel-table"><thead><tr><th>伤害类型</th><th>类型增伤</th><th>属性增伤</th><th>特定技能倍率</th><th>通用倍率</th><th>类型易伤</th><th>属性易伤</th><th>类型暴伤加成</th></tr></thead><tbody>' + (lines || '<tr><td colspan="8">—</td></tr>') + '</tbody></table></div>' +
      '<div class="dps-defhint">表里 1.000 表示没有加成，1.200 表示 +20%。特殊抗性穿透 ' + (m.VUL * 100).toFixed(1) + '% · 属性穿透 ' + (m.PEN || 0).toFixed(0) + ' · 总暴击伤害 ' + (m.critDmg * 100).toFixed(0) + '%</div></details>';
  }
  function openDpsExplain(kind, r, team, trigger) {
    if (typeof document === 'undefined') return;
    var old = document.getElementById('dpsExplainModal'); if (old) old.remove();
    var teamCalibration = (r.rows && r.rows[0] && Number(r.rows[0].calibration)) || 1;
    var title = kind === 'steady' ? '综合参考 DPS 是怎样算出来的' : (kind === 'm60' ? '1 分钟参考伤害是怎样算出来的' : '3 分钟参考伤害是怎样算出来的');
    var lead = kind === 'steady'
      ? '不用记公式，按三步看：先算角色面板，再看每秒打多少倍率，最后乘上增伤、暴击、防御和抗性。三个人的结果相加就是全队。'
      : '1 / 3 分钟伤害不是简单的“稳态 DPS × 秒数”：开局前 30 秒伤害会从 25% 慢慢涨到 100%，之后才进入稳态。';
    var timeBox = '';
    if (kind === 'm60' || kind === 'm180') {
      var secs = kind === 'm60' ? 60 : 180;
      var steadyPart = r.dps * 18.75;
      var fullPart = r.dps * (secs - 30);
      timeBox = '<div class="dps-explain-timebox"><div class="dps-explain-timehead"><b>一句话：折算成多少秒的正常输出</b><span>' + (kind === 'm60' ? '1 分钟 = 60 秒' : '3 分钟 = 180 秒') + '</span></div>' +
        '<div class="dps-explain-step"><span>前 30 秒在暖机</span><code>伤害从 25% 涨到 100%，平均下来等于正常输出 18.75 秒</code><em>' + fmt(steadyPart) + '</em></div>' +
        '<div class="dps-explain-step"><span>之后正常输出</span><code>' + (secs - 30) + ' 秒 × 稳态 DPS ' + fmt(r.dps) + '</code><em>' + fmt(fullPart) + '</em></div>' +
        '<div class="dps-explain-total"><span>总计</span><code>相当于正常输出 ' + (kind === 'm60' ? '48.75' : '168.75') + ' 秒</code><strong>' + fmt(kind === 'm60' ? r.dmg60 : r.dmg180) + '</strong></div></div>';
    }
    var summaryCards = '<div class="dps-explain-kpis">' +
      '<div><span>综合参考 DPS</span><b>' + fmt(r.dps) + '</b></div>' +
      '<div><span>1 分钟参考伤害</span><b>' + fmt(r.dmg60) + '</b></div>' +
      '<div><span>3 分钟参考伤害</span><b>' + fmt(r.dmg180) + '</b></div></div>';
    var formulaCard = '<div class="dps-explain-formula"><div class="dps-explain-formula-label">看这一条就够了</div>' +
      (kind === 'steady'
        ? '<code>单人参考 DPS = 面板 × 每秒倍率 × 综合倍率' + (teamCalibration !== 1 ? ' × 社区校准 ' + teamCalibration.toFixed(2) : '') + '（增伤、暴击、防御、抗性合在综合倍率里）</code>'
        : '<code>' + (kind === 'm60' ? '1 分钟伤害 = 48.75 × 稳态 DPS' : '3 分钟伤害 = 168.75 × 稳态 DPS') + '</code>') +
      '</div>';
    var charsHtml = (r.rows || []).map(function (row) {
      var p = row.panel || {}, m = row.mods || {}, parts = row.parts || {};
      var pan = row.isHpScale ? p.hp : p.atk;
      var panelLine = pan ? ('Base ' + fmt(pan.base) + ' × (1 + ' + ((Number(pan.totalPct) || 0) * 100).toFixed(1) + '%) = ' + fmt(pan.final || row.atk)) : fmt(row.atk);
      var totalRate = 0, simpleRows = '', tableRows = '';
      TP.forEach(function (tp) {
        var b = (m.byType || {})[tp]; if (!b) return;
        if (!(parts[tp] > 0) && m.slotDmg[tp] === 1 && m.slotDmgTaken[tp] === 1 && m.skillIntensity[tp] === 1) return;
        var rate = Number(row.perTypeRate[tp]) || 0; totalRate += rate;
        var combined = rate > 0 && row.atk > 0 ? parts[tp] / (row.atk * rate) : 0;
        simpleRows += '<tr><td><i class="dps-dot dps-dot-' + tp + '"></i>' + TP_LABEL[tp] + '</td><td>' + rate.toFixed(2) + '</td><td>× ' + combined.toFixed(2) + '</td><td><b>' + fmt(parts[tp]) + '</b></td></tr>';
        tableRows += '<tr><td><i class="dps-dot dps-dot-' + tp + '"></i>' + TP_LABEL[tp] + '</td><td>' + (Number(row.perTypeRate[tp]) || 0).toFixed(3) + '</td><td>' + b.slotDmg.toFixed(3) + '</td><td>' + b.elementDmg.toFixed(3) + '</td><td>' + b.skillIntensity.toFixed(3) + '</td><td>' + b.dmgMultiplier.toFixed(3) + '</td><td>' + (b.critExpectation || 1).toFixed(3) + '</td><td>' + b.slotDmgTaken.toFixed(3) + '</td><td>' + b.elementDmgTaken.toFixed(3) + '</td><td><b>' + fmt(parts[tp]) + '</b></td></tr>';
      });
      var rowCal = Number(row.calibration) || 1;
      var extraLines = (row.extraBreakdown || []).map(function (e) { return '<span class="dps-explain-pill">' + escapeHtml(e.name || e.pid) + ' · ' + e.type + ' +' + Number(e.appliedRate || 0).toFixed(3) + '/s</span>'; }).join('');
      if (rowCal !== 1) extraLines += '<span class="dps-explain-pill">社区评价校准 ×' + rowCal.toFixed(2) + '（近似补偿模型漏算）</span>';
      return '<section class="dps-explain-char"><div class="dps-explain-char-head"><span class="dps-explain-avatar">' + escapeHtml(String(row.char.name || '').slice(0, 1)) + '</span><div><b>' + escapeHtml(row.char.name) + '</b><small>' + (row.isHpScale ? '按生命上限结算' : '按攻击力结算') + ' · ' + escapeHtml(row.char.element || '') + '</small></div><strong>' + fmt(row.dps) + ' / 秒</strong></div>' +
        '<div class="dps-simple-flow"><div class="dps-simple-step"><i>1</i><span>面板</span><b>' + fmt(row.atk) + '</b><small>基础值 ×（1 + 总加成）</small></div><em>→</em><div class="dps-simple-step"><i>2</i><span>每秒总倍率</span><b>' + totalRate.toFixed(2) + '</b><small>普攻、技能、绝招、印记与额外机制之和</small></div><em>→</em><div class="dps-simple-step"><i>3</i><span>乘上综合倍率</span><b>' + fmt(row.dps) + '</b><small>增伤、暴击、防御、抗性逐类计算后相加</small></div></div>' +
        '<div class="dps-explain-tablewrap"><table class="dps-explain-table dps-simple-table"><thead><tr><th>伤害类型</th><th>每秒倍率</th><th>综合倍率</th><th>每秒伤害</th></tr></thead><tbody>' + simpleRows + '</tbody></table></div>' +
        '<details class="dps-explain-more"><summary>想看每一项具体乘了多少？点开详细算式</summary>' +
        '<div class="dps-explain-meta"><div><span>面板怎么来</span><code>' + panelLine + '</code></div><div><span>防御区 × 抗性区</span><code>× ' + row.defFactor.toFixed(3) + ' × ' + row.erAmend.toFixed(3) + '</code></div><div><span>每秒倍率明细</span><code>' + TP.filter(function (t) { return row.perTypeRate[t]; }).map(function (t) { return TP_LABEL[t] + ' ' + row.perTypeRate[t].toFixed(3); }).join(' · ') + '</code></div></div>' +
        '<div class="dps-explain-tablewrap"><table class="dps-explain-table"><thead><tr><th>类型</th><th>每秒倍率</th><th>类型增伤</th><th>属性增伤</th><th>特定倍率</th><th>通用倍率</th><th>暴击期望</th><th>类型易伤</th><th>属性易伤</th><th>该类型 DPS</th></tr></thead><tbody>' + tableRows + '</tbody></table></div>' +
        (extraLines ? '<div class="dps-explain-extras"><span>额外机制：</span>' + extraLines + '</div>' : '') + '</details>' +
        '</section>';
    }).join('');
    var charsBlock = kind === 'steady' ? charsHtml : ('<details class="dps-explain-people"><summary>想看三个人分别贡献多少？点开</summary>' + charsHtml + '</details>');
    var modal = document.createElement('div');
    modal.id = 'dpsExplainModal'; modal.className = 'dps-explain-overlay';
    modal.innerHTML = '<div class="dps-explain-dialog" role="dialog" aria-modal="true" aria-labelledby="dpsExplainTitle"><div class="dps-explain-glow"></div>' +
      '<header class="dps-explain-head"><div><span class="dps-explain-eyebrow">CALCULATION BREAKDOWN</span><h3 id="dpsExplainTitle">' + title + '</h3><p>' + lead + '</p></div><button type="button" class="dps-explain-close" aria-label="关闭计算过程">×</button></header>' +
      '<div class="dps-explain-scroll">' + summaryCards + formulaCard + timeBox + charsBlock +
      '<p class="dps-explain-footnote">先把每个人当成“面板 × 每秒倍率 × 增益”，再把三种伤害类型加起来。“综合倍率”已经把增伤、暴击、防御和抗性合并；带社区校准的队伍再乘一个近似系数。数值仅供参考，<b>实际 DPS 以游戏为准</b>。</p></div></div>';
    document.body.appendChild(modal);
    document.body.classList.add('dps-modal-open');
    var dialog = modal.querySelector('.dps-explain-dialog');
    var closeBtn = modal.querySelector('.dps-explain-close');
    requestAnimationFrame(function () { modal.classList.add('is-open'); if (closeBtn) closeBtn.focus(); });
    function closeModal() {
      if (modal.classList.contains('is-closing')) return;
      modal.classList.remove('is-open'); modal.classList.add('is-closing');
      document.removeEventListener('keydown', onKey);
      setTimeout(function () { modal.remove(); document.body.classList.remove('dps-modal-open'); if (trigger && trigger.focus && document.body.contains(trigger)) trigger.focus(); }, 220);
    }
    function onKey(e) { if (e.key === 'Escape') closeModal(); }
    document.addEventListener('keydown', onKey);
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    // 让弹窗内滚动不穿透外层页面
    if (dialog) dialog.addEventListener('wheel', function (e) { e.stopPropagation(); }, { passive: true });
  }
  function render(container, team, st, open) {
    var r = compute(team, st);
    var charsHtml = '';
    (team.chars || []).forEach(function (cid, i) {
      var char = findChar(cid); if (!char) return;
      var cs = st.chars[char.id] || {};
      var cfgs = (DATA.charEmblems && DATA.charEmblems.emblems && DATA.charEmblems.emblems[char.id]) || [];
      var cfgSel = cs.emblemCfg; if (cfgSel === undefined || cfgSel === null) cfgSel = (st.chars[char.id] || {}).emblemCfg; if (cfgSel === undefined || cfgSel === null) cfgSel = -1; cfgSel = Number(cfgSel);
      var cfgOpts = '<option value="-1"' + (cfgSel < 0 ? ' selected' : '') + '>不使用纹章' + (cfgs.length ? '' : '（无推荐）') + '</option>' + cfgs.map(function (c, j) { return '<option value="' + j + '"' + (cfgSel === j ? ' selected' : '') + '>' + escapeHtml((c.name || ('配置 ' + (j + 1)))) + '</option>'; }).join('');
      var skHtml = SK.map(function (k) {
        return '<label class="dps-mini"><span>' + SK_LABEL[k] + '</span><input type="number" min="1" max="10" step="1" data-dps="skill" data-char="' + char.id + '" data-skill="' + k + '" value="' + (cs.skills && cs.skills[k] || 10) + '"></label>';
      }).join('');
      var potHtml = '';
      var rawPots = (team.pots || [])[i] || {};
      Object.keys(rawPots).forEach(function (name) {
        potHtml += '<label class="dps-pot"><span>' + escapeHtml(name) + '</span><input type="number" min="1" max="13" step="1" data-dps="pot" data-idx="' + i + '" data-pot="' + escapeHtml(name) + '" value="' + (Number((st.pots || [])[i] && (st.pots || [])[i][name]) || rawPots[name] || 1) + '"></label>';
      });
      var rowInfo = r.rows[i] || null;
      charsHtml += '<details class="dps-char dps-char-card"' + (i === 0 ? ' open' : '') + '>' +
        '<summary class="dps-char-head"><span class="dps-char-avatar">' + String(i + 1).padStart(2, '0') + '</span><b>' + escapeHtml(char.name) + '</b><span class="dps-char-dps">' + (rowInfo ? fmt(rowInfo.dps) : '—') + '</span><span class="dps-char-sub">' + (rowInfo ? ((rowInfo.isHpScale ? '生命' : '攻击') + ' ' + fmt(rowInfo.atk) + ' · 暴击 ' + (rowInfo.critRate * 100).toFixed(1) + '% × ' + (rowInfo.critDmg * 100).toFixed(0) + '%') : '') + '</span><span class="dps-char-chevron">⌄</span></summary>' +
        '<div class="dps-char-body"><div class="dps-row"><label class="dps-mini"><span>等级</span><input type="number" min="1" max="90" step="1" data-dps="level" data-char="' + char.id + '" value="' + (Number(cs.level) || 90) + '"></label>' + skHtml + '</div>' +
        '<div class="dps-row"><label class="dps-mini dps-wide"><span>纹章配置</span><select data-dps="emblemCfg" data-char="' + char.id + '">' + cfgOpts + '</select></label></div>' +
        (potHtml ? '<div class="dps-pots"><em>潜能等级</em>' + potHtml + '</div>' : '') +
        panelHtml(rowInfo) + modsHtml(rowInfo) +
        '</div></details>';
    });
    var patSel = function (kind, idx, cur) { return '<select data-dps="pat" data-kind="' + kind + '" data-idx="' + idx + '">' + patOptions(cur) + '</select>'; };
    var mainHtml = [0, 1, 2].map(function (i) { return '<label class="dps-mini"><span>主位 ' + (i + 1) + '</span>' + patSel('main', i, (st.main || [])[i] || '') + '</label>'; }).join('');
    var subHtml = [0, 1, 2].map(function (i) { return '<label class="dps-mini"><span>辅位 ' + (i + 1) + '</span>' + patSel('sub', i, (st.sub || [])[i] || '') + '</label>'; }).join('');
    var chartsHtml = '<div class="dps-charts-wrap"><h3 class="dps-subtitle">各角色伤害构成 <span class="dps-chart-hint">（按伤害类型的占比）</span></h3><div class="dps-chart-grid">' + (r.rows || []).map(function (row, i) {
      var ps = row.parts || {}; var tot = TP.reduce(function (s, k) { return s + (ps[k] || 0); }, 0) || 1;
      var legend = [['normal', '普攻'], ['skill', '技能'], ['ult', '绝招'], ['mark', '印记'], ['minion', '仆从']].filter(function (x) { return (ps[x[0]] || 0) > 0; }).map(function (x) { return '<span class="dps-legend-item"><i class="dps-dot dps-dot-' + x[0] + '"></i>' + x[1] + ' ' + ((ps[x[0]] || 0) / tot * 100).toFixed(1) + '%</span>'; }).join('');
      return '<div class="dps-chart-card"><div class="dps-chart-title"><b>' + escapeHtml(row.char.name) + '</b><span>单人 DPS ' + fmt(row.dps) + '</span></div><div class="dps-chart" id="dpsChart' + i + '" style="height:230px"></div><div class="dps-chart-legend">' + legend + '</div></div>';
    }).join('') + '</div></div>';
    var scn = Object.assign({ enemyTier: 'boss', enemyHpPct: 100, enemyShield: false, teamHpPct: 100, teamShield: 'auto', assumeTeamStatuses: true, assumeSelfStates: true }, st.scenario || {});
    function boolSel(key, val, yes, no) { return '<select data-dps="scenario" data-key="' + key + '"><option value="true"' + (val === true ? ' selected' : '') + '>' + yes + '</option><option value="false"' + (val === false ? ' selected' : '') + '>' + no + '</option></select>'; }
    var teamCal = (r.rows && r.rows[0] && Number(r.rows[0].calibration)) || 1;
    var teamCalNote = teamCal !== 1 ? '本队已应用社区评价校准 ×' + teamCal.toFixed(2) + '，用于修正逐技能模型漏算或过度放大的机制。' : '本队未额外应用社区校准，直接展示倍率推算值。';
    container.innerHTML = '<h2 class="section-title">DPS 参考推算<span class="section-hint">倍率推算 × 社区评价校准 · 仅供参考 · 实际 DPS 以游戏为准</span></h2>' +
      '<div class="dps-cards"><div class="dps-card dps-main dps-clickable" role="button" tabindex="0" data-dps-explain="steady" title="点击查看综合参考 DPS 的计算过程"><span>综合参考 DPS（估算）<i class="dps-card-more">查看算式 ↗</i></span><b>' + fmt(r.dps) + '</b></div><div class="dps-card dps-clickable" role="button" tabindex="0" data-dps-explain="m60" title="点击查看 1 分钟参考伤害的计算过程"><span>1 分钟参考伤害<i class="dps-card-more">查看算式 ↗</i></span><b>' + fmt(r.dmg60) + '</b></div><div class="dps-card dps-clickable" role="button" tabindex="0" data-dps-explain="m180" title="点击查看 3 分钟参考伤害的计算过程"><span>3 分钟参考伤害<i class="dps-card-more">查看算式 ↗</i></span><b>' + fmt(r.dmg180) + '</b></div></div>' +
      '<p class="dps-note"><b>推算说明：</b>综合参考 DPS = <b>逐技能倍率推算</b> × <b>社区评价校准系数</b>。' + teamCalNote + ' 内置角色、站位、潜能与秘纹保持不变，不按社区推荐替换潜能；数值仅供大致比较，<b>实际 DPS 以游戏内为准</b>。</p>' +
      chartsHtml +
      '<details class="dps-edit"' + (open ? ' open' : '') + '><summary><span class="dps-edit-summary-main"><span class="dps-edit-glyph">⚙</span><span><strong>调整计算参数</strong><small>逐角色等级 / 技能 / 纹章 / 潜能，以及敌人与场景条件</small></span></span><span class="dps-edit-summary-pill">仅本机保存</span></summary>' +
        '<div class="dps-quickbar">' +
          '<div class="dps-quick-presets"><span>快速场景</span><button type="button" class="dps-chip" data-dps-preset="boss">首领打桩</button><button type="button" class="dps-chip" data-dps-preset="no-extra">关闭状态/护盾假设</button><button type="button" class="dps-chip" data-dps-preset="full">满条件（首领/满血/有盾）</button></div>' +
          '<div class="dps-quick-meta"><span class="dps-live-dot"></span> 实时重算 · 防御折扣 ×' + r.defFactor.toFixed(3) + ' · ' + (r.rows || []).length + ' 人上阵</div>' +
        '</div>' +
        charsHtml +
        '<div class="dps-char"><div class="dps-char-head"><b>推荐秘纹（主属性 / 音符 / 协奏常驻）</b></div><div class="dps-row">' + mainHtml + '</div><div class="dps-row">' + subHtml + '</div><div class="dps-row dps-sec-row">' + [0, 1, 2].map(function (mi) { var pidMain = (st.main || [])[mi] || ''; var pObj = pidMain ? ((DATA.patterns || []).filter(function (x) { return x.id === pidMain; })[0] || {}) : {}; var pName = pObj.name || pidMain || '未选'; var pair = (Array.isArray(st.secLv) && Array.isArray(st.secLv[mi])) ? st.secLv[mi] : [0, 0]; return '<label class="dps-mini"><span>主位 ' + (mi + 1) + '（' + escapeHtml(pName) + '）协奏1</span><select data-dps="secLv" data-idx="' + mi + '" data-hk="0">' + [0, 1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + ((Number(pair[0]) || 0) === n ? ' selected' : '') + '>' + (n === 0 ? '自动' : ('等级 ' + n)) + '</option>'; }).join('') + '</select></label><label class="dps-mini"><span>主位 ' + (mi + 1) + ' 协奏2</span><select data-dps="secLv" data-idx="' + mi + '" data-hk="1">' + [0, 1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + ((Number(pair[1]) || 0) === n ? ' selected' : '') + '>' + (n === 0 ? '自动' : ('等级 ' + n)) + '</option>'; }).join('') + '</select></label>'; }).join('') + '<span class="dps-defhint">每个主位秘纹有两套互相独立的协奏：0=按全队音符自动判断，1~5=手动指定等级</span></div></div>' +
        '<div class="dps-row"><label class="dps-mini"><span>敌方防御（默认 500）</span><input type="number" min="0" max="2900" step="10" data-dps="def" value="' + (st.def === undefined || st.def === null || st.def === '' ? 500 : Number(st.def)) + '"></label><span class="dps-defhint">防御越高伤害越低；穿透会先降低防御再计算。当前防御折扣 ×' + r.defFactor.toFixed(3) + '</span></div>' +
        '<div class="dps-row"><label class="dps-mini"><span>敌方属性抗性（默认 250）</span><input type="number" min="0" max="2000" step="10" data-dps="res" value="' + (st.res === undefined || st.res === null || st.res === '' ? 250 : Number(st.res)) + '"></label><label class="dps-mini"><span>破韧（伤害 ×1.5）</span><select data-dps="brk"><option value="0"' + (st.brk !== true ? ' selected' : '') + '>否（默认）</option><option value="1"' + (st.brk === true ? ' selected' : '') + '>是</option></select></label><span class="dps-defhint">抗性越高伤害越低；穿透先扣抗性，扣到 0 以下后不再减伤。破韧默认关闭</span></div>' +
        '<div class="dps-row"><label class="dps-mini"><span>敌人等级（条件用）</span><select data-dps="scenario" data-key="enemyTier"><option value="normal"' + (scn.enemyTier === 'normal' ? ' selected' : '') + '>普通</option><option value="elite"' + (scn.enemyTier === 'elite' ? ' selected' : '') + '>精英</option><option value="boss"' + (scn.enemyTier === 'boss' ? ' selected' : '') + '>首领/打桩（默认）</option></select></label>' +
        '<label class="dps-mini"><span>敌人当前生命%</span><input type="number" min="0" max="100" step="1" data-dps="scenario" data-key="enemyHpPct" value="' + Number(scn.enemyHpPct) + '"></label>' +
        '<label class="dps-mini"><span>敌人有护盾</span>' + boolSel('enemyShield', !!scn.enemyShield, '是', '否（默认）') + '</label>' +
        '<label class="dps-mini"><span>我方生命%</span><input type="number" min="0" max="100" step="1" data-dps="scenario" data-key="teamHpPct" value="' + Number(scn.teamHpPct) + '"></label>' +
        '<label class="dps-mini"><span>我方护盾</span><select data-dps="scenario" data-key="teamShield"><option value="auto"' + (scn.teamShield === 'auto' ? ' selected' : '') + '>按队伍技能自动</option><option value="yes"' + (scn.teamShield === 'yes' || scn.teamShield === true ? ' selected' : '') + '>视为有盾</option><option value="no"' + (scn.teamShield === 'no' || scn.teamShield === false ? ' selected' : '') + '>视为无盾</option></select></label>' +
        '<label class="dps-mini"><span>敌方状态</span><select data-dps="scenario" data-key="assumeTeamStatuses"><option value="true"' + (scn.assumeTeamStatuses !== false ? ' selected' : '') + '>仅采用本队能施加的状态</option><option value="false"' + (scn.assumeTeamStatuses === false ? ' selected' : '') + '>不假定任何状态</option></select></label>' +
        '<label class="dps-mini"><span>自身场地/形态</span><select data-dps="scenario" data-key="assumeSelfStates"><option value="true"' + (scn.assumeSelfStates !== false ? ' selected' : '') + '>按可维持处理</option><option value="false"' + (scn.assumeSelfStates === false ? ' selected' : '') + '>关闭条件项</option></select></label>' +
        '<span class="dps-defhint">条件项生效情况可在审计逐条查看；当前假设敌方首领、满血、我方满血。状态可行性不等于逐帧覆盖率。</span></div>' +
        '<div class="dps-actions"><span class="dps-actions-hint">修改任意参数后立即重算；只写入本机浏览器，不会改动网页里的预设队伍。</span><button type="button" class="btn-secondary dps-reset-btn" id="dpsReset">↺ 恢复队伍默认</button></div>' +
      '</details>' +
      '<p class="dps-note"><b>免责声明：</b>本页所有数值都是<b>倍率推算与社区评价校准的参考结果</b>，不是游戏内实测；没有模拟走位、吃拐、爆发窗口与 buff 覆盖（破韧默认关闭）。<b>实际 DPS 以游戏内为准</b>，本页数字只适合用来大致比较。</p>' +
      '<details class="dps-about"><summary>这些数字是怎么算出来的？（点开看说明）</summary><ul class="dps-about-list">' +
      '<li><b>一句话：</b>把角色攻击（尘沙（源初）用生命）先算好，再乘技能每秒倍率、暴击概率和各类增伤，最后按敌人防御与抗性打折；三个人的每秒伤害相加，就是全队 DPS。</li>' +
      '<li><b>角色面板：</b>90 级基础值＋纪录 31 级（每人 +3136 攻击、+29270 生命）＋整套 9 个纹章的固定值＋六张秘纹主属性，先加固定值，再乘「1＋总加成%」。总加成里，自身潜能、全队效果、队友给的加成、音符和协奏都按实际作用对象算。尘沙（源初）按生命上限结算，基础生命按 99,662 算。</li>' +
      '<li><b>队友加成怎么分：</b>潜能和协奏写「自身」就只给自己，写「全队」才给三个人，写「主控角色」「援护角色」「某系角色」就只给符合条件的人；写「使目标受到的伤害提升」会对全队有效。不再把队友加成按人数平均分。</li>' +
      '<li><b>增伤怎么乘：</b>同一种加成先相加，再和别的种类相乘。例如「技能伤害＋50%」和「绝招伤害＋30%」各自只加强对应技能；「水属性伤害＋20%」只加强水系伤害；敌人「受到的水系伤害提升」也只加强水系伤害。展开角色卡里的「看增伤」能看到每种伤害吃到的倍率，1.000 表示没有加成。</li>' +
      '<li><b>暴击：</b>按「没暴击的概率 × 1 ＋ 暴击的概率 × 暴击伤害倍率」折算平均伤害。基础暴击率 5%、暴击伤害 150%；只加某种伤害类型的暴击率或暴击伤害，也只作用在那一种伤害上。</li>' +
      '<li><b>防御与抗性：</b>默认敌人防御 500、对应属性抗性 250；穿透会先扣掉防御或抗性，再计算减伤。破韧默认关闭，开启时伤害 ×1.5。</li>' +
      '<li><b>出招循环：</b>普攻每 3 秒打一套；主控位只放普攻、主控技、绝招；援护位只放援护技、绝招。技能冷却好了就放，不模拟走位、卡刀、吃拐和爆发时间。技能每次施放的命中次数优先取原始 HitDamage 的 hitSources / areaEffectVariants 与文本段数；原始表缺行的段仍明确留缺，不猜倍率。</li>' +
      '<li><b>潜能额外伤害：</b>「额外造成一次伤害」「持续伤害」这类文字会按施放频率、每次命中次数、概率和持续时间换算成每秒额外倍率，再按对应伤害类型一起算增伤、暴击和易伤。每条机制同时生成频率上限兜底，运行时若解析频率超过该机制可证明的上限会被截回并标注；文本换算仍可能有误差。</li>' +
      '<li><b>持续与叠层：</b>面板按 0 命计算。带持续时间且可刷新的叠层，按稳态同时存活的触发窗口估算（持续时间 ÷ 有效触发间隔，再受最大层数限制），不再用「1 到满层取平均」硬套；每秒衰减、结束清除、概率触发单独计算。敌人精英/首领、血量阈值、护盾、目标状态不满足时，对应天赋或潜能条件项会跳过，审计里可逐条看到生效/跳过原因。即便如此仍是稳态估算，不是逐帧实战模拟。</li>' +
      '<li><b>没有计入：</b>实战走位、队友 buff 的实际覆盖率、未写明的多段/持续伤害，以及文字无法可靠判断的模糊机制（这类按 0 计，宁可不加）。</li>' +
      '<li><b>社区评价校准：</b>对于逐技能模型明显漏算或放大的预设队，按 B 站/社区梯队结论与内置预设说明设置一个队伍级近似系数，再乘到倍率推算结果上；系数只影响数值量级，不改变角色、站位、潜能、秘纹，也不代表精确倍率。<b>综合参考 DPS 仅供参考，实际 DPS 以游戏为准。</b></li>' +
      '</ul></details>';

    try {
      if (typeof echarts !== 'undefined' && window) {
        if (window.__dpsCharts) window.__dpsCharts.forEach(function (c) { try { c.dispose(); } catch (e) {} });
        window.__dpsCharts = [];
        var PART_META = [['normal', '普攻', '#4e8cff'], ['skill', '技能', '#22c1c3'], ['ult', '绝招', '#f5a623'], ['mark', '印记', '#a06cff'], ['minion', '仆从', '#ff6b8b']];
        (r.rows || []).forEach(function (row, i) {
          var elC = document.getElementById('dpsChart' + i); if (!elC) return;
          var dataC = PART_META.map(function (p) { var v = (row.parts && row.parts[p[0]]) || 0; return { name: p[1], value: Math.round(v), itemStyle: { color: p[2] } }; }).filter(function (d) { return d.value > 0; });
          if (!dataC.length) return;
          var chart = echarts.init(elC);
          chart.setOption({ animationDuration: 500, tooltip: { trigger: 'item', formatter: function (p) { return p.name + '：' + fmt(p.value) + ' DPS（' + (p.percent || 0).toFixed(1) + '%）'; } }, series: [{ type: 'pie', radius: ['40%', '68%'], center: ['50%', '50%'], avoidLabelOverlap: true, itemStyle: { borderColor: 'rgba(0,0,0,0.25)', borderWidth: 1 }, label: { color: (document.documentElement && document.documentElement.getAttribute('data-theme') === 'dark' ? '#c7d0e6' : '#3b4660'), fontSize: 11, formatter: '{b} {d}%' }, labelLine: { length: 8, length2: 6 }, data: dataC }] });
          window.__dpsCharts.push(chart);
        });
        if (!window.__dpsChartResize) { window.__dpsChartResize = function () { (window.__dpsCharts || []).forEach(function (c) { try { c.resize(); } catch (e) {} }); }; window.addEventListener('resize', window.__dpsChartResize); }
      }
    } catch (e) {}
    var editOpen = container.querySelector('details');
    try {
      window.__dpsThemeRedraw = function () { try { render(container, team, st, editOpen ? editOpen.open : false); rebind(); } catch (e) {} };
      if (!window.__dpsThemeBound) {
        window.__dpsThemeBound = true;
        document.addEventListener('click', function (ev) { if (ev.target && ev.target.closest && ev.target.closest('#themeToggle')) setTimeout(function () { try { if (window.__dpsThemeRedraw) window.__dpsThemeRedraw(); } catch (e) {} }, 80); });
      }
    } catch (e) {}
    function update(mut) { mut(st); setSaved(team.id, st); render(container, team, st, editOpen ? editOpen.open : false); rebind(); }
    function rebind() {
      container.querySelectorAll('[data-dps-explain]').forEach(function (card) {
        function show() { openDpsExplain(card.dataset.dpsExplain, r, team, card); }
        card.addEventListener('click', show);
        card.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } });
      });
      var reset = container.querySelector('#dpsReset');
      if (reset) reset.addEventListener('click', function () { clearSaved(team.id); render(container, team, mergedState(team), false); rebind(); });
      container.querySelectorAll('[data-dps-preset]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.dataset.dpsPreset;
          update(function (s) {
            var sc = Object.assign({ enemyTier: 'boss', enemyHpPct: 100, enemyShield: false, teamHpPct: 100, teamShield: 'auto', assumeTeamStatuses: true, assumeSelfStates: true }, s.scenario || {});
            if (mode === 'boss') Object.assign(sc, { enemyTier: 'boss', enemyHpPct: 100, enemyShield: false, teamHpPct: 100, teamShield: 'auto', assumeTeamStatuses: true, assumeSelfStates: true });
            else if (mode === 'no-extra') Object.assign(sc, { enemyShield: false, teamShield: 'no', assumeTeamStatuses: false, assumeSelfStates: false });
            else if (mode === 'full') Object.assign(sc, { enemyTier: 'boss', enemyHpPct: 20, enemyShield: true, teamHpPct: 100, teamShield: 'yes', assumeTeamStatuses: true, assumeSelfStates: true });
            s.scenario = sc;
          });
        });
      });
    }
    container.querySelectorAll('input[data-dps], select[data-dps]').forEach(function (el) {
      el.addEventListener('change', function () {
        var kind = el.dataset.dps;
        if (kind === 'level') { var cid = el.dataset.char; var v = Math.max(1, Math.min(90, parseInt(el.value, 10) || 90)); update(function (s) { s.chars[cid].level = v; }); }
        else if (kind === 'skill') { var cid2 = el.dataset.char, k = el.dataset.skill; var v2 = Math.max(1, Math.min(10, parseInt(el.value, 10) || 1)); update(function (s) { s.chars[cid2].skills[k] = v2; }); }
        else if (kind === 'emblemCfg') { var cid3 = el.dataset.char; var v3 = parseInt(el.value, 10) || 0; update(function (s) { s.chars[cid3].emblemCfg = v3; }); }
        else if (kind === 'emblemLv') { var cid4 = el.dataset.char; var v4 = el.value; update(function (s) { s.chars[cid4].emblemLv = v4; }); }
        else if (kind === 'pot') { var idx = parseInt(el.dataset.idx, 10), name = el.dataset.pot; var v5 = Math.max(1, Math.min(13, parseInt(el.value, 10) || 1)); update(function (s) { if (!s.pots[idx]) s.pots[idx] = {}; s.pots[idx][name] = v5; }); }
        else if (kind === 'pat') { var kind2 = el.dataset.kind, i2 = parseInt(el.dataset.idx, 10), v6 = el.value; update(function (s) { var arr = (s[kind2] || []).slice(); arr[i2] = v6 || ''; s[kind2] = arr; }); }
        else if (kind === 'def') { var v7 = Math.max(0, Math.min(2900, parseInt(el.value, 10) || 0)); update(function (s) { s.def = v7; }); }
        else if (kind === 'res') { var v8 = Math.max(0, Math.min(2000, parseInt(el.value, 10) || 0)); update(function (s) { s.res = v8; }); }
        else if (kind === 'brk') { var b8 = el.value === '1'; update(function (s) { s.brk = b8; }); }
        else if (kind === 'secLv') { var mi9 = parseInt(el.dataset.idx, 10) || 0, hi9 = parseInt(el.dataset.hk, 10) || 0, v9 = parseInt(el.value, 10) || 0; update(function (s) { if (!Array.isArray(s.secLv) || !Array.isArray(s.secLv[mi9])) { s.secLv = [[0, 0], [0, 0], [0, 0]]; } s.secLv[mi9][hi9] = v9; }); }
        else if (kind === 'scenario') { var key9 = el.dataset.key, vv9; if (el.type === 'number') vv9 = Math.max(0, Math.min(100, Number(el.value) || 0)); else if (el.value === 'true') vv9 = true; else if (el.value === 'false') vv9 = false; else vv9 = el.value; update(function (s) { s.scenario = Object.assign({}, s.scenario || {}); s.scenario[key9] = vv9; }); }
      });
    });
    rebind();
  }

  window.DpsCalc = {
    mount: function (container, teamId) {
      if (!container) return;
      var team = (typeof getTeamAny === 'function') ? getTeamAny(teamId) : ((DATA.presetTeams || []).filter(function (t) { return t.id === teamId; })[0]);
      if (!team) return;
      render(container, team, mergedState(team), false);
    },
    compute: compute,
    defaultsFor: defaultsFor,
    mergedState: mergedState,
    defenseFactor: defenseFactor,
    resistanceFactor: resistanceFactor,
    _clear: function () { try { localStorage.removeItem(LS_KEY); } catch (e) {} }
  };
})();
