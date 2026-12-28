/**
 * 同步自上游 65d4c50 的 assets/js/dps.js，保留计算部分。
 * 配队「打桩 · 理论伤害期望」计算器（Maygi / AutumnVN 口径）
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
import { animationCycles } from './dps-animation-cycles.mjs';

export function createEngine(DATA) {
  var SK = ['normal', 'main', 'support', 'ult'];
  var ROT = { normal: 3, main: 8, support: 15, ult: 30 };
  var BASE_CRIT = 0.05, BASE_CRIT_DMG = 1.5;
  var TP = ['normal', 'skill', 'ult', 'mark', 'minion'];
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

  function toNum(v) { var n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; }
  function pct(v) { var s = String(v); var n = parseFloat(s); if (!isFinite(n)) return 0; return s.indexOf('%') >= 0 ? n / 100 : n; }
  function findChar(id) { var a = (DATA.characters || []); for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function findPattern(id) { var a = (DATA.patterns || []); for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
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
      st.chars[char.id] = { level: 90, skills: skills, emblemCfg: ci, emblemLv: 'lv90', talent: 0 };
    });
    var rawPots = team.pots || [];
    // 普通潜能可选 1–9 档；核心潜能只有 1 档（部分核心效果在计算时改读技能等级 1–13）。
    st.pots = rawPots.map(function (p, i) {
      var ch = findChar((team.chars || [])[i]); var outP = {};
      Object.keys(p || {}).forEach(function (nm) {
        var pot = ch && (ch.potentials || []).find(function (x) { return x.name === nm; });
        var meta = pot && DATA.potentialLevels && DATA.potentialLevels[ch.id] && DATA.potentialLevels[ch.id][String(pot.potId)];
        var core = !!(pot && (pot.type === '核心潜能' || /Core$/.test(String(meta && meta.group || ''))));
        outP[nm] = Math.max(1, Math.min(core ? 1 : 9, Math.floor(Number(p[nm]) || 1)));
      });
      return outP;
    });
    return st;
  }
  function mergedState(team, saved) {
    var def = defaultsFor(team);
    if (!saved) return def;
    var out = { def: (saved.def !== undefined && saved.def !== null && saved.def !== '') ? Number(saved.def) : 500, res: (saved.res !== undefined && saved.res !== null && saved.res !== '') ? Number(saved.res) : def.res, brk: (saved.brk !== undefined ? !!saved.brk : def.brk), secLv: (function () { var sv = saved.secLv, dv = (def.secLv || [[0, 0], [0, 0], [0, 0]]); var out = []; for (var q = 0; q < 3; q++) { var a = Array.isArray(sv) ? sv[q] : (q === 0 && sv !== undefined && sv !== null ? sv : null); out.push(Array.isArray(a) ? [Number(a[0]) || 0, Number(a[1]) || 0] : [Number((dv[q] || [])[0]) || 0, Number((dv[q] || [])[1]) || 0]); } return out; })(), scenario: Object.assign({}, def.scenario, saved.scenario || {}), chars: {}, pots: (Array.isArray(saved.pots) ? saved.pots : def.pots).map(function (sp, i) { var outP = {}, dP = def.pots[i] || {}, ch = findChar((team.chars || [])[i]); Object.keys(sp || {}).forEach(function (nm) { var pot = ch && (ch.potentials || []).find(function (x) { return x.name === nm; }); var core = !!(pot && (pot.type === '核心潜能' || /Core$/.test(String((DATA.potentialLevels && DATA.potentialLevels[ch.id] && DATA.potentialLevels[ch.id][String(pot.potId)] || {}).group || '')))); var maxLv = core ? 1 : 9; outP[nm] = Object.keys(dP).length ? Math.max(1, Math.min(maxLv, Math.floor(Number(sp[nm]) || 1))) : Math.max(1, Math.min(maxLv, Math.floor(Number(sp[nm]) || 1))); }); return outP; }), main: saved.main || def.main, sub: saved.sub || def.sub };
    Object.keys(def.chars).forEach(function (cid) {
      var d = def.chars[cid], s = (saved.chars || {})[cid] || {};
      out.chars[cid] = {
        ...validCycle(s.cycle) && { cycle: s.cycle },
        level: Number(s.level) || d.level,
        talent: (function () { if (s.talent === undefined || s.talent === null || s.talent === '') return d.talent; var n = Number(s.talent); if (!isFinite(n) || n <= 0) return 0; if (n > 5) n = Math.ceil(n / 10); return Math.max(0, Math.min(5, Math.floor(n))); })(),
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
      elementAll: 0, general: 0, defFlat: 0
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
      var sl = canonSlot(key.replace(/DmgTaken$/, '').replace(/Dmg$/, '')); if (sl) deb.slot[sl] += v; else deb.general += v; return;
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
        // 潜能生成器有时把敌方增伤写作 enemy.elementDmg（按元素分桶），语义是敌方受到该元素伤害提高。
        else if (k === 'elementDmg') Object.keys(v).forEach(function (el) { var e = canonElem(el); if (deb.element[e] != null) deb.element[e] += Number(v[el]) || 0; });
        return;
      }
      if (typeof v !== 'number') {
        return;
      }
      if (/DmgTaken$/.test(k)) addEnemyNumeric(deb, k, v, obj.element || ctx.element);
      else if (k === 'defFlat') deb.defFlat += v;
      else if (/^(normal|skill|ult|mark|minion)Dmg$/.test(k)) { var es = canonSlot(k.replace(/Dmg$/, '')); if (es) deb.slot[es] += v; }
      else if (k === 'allDmg' || k === 'dmgIncrease') deb.general += v;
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
  /** talent-scope 的某些分桶用扁平点号键（elements.fire 等）；还原为 applyScopedBucket 认识的嵌套对象，避免小效果被静默忽略。 */
  function normalizeScopedBucket(buckets) {
    if (!buckets || typeof buckets !== 'object') return buckets;
    var out = {};
    Object.keys(buckets).forEach(function (k) {
      var v = buckets[k];
      var dot = k.indexOf('.');
      if (dot > 0) { var parent = k.slice(0, dot), child = k.slice(dot + 1); out[parent] = out[parent] || {}; out[parent][child] = v; }
      else out[k] = v;
    });
    return out;
  }
  function applyScopedBucket(level, ownerIndex, members, deb) {
    if (!level || typeof level !== 'object') return;
    level = normalizeScopedBucket(level);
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
    // 文本判定的复合受益对象：元素 × 职业 × 站位，可排除持有者本人（「其他风系角色」）。
    if (Array.isArray(level.filtered)) {
      level.filtered.forEach(function (f) {
        var els = f.elements || [], roles = f.roles || [], positions = f.positions || [];
        members.forEach(function (m, mi) {
          if (f.excludeOwner && mi === ownerIndex) return;
          if (els.length && els.indexOf('all') < 0 && els.indexOf(m.char.element) < 0) return;
          if (roles.length && roles.indexOf(m.char.role) < 0) return;
          if (positions.length && positions.indexOf(m.pos) < 0) return;
          giveRecipient(mi, f.stats, 'team', els.length === 1 ? els[0] : m.char.element);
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

  // JP Monster 1240001 → 6100402 → 20050011. Keep this separate from boss presets.
  const dummy = { def: 500, res: 250 };
  const weaknessDiscs = { p009: 'earth', p035: 'wind', p046: 'fire', p063: 'light', p082: 'dark', p089: 'water' };
  function validCycle(c) {
    return Number.isInteger(c?.ms) && c.ms > 0 && c.ms <= 600000 &&
      Number.isInteger(c.casts) && c.casts > 0 && c.casts <= 1000;
  }
  function attackCycle(id, custom, training) {
    if (validCycle(custom)) return { ...custom, source: 'custom' };
    const cycle = DATA.hitSchedule?.chars?.[id]?.normalCycle;
    if (validCycle(cycle)) return { ms: cycle.ms, casts: cycle.casts, source: 'measured' };
    if (training && Object.hasOwn(animationCycles, id)) return { ...animationCycles[id], source: 'animation' };
    return { ms: ROT.normal * 1000, casts: 1, source: 'estimate' };
  }
  function weaknessBonus(pid, level) {
    const value = DATA.discSkills?.[pid]?.h1?.params?.[0]?.[level - 1];
    return (parseFloat(value) || 0) / 100;
  }

  function normalHit(raw, critMultiplier) {
    return { normal: Math.floor(raw), crit: Math.floor(raw * critMultiplier) };
  }

  // ---- 天赋：5 个档位，默认 0 档；每档点亮顺序对应的 1 项完整天赋（含其 10 个被动节点与主动效果）----
  var TALENT_MAX_LEVEL = 5, TALENT_GROUPS = 5, TALENT_LEVELS_PER_GROUP = 10;
  var TALENT_ELEMENT = { Umbra: 'dark', Aqua: 'water', Ignis: 'fire', Ventus: 'wind', Terra: 'earth', Lux: 'light' };
  function talentPointsOf(cs) {
    var n = Number(cs && cs.talent);
    if (!isFinite(n) || n <= 0) return 0;
    return Math.min(TALENT_MAX_LEVEL, Math.floor(n));
  }
  function talentGroupLevels(points) {
    var out = [], tier = Math.max(0, Math.min(TALENT_MAX_LEVEL, points || 0));
    for (var i = 0; i < TALENT_GROUPS; i++) out.push(i < tier ? TALENT_LEVELS_PER_GROUP : 0);
    return out;
  }
  function rawTalentsOf(charId) {
    var raw = DATA.dpsData && DATA.dpsData.chars && DATA.dpsData.chars[charId] && DATA.dpsData.chars[charId].talents;
    return Array.isArray(raw) && raw.length ? raw : null;
  }
  function addTalentPassive(acc, type, rawValue) {
    if (!type || rawValue == null || rawValue === '') return;
    switch (type) {
      case 'ATK (base)': acc.atkFlat += toNum(rawValue); break;
      case 'DEF (base)': acc.defFlat += toNum(rawValue); break;
      case 'HP (base)': acc.hpFlat += toNum(rawValue); break;
      case 'ATK (%)': acc.atkPct += pct(rawValue); break;
      case 'HP (%)': acc.hpPct += pct(rawValue); break;
      case 'DEF (%)': acc.defPct += pct(rawValue); break;
      case 'Crit Rate (base)': acc.critRate += pct(rawValue); break;
      case 'Crit DMG (base)': acc.critDmg += pct(rawValue); break;
      case 'Skill DMG (base)': acc.skill += pct(rawValue); break;
      case 'Ultimate DMG (base)': acc.ult += pct(rawValue); break;
      case 'Auto Attack DMG (base)': acc.normal += pct(rawValue); break;
      case 'Mark DMG (base)': acc.mark += pct(rawValue); break;
      case 'Minion DMG (base)': acc.minion += pct(rawValue); break;
      default: {
        var m = /^(Umbra|Aqua|Ignis|Ventus|Terra|Lux) DMG \(base\)$/.exec(type);
        if (m) acc.elementDmg[TALENT_ELEMENT[m[1]]] += pct(rawValue);
      }
    }
  }
  /** 按总天赋等级 L 应用被动奖励：每项天赋 10 级，顺序点亮五组。 */
  function applyTalentPassives(acc, charId, points) {
    var raw = rawTalentsOf(charId); if (!raw || points <= 0) return !!raw;
    var levels = talentGroupLevels(points);
    for (var gi = 0; gi < raw.length && gi < TALENT_GROUPS; gi++) {
      var lv = levels[gi] || 0; var boosts = raw[gi] && raw[gi].boosts || [];
      for (var j = 1; j <= lv && j < boosts.length; j++) {
        var b = boosts[j] || {}; var et = (b.effectType || [])[0];
        addTalentPassive(acc, String(et || ''), (b.params || [])[0]);
      }
    }
    return true;
  }

  function compute(team, st, training = false) {
    if (training) st = { ...st, ...dummy, brk: false, scenario: {
      ...st.scenario, enemyTier: 'normal', enemyHpPct: 100, enemyShield: false
    } };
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

    // 六套协奏：三个主位各自的 h1 / h2，等级互相独立；自动/默认固定 Lv.0，只有 1..max=玩家手动指定才生效
    var secActive = [], harmonyStatus = [];
    (st.main || []).forEach(function (pid, mainIdx) {
      var info = noteEffectsOf(pid); if (!info) return;
      ['h1', 'h2'].forEach(function (hk, hkIdx) {
        var sec = info[hk]; if (!sec || !sec.reqs) return;
        // 自动档固定 Lv.0：无论辅位初始音符多少都不自动激活协奏，状态默认全部 0。
        var lvl = 0;
        var sv2 = Array.isArray(st.secLv) ? st.secLv[mainIdx] : 0; var manLv = Array.isArray(sv2) ? (Number(sv2[hkIdx]) || 0) : (hkIdx === 0 ? (Number(sv2) || 0) : 0);
        var autoLv = 0, maxLv = (sec.reqs || []).length || sec.maxLevel || 5;
        // 只有玩家手动指定 1..max 才生效；未手动选择时保持 Lv.0，不读取任何协奏效果。
        if (manLv >= 1) lvl = Math.max(1, Math.min(Math.floor(manLv), maxLv));
        harmonyStatus.push({ pid: pid, mainIdx: mainIdx, travelerId: (team.chars || [])[mainIdx] || null, hk: hk, autoLevel: autoLv, manualLevel: manLv, level: lvl, maxLevel: maxLv, active: lvl > 0, assumed: manLv >= 1 });
      if (lvl > 0) secActive.push({ pid: pid, hk: hk, mainIdx: mainIdx, lvl: lvl, assumed: manLv >= 1, effects: sec.effects || [] });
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
      // characters.json 的 role 对这两位为 null；原始游戏包 class=Versatile 即均衡，补齐后职业限定潜能才能正确判定。
      if (!char.role && (char.id === 'kaede' || char.id === 'leafia')) char = Object.assign({}, char, { role: 'balanced' });
      var cs = (st.chars || {})[char.id] || {};
      var lvl = Math.max(1, Math.min(90, Number(cs.level) || 90));
      var bs = charBaseStats(char, lvl);
      var talentPoints = talentPointsOf(cs), talentLevels = talentGroupLevels(talentPoints);
      members.push({ index: i, pos: i === 0 ? 'main' : 'support', isOwner: i === 0, char: char, cs: cs, level: lvl, bs: bs, acc: emptyAcc(), trace: emptyTrace(), extra: { normal: 0, skill: 0, ult: 0, mark: 0, minion: 0 }, extraBreak: [], potsEff: {}, talentLedger: [], talent: talentPoints, talentLevels: talentLevels, harmonyDebuffs: emptyDebuff() });
    });
    if (!members.length) return { dps: 0, dmg60: 0, dmg180: 0, rows: [], defFactor: defenseFactor(def, 0), debuffs: emptyDebuff(), notes: [], harmony: harmonyStatus };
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
      var states = {}, touched = {};
      // A shared area-effect variant can outlive the skill that creates it.
      if (training) for (const e of hsChar.entries || []) {
        if (e.confidence !== 'raw-variant-max' || e.periodicBase || !e.countedInDps) continue;
        const timing = /descDuration=([\d.]+), descInterval=([\d.]+)/.exec(e.evidence);
        if (!timing) continue;
        const hits = Math.ceil(Number(timing[1]) / Number(timing[2]));
        if (hits > 0 && hits < e.hitsPerCast) {
          states[e.slot + '|' + e.paramKey] = { slot: e.slot, paramKey: e.paramKey, hits, basis: [] };
          touched[e.slot] = true;
        }
      }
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
      // 天赋等级默认 0：不读取任何天赋被动或主动效果。玩家把等级调到 L(1..50) 后才按「5 项 × 10 级」逐级生效。
      if (m.talent > 0 && !applyTalentPassives(acc, m.char.id, m.talent) && pfx.talentAcc) {
        var ta = pfx.talentAcc, taFactor = m.talent / TALENT_MAX_LEVEL, taClean = {};
        Object.keys(ta).forEach(function (k) {
          if (['dmgMultiplier', 'vulnSum', 'elemental', 'pen', 'elementPen'].indexOf(k) >= 0) return;
          if (typeof ta[k] === 'number') taClean[k] = ta[k] * taFactor;
        });
        if (ta.elemental) taClean.elementDmg = {};
        giveAcc(m, taClean, 'self', false);
        if (ta.elemental) m.acc.elementDmg[m.char.element] += (Number(ta.elemental) || 0) * taFactor;
        if (ta.elementPen) m.acc.pen += (Number(ta.elementPen) || 0) * taFactor;
        if (ta.defPen) m.acc.defPen += (Number(ta.defPen) || 0) * taFactor;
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
      // 游戏内潜能等级上限只有 9；旧存档的 10–13 与效果叠加后的等级一律夹到 9。
      Object.keys(potsEff).forEach(function (nm) { potsEff[nm] = Math.max(0, Math.min(9, Math.floor(Number(potsEff[nm]) || 0))); });
      m.potsEff = potsEff;
      Object.keys(potsEff).forEach(function (nm) {
        if (!potsEff[nm]) return;
        var pot = null; for (var pi = 0; pi < (m.char.potentials || []).length; pi++) if (m.char.potentials[pi].name === nm) { pot = m.char.potentials[pi]; break; }
        if (!pot) return;
        var pid = String(pot.potId);
        var pmeta = DATA.potentialLevels && DATA.potentialLevels[m.char.id] && DATA.potentialLevels[m.char.id][pid];
        var corePot = pot.type === '核心潜能' || /Core$/.test(String(pmeta && pmeta.group || ''));
        if (corePot) {
          // 核心潜能本身只有一个档位；其中 max>1 的“技能成长型核心”改用对应技能等级（最高 13）。
          if (pmeta && Number(pmeta.max) > 1) {
            var skillKey = /^mainCore/.test(String(pmeta.group || '')) ? 'main' : 'support';
            var skillBase = Number(m.cs && m.cs.skills && m.cs.skills[skillKey]) || 1;
            var skillExtra = Number(m.acc && m.acc.skillAdd && m.acc.skillAdd[skillKey]) || 0;
            potsEff[nm] = Math.max(1, Math.min(13, Math.floor(skillBase + skillExtra)));
          } else potsEff[nm] = 1;
        }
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
            var lv = Math.max(1, Math.min(bls.length, potsEff[nm], 9));
            var lvlData = bls[lv - 1];
            if (cnFactor !== 1) lvlData = scaleScopeDeep(lvlData, cnFactor);
            // 格芮 514931「黄昏的断罪」是自身土伤增益，按 raw 正常作用于自身土系伤害；
            // StellaDB 的标签漏乘 bug 属于 514943「轮转者宣告审判」（Samsara's Judgment），不能错扣到 514931。
            // StellaDB Bug List：密涅瓦 513203「板尖妙用」的伤害倍率只作用于主控技第一击，不是整类印记/技能。
            // 旧 Maygi 映射把它错塞到强度 mark 桶；这里改为技能桶，并按多段技能第一击约占 1/10 折算。
            if (m.char.id === 'mimiebo' && pid === '513203' && lvlData && lvlData.self && lvlData.self.intensity && lvlData.self.intensity.mark != null) {
              lvlData = structuredClone(lvlData);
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
        tsc.talents.forEach(function (t, talentIndex) {
          var groupLevel = (m.talentLevels || [])[talentIndex] || 0;
          var strength = groupLevel > 0 ? groupLevel / TALENT_LEVELS_PER_GROUP : 0;
          var stages = t.stages && t.stages.length ? t.stages : [{ condition: t.condition || null, buckets: t.buckets || {} }];
          stages.forEach(function (st) {
            var active = strength > 0 && cond(st.condition);
            m.talentLedger.push({ index: t.index, name: t.name, level: groupLevel, enabled: strength > 0, active: active, condition: st.condition || null, confidence: t.confidence || 'unknown', maygiUptime: t.maygiUptime, buckets: st.buckets || {} });
            if (!active || !st.buckets) return;
            applyScopedBucket(strength === 1 ? st.buckets : scaleScopeDeep(st.buckets, strength), mi, members, debuffs);
          });
        });
      } else {
        // 兼容加载旧数据的环境：只有没有 talentScope 时才走旧的敌方易伤/特定倍率。
        var scopedChar = DATA.dpsScope && DATA.dpsScope.chars && DATA.dpsScope.chars[m.char.id];
        var oldTalentFactor = m.talent > 0 ? m.talent / TALENT_MAX_LEVEL : 0;
        if (scopedChar && scopedChar.talentsEnemy && oldTalentFactor > 0) mergeEnemyObj(debuffs, scaleScopeDeep(scopedChar.talentsEnemy, oldTalentFactor), { element: m.char.element });
        if (scopedChar && scopedChar.talentsIntensity && oldTalentFactor > 0) Object.keys(scopedChar.talentsIntensity).forEach(function (sl) {
          var v = (Number(scopedChar.talentsIntensity[sl]) || 0) * oldTalentFactor;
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
    /**
     * 主旋律 / 主位协奏：只要文本没有特殊限定，就是给全队的效益。
     * harmonyOwner 仅用于：该协奏所属主位的旅人，处理数据中的 self（仅本人）特例；
     * 其他对象仍按 scope 的 team / elements / classes / positions / affiliations 等作用于所有符合的队员。
     */
    function applyNoteEffectList(effects, levelIdx, kind, allowConditional, harmonyOwner) {
      effects.forEach(function (e) {
        if (e.conditional && !allowConditional) return;
        var v = Number(e.values && e.values[levelIdx]); if (!isFinite(v) || !v) return;
        var sc = e.scope || {};
        function eligible(m) {
          var cand = m;
          if (harmonyOwner && sc.self) {
            if (m !== harmonyOwner) return false;
            cand = Object.assign({}, m, { isOwner: true }); // 这里的“自身”是主位对应旅人，不是全局 1 号位
          }
          return scopeMatches(sc, cand);
        }
        if (sc.enemy) {
          if (harmonyOwner) {
            // 协奏的敌方易伤/减益：给所有满足文本限定的我方成员；无特殊限定时就是全队三人都能吃到。
            var enemyScope = Object.assign({}, sc, { enemy: false });
            members.forEach(function (m) {
              var cand = m;
              if (sc.self) { if (m !== harmonyOwner) return; cand = Object.assign({}, m, { isOwner: true }); }
              if (!scopeMatches(enemyScope, cand)) return;
              var localDeb = m.harmonyDebuffs;
              if (e.stat === 'vuln') mergeEnemyObj(localDeb, { generalDmgTaken: v }, {});
              else { var lobj = {}; lobj[e.stat] = v; lobj.element = e.element; mergeEnemyObj(localDeb, lobj, {}); }
              appliedNotes.push({ kind: kind, stat: e.stat === 'vuln' ? 'vuln' : e.stat, value: v, target: m.char.id });
            });
            return;
          }
          // 主旋律的敌方效果仍直接进入团队共享的敌方减益池。
          if (e.stat === 'vuln') {
            mergeEnemyObj(debuffs, { generalDmgTaken: v }, {});
            appliedNotes.push({ kind: kind, stat: 'vuln', value: v, target: 'enemy' });
            return;
          }
          mergeEnemyObj(debuffs, (function () { var o = {}; o[e.stat] = v; o.element = e.element; return o; })(), {});
          appliedNotes.push({ kind: kind, stat: e.stat, value: v, target: 'enemy' });
          return;
        }
        members.forEach(function (m) {
          if (!eligible(m)) return;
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
    secActive.forEach(function (sa) {
      const kind = 'harmony:' + sa.pid + ':' + sa.hk;
      const owner = members.find(function (m) { return m.index === sa.mainIdx; });
      if (!owner) return;
      // 自动等级只计无条件常驻项；玩家手动指定等级时视为触发/层数条件已满足，计入完整协奏加成。
      // 默认全队共享；数据里明确 self 的词条才只作用于该主位对应的那一位旅人。
      applyNoteEffectList(sa.effects || [], sa.lvl - 1, kind, !!sa.assumed, owner);
      const element = weaknessDiscs[sa.pid];
      const applied = sa.assumed ? sa.effects : sa.effects.filter(e => !e.conditional);
      if (training && element && sa.hk === 'h1' && !applied.some(e => e.stat === 'elementDmg')) {
        applyNoteEffectList([{ stat: 'elementDmg', element, values: [weaknessBonus(sa.pid, sa.lvl)] }], 0, kind, false, owner);
      }
    });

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
      var localDeb = m.harmonyDebuffs || emptyDebuff();
      var erAmend = resistanceFactor(enemyRes, acc.pen, vulTrait);
      // 敌方防御降低（如「使目标防御降低X点」）是全队共享减益；我方防御只影响生存，不直接增加 DPS。
      var effectiveDef = Math.max(0, Number(def) + Number(debuffs.defFlat || 0));
      var defFac = defenseFactor(effectiveDef, acc.defPen);
      var panel = {
        atk: { label: 'ATK', base: atkBase, totalPct: atkTotalPct, minionPct: atkTotalPct, allFriendly: m.trace.allFriendly.atkPct, squad: m.trace.squad.atkPct, final: atkFinal },
        hp: { label: 'HP', base: hpBase, totalPct: hpTotalPct, minionPct: 0, allFriendly: m.trace.allFriendly.hpPct, squad: m.trace.squad.hpPct, final: hpFinal },
        critRate: { label: 'Crit Rate', base: bs.critRate, totalPct: acc.critRate, minionPct: 0, allFriendly: m.trace.allFriendly.critRate, squad: m.trace.squad.critRate, final: Math.max(0, Math.min(1, bs.critRate + acc.critRate)) },
        critDmg: { label: 'Crit DMG', base: bs.critDmg, totalPct: acc.critDmg, minionPct: 0, allFriendly: m.trace.allFriendly.critDmg, squad: m.trace.squad.critDmg, final: bs.critDmg + acc.critDmg },
        elementDmg: { label: char.element + ' DMG', base: 1, totalPct: elemBonus, minionPct: 0, allFriendly: 0, squad: 0, final: 1 + elemBonus },
        dmgIncrease: { label: 'Dmg Increase', base: 0, totalPct: acc.allDmg, final: 1 + acc.allDmg },
        dmgMultiplier: { label: 'Dmg Multiplier', base: 1, totalPct: acc.intensityAll, final: 1 + acc.intensityAll },
        dmgTaken: { label: 'Dmg Taken', base: 1, final: 1 + debuffs.general + localDeb.general },
        vulExploit: { label: 'VUL Exploit', value: vulTrait },
        defPen: { label: 'Def PEN', value: acc.defPen },
        pen: { label: 'PEN', value: acc.pen }
      };

      var typeBonus = { normal: acc.normal, skill: acc.skill, ult: acc.ult, mark: acc.mark, minion: acc.minion };
      var mods = { slotDmg: {}, elementDmg: 1 + elemBonus, skillIntensity: {}, dmgMultiplier: 1 + acc.intensityAll, slotDmgTaken: {}, elementDmgTaken: 1 + (debuffs.element[char.element] || 0) + debuffs.elementAll + (localDeb.element[char.element] || 0) + localDeb.elementAll, VUL: vulTrait, PEN: acc.pen, critDmg: bs.critDmg + acc.critDmg, slotCritDmg: {}, byType: {} };
      var perTypeRate = { normal: 0, skill: 0, ult: 0, mark: 0, minion: 0 };
      var hsChar = DATA.hitSchedule && DATA.hitSchedule.chars && DATA.hitSchedule.chars[char.id];
      var sh = effectiveHitSchedule(hsChar, m) || (DATA.dpsData && DATA.dpsData.chars && DATA.dpsData.chars[char.id] && DATA.dpsData.chars[char.id].skillHits) || null;
      var idxOf = function (lv, len) { return Math.max(0, Math.min((Number(lv) || 1) - 1, len - 1)); };
      const cycle = attackCycle(char.id, cs.cycle, training);
      const normalRate = cycle.casts * 1000 / cycle.ms * (1 + Math.max(0, acc.atkSpeed || 0));
      let basicRate = 0;
      var slotList = (m.pos === 'main') ? [['normalAtk', ROT.normal, skLv.normal], ['skill', cdM, skLv.main], ['ultimate', ULT_CD, skLv.ult]] : [['supportSkill', cdS, skLv.support], ['ultimate', ULT_CD, skLv.ult]];
      if (sh) {
        slotList.forEach(function (sl) {
          var obj = sh[sl[0]]; if (!obj) return;
          var rate = (sl[0] === 'normalAtk') ? normalRate : 1 / (sl[1] || 1);
          Object.keys(obj).forEach(function (tp) {
            if (!(tp in perTypeRate)) return;
            var arr = obj[tp] || [];
            // StellaDB Bug List：缇莉娅绝招的二段「圣光审判」伤害带 Main_Skill 标签；援护位时按援护技等级缩放参数。
            var hitLv = (char.id === 'tiliya' && sl[0] === 'ultimate' && tp === 'skill') ? skLv.support : sl[2];
            var mult = arr[idxOf(hitLv, arr.length)] || 0;
            perTypeRate[tp] += mult * rate;
            if (sl[0] === 'normalAtk' && tp === 'normal') basicRate += mult * rate;
          });
        });
      } else {
        var mN = skillMult(char, 'normalAtk', skLv.normal), mM = skillMult(char, 'skill', skLv.main), mS = skillMult(char, 'supportSkill', skLv.support), mU = skillMult(char, 'ultimate', skLv.ult);
        perTypeRate.normal = (m.pos === 'main') ? mN * normalRate : 0;
        basicRate = perTypeRate.normal;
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
        var slotTakenF = 1 + (debuffs.slot[tp] || 0) + debuffs.general + (localDeb.slot[tp] || 0) + localDeb.general;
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
        const factor = scalingStat * slotDmgF * elemDmgF * skillIntF * mods.dmgMultiplier * commonEnemy * slotTakenF * mods.elementDmgTaken;
        parts[tp] = factor * perTypeRate[tp] * critExp;
      });
      var dps = parts.normal + parts.skill + parts.ult + parts.mark + parts.minion;
      var calibration = training ? 1 : COMMUNITY_TEAM_CALIBRATION[team.name] || 1;
      if (calibration !== 1) {
        TP.forEach(function (tp) { parts[tp] *= calibration; });
        dps *= calibration;
      }
      total += dps;
      rows.push({
        basicDps: perTypeRate.normal > 0 ? parts.normal * basicRate / perTypeRate.normal : 0,
        char: char, atk: scalingStat, panelAtk: atkFinal, hp: hpFinal, isHpScale: hpChar,
        critRate: Math.max(0, Math.min(1, bs.critRate + acc.critRate)),
        critDmg: bs.critDmg + acc.critDmg, talent: m.talent, talentLevels: m.talentLevels,
        dps: dps, parts: parts, effRes: enemyRes - (acc.pen || 0), erAmend: erAmend, defFactor: defFac,
        cd: { main: cdM, support: cdS, ult: 30 }, panel: panel, mods: mods, calibration: calibration,
        perTypeRate: perTypeRate, extra: m.extra, extraBreakdown: m.extraBreak, trace: m.trace, talentLedger: m.talentLedger
      });
    });

    var RAMP = training ? 0 : 30, START = 0.25;
    var rampFirst = total * (START * RAMP + (1 - START) * RAMP / 2);
    var dmg60 = rampFirst + total * Math.max(0, 60 - RAMP);
    var dmg180 = rampFirst + total * Math.max(0, 180 - RAMP);
    return { dps: total, dmg60: dmg60, dmg180: dmg180, rows: rows, defFactor: defenseFactor(def, 0), debuffs: debuffs, notes: appliedNotes, harmony: harmonyStatus, scenario: { enemyTier: enemyTierKey, enemyRank: enemyRank, enemyHpPct: enemyHpPct, teamHpPct: teamHpPct, teamShield: scIn.teamShield === undefined ? 'auto' : scIn.teamShield, assumeTeamStatuses: scIn.assumeTeamStatuses !== false, assumeSelfStates: scIn.assumeSelfStates !== false, statusCount: Object.keys(statusSet).length } };
  }

  return { defaultsFor, mergedState, compute, defenseFactor, resistanceFactor, normalHit, attackCycle }
}
