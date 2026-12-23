/**
 * build-talent-scope.js —— 天赋逐条作用域化导出
 *
 * 输出 assets/data/talent-scope.json：
 *   chars[id].passives   —— 五组天赋中重复列出的静态被动，全局去重后只计一次
 *   chars[id].talents[]  —— 每组 boost[0] 的主动天赋；逐条折算有效值并保留条件/证据
 *   chars[id].statuses   —— 该角色技能/潜能文本中可提供的状态 token（供敌方状态条件判定）
 *
 * 旧版 runtime 直接消费 talentAcc（fx 把 5 组里重复的 ATK/DEF/HP/暴伤被动全部相加），
 * 并且只补了敌方易伤与 3 条特定倍率。本文件是这些数据的唯一新来源。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const fx = require('./dps-effect-lib.js');
const H = require('./build-dps-scope.js');
const ROOT = path.join(__dirname, '..');
const D = path.join(ROOT, 'assets', 'data');
function read(n) { return JSON.parse(fs.readFileSync(path.join(D, n), 'utf8')); }
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'ss-data', 'character.json'), 'utf8'));
const pl = read('potential-levels.json');
const chars = read('characters.json').characters;
const dpsData = read('dps-data.json').chars || {};
const tables = fx.loadTables(path.join(__dirname, 'ss-data', 'EN/bin'));
const maygi = (() => { try { return read('maygi-uptime.json'); } catch (e) { return { chars: {} }; } })();
const EL = { ignis: 'fire', aqua: 'water', ventus: 'wind', terra: 'earth', lux: 'light', umbra: 'dark' };
const STAT_ATTRS = new Set(['atkFlat', 'atkPct', 'hpFlat', 'hpPct', 'defFlat', 'defPct', 'critRate', 'critDmg',
  'normalCritRate', 'skillCritRate', 'ultCritRate', 'markCritRate', 'minionCritRate',
  'normalCritDmg', 'skillCritDmg', 'ultCritDmg', 'markCritDmg', 'minionCritDmg',
  'normalDmg', 'skillDmg', 'ultDmg', 'markDmg', 'minionDmg', 'elementDmg', 'dmgMultiplier',
  'atkSpeed', 'defPen', 'elementPen', 'breakEff', 'chargeEff', 'cooldown',
  'elementDmgTaken', 'skillDmgTaken', 'ultDmgTaken', 'autoAttackDmgTaken', 'markDmgTaken', 'minionDmgTaken', 'dmgTaken']);
const ELCN = { '水': 'aqua', '火': 'ignis', '风': 'ventus', '地': 'terra', '光': 'lux', '暗': 'umbra' };
const CN_ROLE = { '主控': 'main', '辅助': 'support', '先锋': 'vanguard', '均衡': 'balanced' };

// 具名伤害的归属依据 raw paramsTooltips.damageType 或对应技能描述里的明确 "XX系<类型>伤害"。
// key = charId:potId:参数序号 或 charId:T天赋序号:参数序号；数组元素 {slot, weight?}。
const NAMED_SLOTS = {
  // 潜能 8 条旧 intensityUnknown
  'hualing:515707:2': ['ult'],           // 鲨老大：主控/援护/绝招描述均为暗系绝招伤害
  'telisha:512724:2': ['skill'],         // 浪域：水系技能伤害（hit 127524001）
  'wlsh:516024:1': ['skill'],            // 安全警告音浪：援护技支援伤害
  'firstlight-noya:516227:2': ['normal'],// 巨剑攻击 + 坠星：Auto Attack（162100001/310002/310008）
  'firstlight-noya:516230:2': ['skill'], // 长剑攻击 + 流光：Skill（162100004/005/310001）
  'leafia:516122:2': ['normal'],         // 战术制图：Auto Attack（161320002）
  'kaede:512110:4': ['normal'],          // 炽红斩：Auto Attack（121310003）
  'snowish-nazuna:516628:2': ['ult'],    // 奶油领域：Ultimate（166300012）
  // 天赋里点名技能而非整类伤害的倍率
  'firstlight-noya:T2:2': ['skill', 'normal'], // 流影光耀斩 = Skill；断罪天星坠 = Auto Attack
  'firstlight-noya:T5:1': [{ slot: 'normal', weight: 0.5 }], // 长剑/巨剑两形态互斥，按 50/50 稳态分摊，不把 21%+18% 同时叠满
  'firstlight-noya:T5:2': [{ slot: 'normal', weight: 0.5 }],
  'kaede:T2:1': ['global'],              // 文本明确「全部伤害倍率提升」
  'snowish-nazuna:T2:2': ['skill'],      // 雪愿铃铛：Skill
  'snowish-nazuna:T2:3': ['ult'],        // 奶油飞弹：Ultimate
  'snowish-nazuna:T4:1': ['skill', 'ult'], // 夏洛克重压 = Skill；甜蜜夹击 = Ultimate
  'snowish-nazuna:T5:1': ['global']      // 文本明确「造成的伤害倍率提升」
};
const PARAM_ATTRS = new Set(['dmgMultiplier']);

function addNum(dst, k, v) { if (!isFinite(v) || !v) return; dst[k] = H.round6((dst[k] || 0) + v); }
function paramText(desc) { return H.plainDesc(desc).replace(/&Param(\d+)&/g, 'P$1').replace(/\u000b/g, '\n'); }
function baseToken(s) { return String(s || '').replace(/<[^>]+>/g, '').split(/[：:]/)[0].trim(); }
function tokensIn(text) {
  const out = [];
  String(text || '').replace(/##([^#]+?)#\d*#?/g, function (_, s) { out.push(baseToken(s)); return _; });
  String(text || '').replace(/「([^」]+)」/g, function (_, s) { out.push(baseToken(s)); return _; });
  return Array.from(new Set(out.filter(Boolean)));
}

function detectCondition(text, bonus) {
  const t = String(text || '');
  let m;
  const conds = [];
  if (/精英(?:及|或)?以上|精英以上/.test(t)) conds.push({ type: 'enemyTierMin', tier: 'elite' });
  if (/普通及精英/.test(t)) conds.push({ type: 'enemyTierMax', tier: 'elite' });
  m = t.match(/主控角色生命高于\s*(\d+)%/); if (m) conds.push({ type: 'mainHpAbove', pct: Number(m[1]) });
  m = t.match(/(?:当前|自身)?生命(?:低于|不高于|少于)\s*(?:或等于)?\s*(\d+)%/);
  if (m) conds.push({ type: /主控角色/.test(t) ? 'mainHpBelow' : 'selfOrTargetHpBelow', pct: Number(m[1]) });
  m = t.match(/(?:自身|生命)高于\s*(\d+)%/); if (m) conds.push({ type: 'selfHpAbove', pct: Number(m[1]) });
  if (/主控角色(?:附带|拥有)护盾/.test(t)) conds.push({ type: 'mainHasShield' });
  else if (/(?:拥有|附带|存在)护盾/.test(t)) conds.push({ type: 'selfHasShield' });
  m = t.match(/主控角色附带「([^」]+)」/); if (m) conds.push({ type: 'mainHasStatus', name: baseToken(m[1]) });
  // 需要目标已带某状态：「对附带…的目标」「对##寒冷#1027#、##冻结#1002#的目标」
  m = t.match(/对附带?((?:##[^#]+#\d*#?、「?[^」]*」?|[^，。；目标])+?)的目标/);
  if (m) {
    const toks = tokensIn(m[1]);
    if (toks.length) conds.push({ type: 'enemyHasStatus', anyOf: toks });
  } else {
    m = t.match(/对附带(?:##[^#]+#\d*#?|「[^」]+」|[\u4e00-\u9fff]{2,8})的目标/);
    if (m) { const toks = tokensIn(m[0]); if (toks.length) conds.push({ type: 'enemyHasStatus', anyOf: toks }); }
  }
  // 自身形态/场地：稳态窗口内按存在处理，运行时可在场景中关闭 assumeSelfStates
  m = t.match(/处于##([^#]+)#\d*#?/); if (m) conds.push({ type: 'selfState', name: baseToken(m[1]), assume: true });
  m = t.match(/^##([^#]+)#\d*#?状态下/); if (m) conds.push({ type: 'selfState', name: baseToken(m[1]), assume: true });
  m = t.match(/场上存在[^。；]*?[「"]?([^「」。；，]{2,12})[」"]?(?:时|的)/);
  if (/场上存在/.test(t) && /「[^」]+」/.test(t)) conds.push({ type: 'selfField', name: tokensIn(t).filter(Boolean).join('/'), assume: true });
  if (/援护角色在场/.test(t)) conds.push({ type: 'supportPresent' });
  m = t.match(/(?:全队为|全队均为|全队都为)(水|火|风|地|光|暗)系/);
  if (m) conds.push({ type: 'allElement', element: EL[ELCN[m[1]]] });
  m = t.match(/队伍中同时存在\s*(\d+)\s*名(水|火|风|地|光|暗)系角色/);
  if (m) conds.push({ type: 'atLeastElementCount', count: Number(m[1]), element: EL[ELCN[m[2]]] });
  m = t.match(/全队仅有\s*1\s*名(水|火|风|地|光|暗)系角色/);
  if (m) conds.push({ type: 'exactlyOneElement', element: EL[ELCN[m[1]]] });
  return conds.length ? (conds.length === 1 ? conds[0] : { type: 'allOf', conditions: conds }) : null;
}

function recipientScope(text, attr) {
  if (/DmgTaken$/.test(attr)) return 'enemy';
  // 「使/让目标受到…」「该目标受到…」「其受到…」都是敌方易伤，不是施法者自身增伤
  if (/(?:使|让|令)?(?:该)?目标(?:受到|承受)[^。；]{0,24}(?:提升|提高)|其受到[^。；]{0,24}(?:提升|提高)|目标受到[^。；]{0,24}(?:提升|提高)/.test(text)) return 'enemy';
  let m = text.match(/(?:全队|队伍中|队伍内|己方|队友|我方|团队)[^。；]*?(水|火|风|地|光|暗)系角色/);
  if (m) return 'elements.' + EL[ELCN[m[1]]];
  // 「全队造成的水系伤害」仍是全队受益，元素由 bonus.element 决定，不缩成只有水系角色。
  if (/全队|队伍中|队伍内|己方|队友|我方|友方/.test(text)) {
    if (/全队(?:为|均为|都为)/.test(text)) return 'self';
    // 「其攻击力提升」承接「全队对…造成伤害时」：把这句里的其视为全队
    return 'team';
  }
  // 「如果主控角色附带护盾，枫的…」中「主控角色」只是条件；受益者是枫自己。
  if (/主控角色/.test(text) && !/^如果主控角色/.test(text.trim())) return 'main';
  if (/援护角色/.test(text) && !/在场时/.test(text)) return 'support';
  return 'self';
}

function addToBucket(bucket, attr, val, element) {
  if (attr === 'elementDmg') {
    bucket.elementDmg = bucket.elementDmg || {};
    addNum(bucket.elementDmg, EL[element] || element || 'all', val);
    return;
  }
  if (attr === 'elementDmgTaken') {
    bucket.elementDmgTaken = bucket.elementDmgTaken || {};
    addNum(bucket.elementDmgTaken, EL[element] || element || 'all', val);
    return;
  }
  addNum(bucket, attr, val);
}
function ensureBucket(buckets, key) { return buckets[key] || (buckets[key] = {}); }
function addIntensity(buckets, target, slots, val) {
  const bucket = ensureBucket(buckets, target);
  slots.forEach(function (sp) {
    const slot = typeof sp === 'string' ? sp : sp.slot;
    const weight = typeof sp === 'string' ? 1 : (sp.weight == null ? 1 : sp.weight);
    bucket.intensity = bucket.intensity || {};
    addNum(bucket.intensity, slot, val * weight);
  });
}

function maygiTalent(cid, n) {
  const rec = maygi.chars && maygi.chars[cid] && maygi.chars[cid].talents && maygi.chars[cid].talents[n];
  if (!rec) return null;
  const rows = (rec.rows || []).filter(function (r) { return isFinite(Number(r.uptime)) && Number(r.uptime) > 0; });
  if (!rows.length) return null;
  const ns = rows.map(function (r) { return Number(r.uptime); });
  const mn = Math.min.apply(null, ns), mx = Math.max.apply(null, ns);
  if (mx / mn > 1.08) return null; // 多组件覆盖不同：逐项文本模型，避免误套同一 Uptime
  return { uptime: ns.reduce(function (a, b) { return a + b; }, 0) / ns.length, rows: rows };
}

const meta = { chars: 0, talents: 0, passives: 0, duplicatePassiveRowsRemoved: 0, maygiTalent: 0, conditionalTalents: 0, unresolved: [] };
const out = { generatedAt: new Date().toISOString(), source: 'raw talent boost[0] + deduplicated passive rows + effectiveValue', meta: meta, chars: {} };

chars.forEach(function (c) {
  const r = raw[String(c.sid)];
  if (!r) return;
  const cds = (dpsData[c.id] && dpsData[c.id].cd) || { main: 10, support: 15, ult: 30 };
  const ch = { passives: {}, talents: [], statuses: [] };
  const allRes = fx.extractCharBonuses(r, pl[c.id] || {}, { tables: tables, charId: c.id, levels: {}, includeTalents: true });
  const seenPassive = new Set();
  (allRes.talents || []).forEach(function (t) {
    if (t.boostIndex === 0) return;
    const rawB = r.talent[t.groupIndex].boost[t.boostIndex] || {};
    const sig = [rawB.name || rawB.nameCN || '', JSON.stringify(rawB.params || []), JSON.stringify(rawB.effectType || [])].join('|');
    if (seenPassive.has(sig)) { meta.duplicatePassiveRowsRemoved++; return; }
    seenPassive.add(sig);
    (t.bonuses || []).forEach(function (b) {
      if (!STAT_ATTRS.has(b.attr) || b.duration || (b.stacks && b.stacks > 1)) return;
      addToBucket(ch.passives, b.attr, Number(b.value) || 0, b.element);
    });
  });
  meta.passives += Object.keys(ch.passives).length;

  for (let gi = 0; gi < (r.talent || []).length; gi++) {
    const g = r.talent[gi] || {};
    const rb = (g.boost || [])[0];
    if (!rb) continue;
    const t = (allRes.talents || []).find(function (x) { return x.groupIndex === gi && x.boostIndex === 0; });
    if (!t) continue;
    const descRaw = paramText(rb.descCN || rb.desc || '');
    const name = rb.nameCN || rb.name || g.nameCN || g.name || ('天赋 ' + (gi + 1));
    const rec = { index: gi + 1, name: name, desc: descRaw, buckets: {}, stages: [], bonuses: [], resolved: true, confidence: 'text-model', condition: null };
    const stageMap = {};
    function stageOf(cond) {
      const key = cond ? JSON.stringify(cond) : 'always';
      if (!stageMap[key]) {
        stageMap[key] = { condition: cond || null, buckets: {} };
        rec.stages.push(stageMap[key]);
      }
      return stageMap[key].buckets;
    }
    const mg = maygiTalent(c.id, gi + 1);
    if (mg) { rec.confidence = 'maygi-talent-uptime'; rec.maygiUptime = H.round6(mg.uptime); meta.maygiTalent++; }
    (t.bonuses || []).forEach(function (b) {
      if (!STAT_ATTRS.has(b.attr)) return;
      const ph = 'P' + (b.paramIndex + 1);
      const at = descRaw.indexOf(ph);
      if (at < 0) { meta.unresolved.push({ charId: c.id, talent: gi + 1, attr: b.attr, reason: '描述中无占位符 ' + ph }); return; }
      const clause = H.clauseAt(descRaw, at);
      const broad = H.broadClauseAt(descRaw, at);
      const ci = broad.indexOf(clause);
      // 条件通常在前一个逗号子句（「…时，效果」），但只在同一句内；
      // 不能扫到后面的子句，否则「生命上限提升P1，…对附带闪烁目标…P2」会把 P1 也误判为有条件。
      const condText = ci > 0 ? broad.slice(0, ci) + clause : clause;
      let v = H.effectiveValue(b, c, 'talent', descRaw, cds, null);
      if (mg) {
        // 有 Maygi 逐角色 Uptime 时：单层/满层数值按工作簿 Uptime 的语义乘算。
        const rawK = (mg.rows[0].value != null ? String(mg.rows[0].value) : '');
        const km = rawK.match(/\d+(?:\.\d+)?/g) || [];
        const k = km.length ? Math.max.apply(null, km.map(Number)) : 0;
        const per = Math.abs(Number(b.value) || 0), full = Math.abs(Number(b.valueMax != null ? b.valueMax : b.value) || 0);
        const kk = k > 1.5 ? k / 100 : k;
        const errPer = per ? Math.abs(kk - per) / Math.max(per, 1e-9) : 9;
        const errFull = full ? Math.abs(kk - full) / Math.max(full, 1e-9) : 9;
        const baseV = (mg.uptime > 1 || errPer <= errFull) ? Number(b.value) : Number(b.valueMax != null ? b.valueMax : b.value);
        v = baseV * mg.uptime;
      }
      const val = Number(v) || 0;
      if (!val) return;
      const cond = detectCondition(condText, b);
      const target = recipientScope(clause, b.attr);
      const buckets = stageOf(cond);
      const ev = { attr: b.attr, param: b.paramIndex + 1, rawValue: b.value, valueMax: b.valueMax, stacks: b.stacks || 1, duration: b.duration || null, value: H.round6(val) };
      if (b.attr === 'dmgMultiplier') {
        const manual = NAMED_SLOTS[c.id + ':T' + (gi + 1) + ':' + (b.paramIndex + 1)];
        if (!manual) {
          rec.resolved = false;
          meta.unresolved.push({ charId: c.id, talent: gi + 1, attr: 'dmgMultiplier', param: b.paramIndex + 1, desc: rgClause(rb.descCN || rb.desc || '') });
          rec.bonuses.push(Object.assign(ev, { applied: false, reason: '具名攻击类型未判定，不能放宽为整类伤害' }));
          return;
        }
        if (manual.indexOf('global') >= 0) {
          const bucket = ensureBucket(buckets, target === 'enemy' ? 'self' : target);
          bucket.intensity = bucket.intensity || {}; addNum(bucket.intensity, 'all', val);
        } else addIntensity(buckets, target, manual, val);
        ev.slots = manual;
        ev.value = H.round6(val);
      } else {
        addToBucket(ensureBucket(buckets, target), b.attr, val, b.element);
      }
      ev.target = target;
      ev.condition = cond;
      ev.evidence = clause;
      rec.bonuses.push(ev);
      if (cond) {
        if (!rec.conditions) rec.conditions = [];
        if (!rec.conditions.some(function (x) { return JSON.stringify(x) === JSON.stringify(cond); })) rec.conditions.push(cond);
      }
    });
    rec.stages.forEach(function (st) {
      Object.keys(st.buckets).forEach(function (k) { addBucketInto(rec.buckets, k, st.buckets[k]); });
    });
    if (!Object.keys(rec.buckets).length && rec.resolved) {
      // 例如只提供能量/移速等非伤害面板项，保留为显式 nonDamage，不算解析失败
      rec.resolved = false; rec.nonDamage = true;
    }
    if (rec.conditions && rec.conditions.length) { rec.condition = rec.conditions.length === 1 ? rec.conditions[0] : { type: 'allOf', conditions: rec.conditions }; meta.conditionalTalents++; }
    ch.talents.push(rec); meta.talents++;
  }

  // 状态提供方：技能 + 潜能 + 主动天赋描述中的 token，仅用于「敌方已带某状态」的可行性判断。
  const texts = [];
  ['normalAtk', 'skill', 'supportSkill', 'ultimate'].forEach(function (k) { if (r[k]) texts.push(H.plainDesc(r[k].descCN || r[k].desc || '')); });
  (c.potentials || []).forEach(function (p) { texts.push(H.plainDesc(p.desc || '')); });
  (r.talent || []).forEach(function (g) { (g.boost || []).forEach(function (b) { texts.push(H.plainDesc(b.descCN || b.desc || '')); }); });
  ch.statuses = tokensIn(texts.join('\n'));
  // 只识别“获得/生成/提供护盾”一类正面来源，供主控/自身护盾条件自动判定；可在场景里手动覆盖。
  ch.providesShield = /(?:获得|生成|提供|施加|赋予)[^。；\n]{0,28}护盾/.test(texts.join('\n'));
  out.chars[c.id] = ch; meta.chars++;
});

function rgClause(s) { return H.plainDesc(s).slice(0, 220); }
function addBucketInto(dst, key, src) {
  if (!src || typeof src !== 'object') return;
  if (!dst[key] || typeof dst[key] !== 'object') dst[key] = {};
  Object.keys(src).forEach(function (k) {
    if (src[k] && typeof src[k] === 'object') addBucketInto(dst[key], k, src[k]);
    else addNum(dst[key], k, Number(src[k]) || 0);
  });
}

fs.writeFileSync(path.join(D, 'talent-scope.json'), JSON.stringify(out), 'utf8');
console.log('talent-scope: chars ' + meta.chars + ', active talents ' + meta.talents + ', passives ' + meta.passives + ', duplicate passive rows removed ' + meta.duplicatePassiveRowsRemoved);
console.log('maygi talent uptime ' + meta.maygiTalent + ', conditional talents ' + meta.conditionalTalents + ', unresolved bonuses ' + meta.unresolved.length);
if (process.argv.indexOf('--report') >= 0) console.log(meta.unresolved);
