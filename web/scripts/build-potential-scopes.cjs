/**
 * build-dps-scope.js —— 潜能静态加成的「来源 + 作用对象」结构化导出
 *
 * 输出 assets/data/dps-scope.json：
 *   chars[siteCharId].potentials[potId].levels[等级-1] = {
 *     self, team, main, support, elements:{fire:{...}}, enemy:{...}
 *   }
 * 每个桶里是 Maygi / AutumnVN 口径的累加值。规则全部来自潜能中文描述：
 *   - 自身 / 全队 / 主控角色 / 援护角色 / 某元素角色 / 敌方受到的伤害提升；
 *   - 每个 &ParamN& 只归类它所在的逗号子句，混合潜能能正确拆开；
 *   - 描述里不存在的占位符对应项视为重复/脏数据，直接丢弃；
 *   - Dmg Multiplier 按技能类型放进 intensity，不再全局乘到所有伤害。
 */
const fs = require('fs');
const path = require('path');
// 本地增强版：只读线上原始数据与解析库，输出到合并版 data/，不改线上共享文件。
const ROOT = path.join(__dirname, '..');
const ONLINE_ROOT = path.resolve(__dirname, '..') + path.sep;
const fx = require(ONLINE_ROOT + 'tools/dps-effect-lib.js');
const raw = JSON.parse(fs.readFileSync(ONLINE_ROOT + 'tools/ss-data/character.json', 'utf8'));
const pl = JSON.parse(fs.readFileSync(ONLINE_ROOT + 'assets/data/potential-levels.json', 'utf8'));
const chars = JSON.parse(fs.readFileSync(ONLINE_ROOT + 'assets/data/characters.json', 'utf8')).characters;
const dpsData = JSON.parse(fs.readFileSync(ONLINE_ROOT + 'assets/data/dps-data.json', 'utf8')).chars || {};
let maygiUptime = { chars: {} };
try { maygiUptime = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'assets/data/maygi-uptime.json'), 'utf8')); } catch (e) {}
const tables = fx.loadTables(ONLINE_ROOT + 'tools/ss-data/EN/bin');
const ELCN = { '水': 'water', '火': 'fire', '风': 'wind', '地': 'earth', '光': 'light', '暗': 'dark' };
const ELFX = { aqua: 'water', ignis: 'fire', ventus: 'wind', terra: 'earth', lux: 'light', umbra: 'dark' };
// 具名技能倍率：按 raw paramsTooltips.damageType 与对应技能描述确认类型，不再因名字含混而整条丢弃。
// key = charId:potId:参数序号（&ParamN& 的 N）。
const NAMED_INTENSITY = {
  'hualing:515707:2': ['ult'],            // 鲨老大：暗系绝招伤害
  'telisha:512724:2': ['skill'],          // 浪域：水系技能伤害（hit 127524001）
  'wlsh:516024:1': ['skill'],             // 安全警告音浪：援护技支援伤害
  'firstlight-noya:516227:2': ['normal'], // 巨剑攻击 + 坠星：Auto Attack
  'firstlight-noya:516230:2': ['skill'],  // 长剑攻击 + 流光：Skill
  'leafia:516122:2': ['normal'],          // 战术制图：Auto Attack
  'kaede:512110:4': ['normal'],           // 炽红斩：Auto Attack
  'snowish-nazuna:516628:2': ['ult']      // 奶油领域：Ultimate
};
// 原始 fx 把句尾「持续8秒、可叠加16层」挂到伤害倍率本体上；语法上这两项修饰后面的敌方水系易伤。
// 这里只修这一条明确的修饰关系：自身技能倍率 +50% 不随 16 层线性放大；易伤组件仍走 Maygi Uptime。
const VALUE_GRAMMAR_FIXES = {
  'wlsh:516024:1': { value: 0.5, note: 'damage multiplier is not stack-scoped; stacks/duration modify the following Aqua Dmg Taken clause' }
};
const STAT_ATTRS = new Set([
  'atkFlat', 'atkPct', 'hpFlat', 'hpPct', 'defFlat', 'defPen', 'critRate', 'critDmg',
  'normalCritRate', 'skillCritRate', 'ultCritRate', 'markCritRate', 'minionCritRate',
  'normalCritDmg', 'skillCritDmg', 'ultCritDmg', 'markCritDmg', 'minionCritDmg',
  'normalDmg', 'skillDmg', 'ultDmg', 'markDmg', 'minionDmg', 'elementDmg', 'dmgMultiplier',
  'atkSpeed', 'elementPen', 'breakEff', 'chargeEff', 'cooldown',
  'elementDmgTaken', 'skillDmgTaken', 'ultDmgTaken', 'autoAttackDmgTaken', 'markDmgTaken', 'minionDmgTaken', 'dmgTaken'
]);
const meta = { chars: 0, potentials: 0, levelEntries: 0, keptBonuses: 0, droppedMissingPlaceholder: 0, enemyDebuffBonuses: 0, conditionalPotentials: 0, maygiUptimePotentials: 0, talentEnemyBonuses: 0, bucketCounts: {}, intensityUnknown: [] };

function round6(v) { return Math.round(v * 1e6) / 1e6; }
function addNum(dst, key, value) {
  if (!isFinite(value) || !value) return;
  dst[key] = round6((dst[key] || 0) + value);
}
function addNested(dst, key, value) {
  if (!dst[key] || typeof dst[key] !== 'object') dst[key] = {};
  Object.keys(value).forEach(function (k) { addNum(dst[key], k, value[k]); });
}
function addToBucket(bucket, attr, value, element) {
  if (attr === 'elementDmg') {
    if (typeof bucket.elementDmg !== 'object') bucket.elementDmg = {};
    var el = ELFX[element] || element || 'all';
    addNum(bucket.elementDmg, el, value);
    return;
  }
  if (attr === 'elementDmgTaken') {
    if (typeof bucket.elementDmgTaken !== 'object') bucket.elementDmgTaken = {};
    addNum(bucket.elementDmgTaken, ELFX[element] || element || 'all', value);
    return;
  }
  addNum(bucket, attr, value);
}
function clauseAt(desc, idx) {
  desc = String(desc || '');
  var delims = ['，', ',', '。', '；', ';', '\n'];
  var a = -1, b = desc.length;
  delims.forEach(function (d) { var p = desc.lastIndexOf(d, idx - 1); if (p > a) a = p; });
  delims.forEach(function (d) { var p = desc.indexOf(d, idx); if (p >= 0 && p < b) b = p; });
  return desc.slice(a + 1, b).trim();
}
function broadClauseAt(desc, idx) {
  desc = String(desc || '');
  var delims = ['。', '；', ';', '\n'];
  var a = -1, b = desc.length;
  delims.forEach(function (d) { var p = desc.lastIndexOf(d, idx - 1); if (p > a) a = p; });
  delims.forEach(function (d) { var p = desc.indexOf(d, idx); if (p >= 0 && p < b) b = p; });
  return desc.slice(a + 1, b).trim();
}
// ---- 文本受益对象判定（本地增强）----
// 位置：主控/援护是队伍站位；职业：先锋/均衡/辅助是旅人职业。支持两者同时限定。
function parseTargetPhrases(input) {
  var s = String(input || '').replace(/&Param\d+&/g, 'P').replace(/@@/g, '');
  var out = [], m;
  var eleRe = /(其他)?(水|火|风|地|光|暗)系([^，。；,;&]{0,26})/g;
  while ((m = eleRe.exec(s))) {
    var qual = m[3] || '';
    if (!/角色|队友|友方/.test(qual)) continue;
    var roles = [], positions = [];
    if (/先锋/.test(qual)) roles.push('vanguard');
    if (/均衡/.test(qual)) roles.push('balanced');
    if (/辅助/.test(qual)) roles.push('support');
    var head = qual.split(/角色|队友|友方/)[0];
    if (/主控/.test(head)) positions.push('main');
    if (/援护/.test(head)) positions.push('support');
    out.push({ index: m.index, end: eleRe.lastIndex, target: { type: 'filter', elements: [ELCN[m[2]]], roles: roles, positions: positions, excludeOwner: !!m[1] } });
  }
  var roleRe = /(?:先锋|均衡|辅助)(?:(?:和|及|与|、)(?:先锋|均衡|辅助))*(?:角色|队友|友方)/g;
  while ((m = roleRe.exec(s))) {
    if (out.some(function (x) { return m.index >= x.index && m.index < x.end; })) continue;
    var rr = [], tok; var tr = /先锋|均衡|辅助/g;
    while ((tok = tr.exec(m[0]))) rr.push({ 先锋: 'vanguard', 均衡: 'balanced', 辅助: 'support' }[tok[0]]);
    out.push({ index: m.index, end: roleRe.lastIndex, target: { type: 'filter', elements: [], roles: rr, positions: [], excludeOwner: false } });
  }
  var posRe = /(主控|援护)(?:角色|队友|友方)/g;
  while ((m = posRe.exec(s))) {
    if (out.some(function (x) { return m.index >= x.index && m.index < x.end; })) continue;
    out.push({ index: m.index, end: posRe.lastIndex, target: { type: 'filter', elements: [], roles: [], positions: [m[1] === '主控' ? 'main' : 'support'], excludeOwner: false } });
  }
  return out.sort(function (a, b) { return a.index - b.index; });
}
function ownerAliases(c) {
  var names = [], n = String((c && c.name) || '');
  if (n) names.push(n);
  var mm = /^(.+?)[（(](.+?)[）)]$/.exec(n);
  if (mm) { names.push(mm[2] + mm[1]); names.push(mm[1]); }
  return names.filter(Boolean);
}
function classify(attr, desc, idx, c) {
  desc = String(desc || '');
  var rawSeg = clauseAt(desc, idx);
  var seg = rawSeg;
  var broad = broadClauseAt(desc, idx);
  var ti = seg.lastIndexOf('时');
  if (ti >= 0) seg = seg.slice(ti + 1);
  var at = broad.lastIndexOf(rawSeg);
  var before = at > 0 ? broad.slice(0, at) : '';
  if (/DmgTaken$/.test(attr)) return { type: 'enemy' };
  var enemyRe = /(目标|敌人|敌方)[^，。；;]{0,14}?(受到|承受)[^，。；;]{0,18}?(伤害)?(提升|提高)|使[^，。；;]{0,16}目标受到|使敌人受到|使敌方受到|敌人受到|敌方受到|目标受到[^，。；;]{0,10}提升|使目标受到/;
  if (enemyRe.test(seg)) return { type: 'enemy' };

  // 1) 当前分句里明确写出的受益对象优先：X系角色 / X系职业 / 主控·援护角色。
  var direct = parseTargetPhrases(seg);
  if (direct.length) return direct[direct.length - 1].target;
  if (/其他角色/.test(seg)) return { type: 'filter', elements: [], roles: [], positions: [], excludeOwner: true };

  // 2) 我方全体 / 己方 / 友方。必须在“XX的&Param”之前判断，否则「全队的&Param」会被误当自拐。
  var hasTeam = /全队|队伍中|队伍内|全体|我方|友方|队友|己方|所有角色/.test(seg);
  if (hasTeam) return { type: 'team' };

  // 3) 同一个分句里明确的自拐：自身/自己、角色名、XX的&ParamN&、召唤物/技能名「……」。
  var aliases = ownerAliases(c);
  var selfWords = /自身|自己|本人|该伤害|此伤害|该技能|上述|后续技能|手杖|分身|仆从|浮游炮|无人机|巨剑|飞刃|霜浪|腾蛇|夜兔|镜影/;
  var eventWords = /本次|该次|此次|这次/;
  var explicitSelf = selfWords.test(seg) || /的\s*&Param\d+&/.test(seg) || aliases.some(function (n) { return seg.indexOf(n) >= 0; });
  if (explicitSelf) return { type: 'self' };

  // 4) 继承前文主语：例如「水系主控角色A提升，攻速提升B」「命中主控角色时，使其提升」「该角色」。
  // 只继承站位限定（主控/援护）或代词所指，避免把“触发条件的任意角色”误当受益对象。
  var inherited = parseTargetPhrases(before).filter(function (x) { return x.target.positions && x.target.positions.length > 0; });
  if (inherited.length) return inherited[inherited.length - 1].target;
  if (/该角色/.test(seg)) {
    if (/任意角色/.test(before)) return { type: 'team' };
    if (inherited.length) return inherited[inherited.length - 1].target;
  }

  // 5) 我方增伤未写对象：文本没有指向自身时，默认我方全体。极少数明确是本次伤害/当前角色技能的情形仍归自身。
  var dmgAttrs = /^(normalDmg|skillDmg|ultDmg|elementDmg)$/;
  if (dmgAttrs.test(attr)) {
    var ownerNoun = /夏洛克|胡桃上校|卷毛大将|鲨老大|雪兔|夜兔|南瓜|提灯|企鹅|飞叶|花环|泡泡|霜浪|腾蛇|镜影|暗影分身|手杖|无人机|浮游炮|巨剑|飞刃|玫瑰药剂|枯萎药剂|种子|麦豆/;
    var ownerCtx = aliases.some(function (n) { return seg.indexOf(n) >= 0 || before.indexOf(n) >= 0; }) || /的\s*&Param\d+&/.test(before) || /「[^」]+」/.test(seg) || /「[^」]+」/.test(before) || /「[^」]+」/.test(rawSeg) || selfWords.test(seg) || eventWords.test(seg) || ownerNoun.test(before);
    if (!ownerCtx) return { type: 'team' };
  }
  return { type: 'self' };
}
function intensitySlot(desc, seg, broad) {
  // 只在描述明确点名了伤害类型时才归到该类型，否则保持 unknown（不全局生效）
  // 「使该伤害提升 / 该技能」只作用于一次特定结算，不能放宽成整个伤害类型
  if (/该伤害|该技能|此伤害|本次伤害|该效果/.test(desc) && !/所有技能/.test(desc)) return null;
  if (/普攻|普通攻击/.test(desc)) return 'normal';
  if (/印记/.test(desc)) return 'mark';
  if (/仆从/.test(desc)) return 'minion';
  if (/绝招|必杀/.test(desc)) return 'ult';
  if (/主控技|援护技|技能伤害|技能倍率/.test(desc)) return 'skill';
  return null;
}

function plainDesc(desc) { return String(desc || '').replace(/<[^>]+>/g, '').replace(/@@/g, ''); }
function paramCondition(desc, paramIndex) {
  var text = plainDesc(desc).replace(/&Param(\d+)&/g, 'P$1').replace(/\u000b/g, '\n');
  var ph = 'P' + (paramIndex + 1), at = text.indexOf(ph);
  if (at < 0) return null;
  var cur = clauseAt(text, at), broad = broadClauseAt(text, at), ci = broad.indexOf(cur);
  var t = ci > 0 ? broad.slice(0, ci) + cur : cur;
  var out = [], m;
  if (/精英(?:及|或)?以上|精英以上/.test(t)) out.push({ type: 'enemyTierMin', tier: 'elite' });
  if (/普通及精英/.test(t)) out.push({ type: 'enemyTierMax', tier: 'elite' });
  m = t.match(/主控角色生命高于\s*(\d+)%/); if (m) out.push({ type: 'mainHpAbove', pct: Number(m[1]) });
  m = t.match(/(?:当前|自身)?生命(?:低于|不高于|少于)\s*(?:或等于)?\s*(\d+)%/);
  if (m) out.push({ type: /主控角色/.test(t) ? 'mainHpBelow' : 'selfOrTargetHpBelow', pct: Number(m[1]) });
  m = t.match(/(?:自身|生命)高于\s*(\d+)%/); if (m) out.push({ type: 'selfHpAbove', pct: Number(m[1]) });
  if (/主控角色(?:附带|拥有)护盾/.test(t)) out.push({ type: 'mainHasShield' });
  else if (/(?:拥有|附带|存在)护盾/.test(t)) out.push({ type: 'selfHasShield' });
  m = t.match(/主控角色附带「([^」]+)」/); if (m) out.push({ type: 'mainHasStatus', name: m[1] });
  // 目标带状态：附带##…##的目标 / 对##…##、##…##的目标
  if (/附带[^。；]{0,50}的目标|对##[^#]+#\d+#[^。；]{0,30}的目标/.test(t)) {
    var toks = [];
    t.replace(/##([^#]+?)#\d*#?/g, function (_, x) { toks.push(String(x).split(/[：:]/)[0].trim()); return _; });
    t.replace(/附带「([^」]+)」/g, function (_, x) { toks.push(String(x).split(/[：:]/)[0].trim()); return _; });
    toks = Array.from(new Set(toks.filter(Boolean)));
    if (toks.length) out.push({ type: 'enemyHasStatus', anyOf: toks });
  }
  if (/^如果主控角色/.test(t) === false && /主控角色附带「([^」]+)」/.test(t)) { /* 已由 mainHasStatus 处理 */ }
  m = t.match(/队伍中同时存在\s*(\d+)\s*名(水|火|风|地|光|暗)系角色/);
  if (m) out.push({ type: 'atLeastElementCount', count: Number(m[1]), element: ELCN[m[2]] });
  m = t.match(/(?:全队为|全队均为|全队都为)(水|火|风|地|光|暗)系/);
  if (m) out.push({ type: 'allElement', element: ELCN[m[1]] });
  if (!out.length) return null;
  return out.length === 1 ? out[0] : { type: 'allOf', conditions: out };
}
function countScaleElement(desc) {
  var m = String(desc || '').match(/每(?:有)?\s*(?:1|一)?\s*(?:名|个)?\s*(水|火|风|地|光|暗)系(?:角色)?|每存在\s*(?:1|一)?\s*(?:名|个)?\s*(水|火|风|地|光|暗)系(?:角色)?/);
  if (!m) return null;
  return ELCN[m[1] || m[2]] || null;
}
function triggerPeriod(desc, group, cds, hasClear) {
  var text = String(desc || '');
  var m = text.match(/每\s*(\d+(?:\.\d+)?)\s*秒(?:[^。；]{0,10})?(?:最多)?(?:触发|可触发|触发一次|触发1次)/);
  if (m && Number(m[1]) > 0) return Number(m[1]);
  m = text.match(/每\s*(\d+(?:\.\d+)?)\s*秒/);
  if (m && Number(m[1]) > 0) return Number(m[1]);
  if (/每次上场|首次施放|首次上场/.test(text)) return 30;
  if (hasClear && /变身|结束.*清除|清除/.test(text)) return cds.ult || 30;
  // 同一 buff 能由多个动作刷新时取最短周期（例如「施放绝招或主控技时」应取主控技 CD）
  var cands = [];
  if (/施放|释放|使用|触发|造成|命中/.test(text)) {
    if (/绝招/.test(text)) cands.push(cds.ult || 30);
    if (/援护技/.test(text)) cands.push(cds.support || 15);
    if (/主控技/.test(text)) cands.push(cds.main || 10);
    if (/普攻|普通攻击/.test(text)) cands.push(3);
  }
  if (cands.length) return Math.min.apply(null, cands);
  // 「每次发动/消耗/获得/造成伤害时」按动作触发，不按大招整轮 CD 估
  if (/每次|每发动|获得.{0,12}时|造成伤害时|命中时/.test(text)) return 3;
  if (/^(main|assist)/.test(group) || group === 'mainCore' || group === 'mainNormal') return cds.main || 10;
  if (group === 'supportCore' || group === 'supportNormal') return cds.support || 15;
  return cds.ult || 30;
}
/**
 * 把一个加成的最大层数值换算为「按输出循环可持续的有效值」。
 * 原则：常驻单层不折；持续/叠层类用平均层数 × 覆盖率；衰减/结束时清除的
 * 按逐秒衰减/增长率求均值，再乘触发周期的覆盖率；概率触发乘概率。
 */
function effectiveValue(b, c, group, desc, cds, cd) {
  var S = Math.max(1, Number(b.stacks) || 1);
  var v = Number(b.value) || 0;
  var D = Number(b.duration) || null;
  if (S <= 1 && !D) return v;
  var text = plainDesc(desc);
  // 队伍中每名某系角色：数值本身就是计数×单层，运行时按实际队内人数/最大层数再缩放
  if (countScaleElement(text)) return v * S;
  var prob = 1;
  var pm = text.match(/(?:有|概率为)?\s*(\d+(?:\.\d+)?)\s*%的?概率/);
  if (pm) prob = Math.max(0, Math.min(1, Number(pm[1]) / 100));
  var period = triggerPeriod(text, group, cds, /清除|消失|每秒减少|每秒移除|逐秒/.test(text)) || 12;
  var pointup = D ? Math.min(1, D / period) : 1;
  if (S <= 1) return v * pointup * prob;

  // 衰减/结束时清除：平均激活期间层数 × 激活时长 / 触发周期
  var decayM = text.match(/(?:每|之后每)隔?\s*(\d+(?:\.\d+)?)?\s*秒(?:减少|移除|消失).{0,4}(\d+)?\s*层?/);
  if (/每秒减少|每秒移除|逐秒减少/.test(text) || decayM) {
    var interval = decayM && decayM[1] ? Math.max(0.1, Number(decayM[1])) : 1;
    var initM = text.match(/获得\s*(\d+)\s*层/);
    var initial = initM ? Math.min(S, Number(initM[1])) : S;
    var active = Math.min(D || S * interval, initial * interval);
    var avgDuring = (initial + 1) / 2;
    var avgStacks = avgDuring * Math.min(1, active / period);
    return v * avgStacks * prob;
  }
  // 每秒提升/获得、变身结束清除：按线性叠层均值 × 覆盖
  if (/每秒提升|每秒获得|每秒使|每秒堆叠/.test(text)) {
    var window = D || Math.min(S, 10);
    var maxReached = Math.min(S, Math.max(1, window));
    var avgRamp = (1 + maxReached) / 2;
    var rampUp = Math.min(1, window / period);
    return v * avgRamp * rampUp * prob;
  }
  // 无持续时间、按「每个/每层/每支…」计数的资源型层数：按满资源口径计，不是从 1 到 S 的平均爬升
  if (!D && !/可叠加/.test(text) && /每(?:一)?(?:层|个|支|只|枚|份|点|道|名)/.test(text)) return v * S * prob;
  // 可刷新叠层（带持续时间）：用稳态「有效触发间隔 = period / prob」估算当前同时存活的层数。
  // 旧版用 (S+1)/2 × D/period 会把「5 秒、10 层、3 秒触发」估成 5.5 层；实际最多约 2 个触发窗口重叠。
  // 反之 D 足够长、能叠满时也不会只算一半层数。无持续时间且非资源型的清除类仍按 (S+1)/2 的循环均值。
  if (D) return v * Math.min(S, Math.max(0, D * prob / period));
  return v * ((S + 1) / 2) * prob;
}

function maygiKFraction(str) {
  var nums = (String(str || '').match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!nums.length) return null;
  var k = Math.max.apply(null, nums);
  return k > 1.5 ? k / 100 : k;
}
/** 返回 { uptime:N, mode:'perStack'|'fullStack' }；数据有冲突或未映射时返回 null。 */
function maygiOverride(cid, pid, bonusesAtAnyLevel) {
  var ent = maygiUptime.chars && maygiUptime.chars[cid] && maygiUptime.chars[cid].potentials && maygiUptime.chars[cid].potentials[pid];
  if (!ent || !ent.rows || !ent.rows.length || !bonusesAtAnyLevel || !bonusesAtAnyLevel.length) return null;
  var ns = ent.rows.map(function (r) { return Number(r.uptime); }).filter(function (n) { return isFinite(n) && n > 0; });
  if (!ns.length) return null;
  var mn = Math.min.apply(null, ns), mx = Math.max.apply(null, ns);
  if (mx / mn > 1.05) return null;   // 同一潜能不同组件 uptime 不一致：交给通用模型逐项估
  var N = ns.reduce(function (a, b) { return a + b; }, 0) / ns.length;
  var k = maygiKFraction(ent.rows[0].value);
  if (k == null) return null;
  var errPer = 0, errFull = 0, used = 0;
  bonusesAtAnyLevel.forEach(function (b) {
    if (b.attr === 'dmgMultiplier' || b.attr === 'atkSpeed') return;
    var per = Math.abs(Number(b.value) || 0), full = Math.abs(Number(b.valueMax != null ? b.valueMax : b.value) || 0);
    if (per > 10) { per /= 100; full /= 100; }   // 极少数平值属性
    if (!per) return;
    errPer += Math.abs(k - per) / Math.max(per, 1e-6);
    errFull += Math.abs(k - full) / Math.max(full, 1e-6);
    used++;
  });
  var mode = N > 1 ? 'perStack' : (used && errFull < errPer ? 'fullStack' : 'perStack');
  var multSlot = null;
  ent.rows.forEach(function (r) {
    if (/dmg\s*multiplier/i.test(String(r.subtype2 || ''))) {
      var st = String(r.subtype || '').toLowerCase();
      multSlot = st === 'skill' ? 'skill' : st === 'auto' ? 'normal' : (st === 'ultimate' || st === 'ulti') ? 'ult' : null;
    }
  });
  // 一条潜能可能同时有「自身增伤」与「敌方易伤」两个组件，工作簿只打开其中一个组件的 Uptime。
  // 记录参考行的类别；调用方只把 N 套到同类组件，不能把易伤的 16 层直接乘到 50% 技能倍率上。
  var rowKinds = Array.from(new Set(ent.rows.map(function (r) {
    var s2 = String(r.subtype2 || '').toLowerCase();
    if (/dmg\s*taken/.test(s2)) return 'taken';
    if (/dmg\s*multiplier/.test(s2)) return 'multiplier';
    if (/crit\s*dmg/.test(s2)) return 'critdmg';
    if (/crit\s*rate/.test(s2)) return 'critrate';
    return 'other';
  })));
  return { uptime: N, mode: mode, multSlot: multSlot, rowKinds: rowKinds };
}

function maygiKindAllows(ovr, attr) {
  if (!ovr || !ovr.rowKinds || ovr.rowKinds.length !== 1) return true;
  var k = ovr.rowKinds[0];
  if (k === 'other') return true;
  if (k === 'taken') return /DmgTaken$/i.test(attr);
  if (k === 'multiplier') return attr === 'dmgMultiplier';
  // attr 既有归一化后的基础名 critRate/critDmg，也有分类型 normalCritRate/normalCritDmg。
  // 必须大小写不敏感，否则基础暴击项会被误判为“类别不适用”而回退到通用模型，丢掉 Maygi Uptime。
  if (k === 'critdmg') return /CritDmg$/i.test(attr);
  if (k === 'critrate') return /CritRate$/i.test(attr);
  return true;
}

function conditionInText(sentence) {
  var m = sentence.match(/(?:全队|队伍中)仅有\s*1\s*名\s*(水|火|风|地|光|暗)系角色/);
  if (m) return { type: 'exactlyOneElement', element: ELCN[m[1]] };
  m = sentence.match(/队伍中仅有\s*1\s*名(辅助|主控|先锋|均衡)角色/);
  if (m) return { type: 'exactlyOneRole', role: { '辅助': 'support', '主控': 'main', '先锋': 'vanguard', '均衡': 'balanced' }[m[1]] };
  var om = sentence.match(/队友(?:都|均)?(?:为|是)\s*(水|火|风|地|光|暗)系/);
  if (om) return { type: 'allElement', element: ELCN[om[1]], othersOnly: true };
  var am = sentence.match(/(?:当)?(?:全队|队伍中所有角色)(?:都|均)?(?:为|是)\s*(水|火|风|地|光|暗)系/);
  if (am) return { type: 'allElement', element: ELCN[am[1]], othersOnly: false };
  return null;
}
function conditionAt(desc, idx) {
  var sentence = broadClauseAt(desc, idx);
  var cond = conditionInText(sentence);
  if (cond) return cond;
  // 「并使目标…」「同时…」等承接句沿用上一句的条件
  if (/^(并|且|同时|此外|另外)/.test(sentence.trim())) {
    var sentenceStart = desc.lastIndexOf(sentence, idx);
    var before = desc.slice(0, sentenceStart >= 0 ? sentenceStart : idx).replace(/[。；;\n\s]+$/, '');
    var prev = before.slice(Math.max(before.lastIndexOf('。'), before.lastIndexOf('；'), before.lastIndexOf('\n')) + 1);
    return conditionInText(prev);
  }
  return null;
}

if (require.main === module) (function main() {
  var out = { generatedAt: new Date().toISOString(), source: 'tools/dps-effect-lib.js + assets/data/potential-levels.json + assets/data/characters.json + dps-data.json', notes: 'Maygi/AutumnVN 分区；叠层/持续/概率按输出循环折算为平均有效值（effectiveValue），不是全程满层；队伍人数计数 buff 在运行时按实际人数缩放；unknown intensity 不参与伤害', meta: meta, chars: {} };
  chars.forEach(function (c) {
    var row = pl[c.id] || {};
    var r = raw[String(c.sid)];
    var cds = (dpsData[c.id] && dpsData[c.id].cd) || { main: 10, support: 15, ult: 30 };
    var ch = { potentials: {} };
    (c.potentials || []).forEach(function (p) {
      var pid = String(p.potId);
      var prow = row[pid];
      if (!r || !prow) return;
      meta.potentials++;
      var max = Math.min(13, Number(prow.max) || 1);
      var desc = String(p.desc || '');
      var countEl = countScaleElement(desc);
      var countMax = 1;
      var potOut = null;
      var potOverride = null;
      var hasDynamicValue = false;
      var keptBonuses = 0;
      var branchLevels = {};
      var branchConds = {};
      for (var lv = 1; lv <= max; lv++) {
        var levelsArg = {}; levelsArg[pid] = lv;
        var res = null;
        try { res = fx.extractCharBonuses(r, row, { tables: tables, charId: c.id, levels: levelsArg, includeTalents: false }); } catch (e) { res = null; }
        var bonuses = (res && res.potentials[pid] && res.potentials[pid].bonuses) || [];
        if (lv === 1 && !countEl) {
          potOverride = maygiOverride(c.id, pid, bonuses);
          if (potOverride) meta.maygiUptimePotentials++;
        }
        var perBranch = {};
        bonuses.forEach(function (b) {
          if (!STAT_ATTRS.has(b.attr)) return;
          var ph = '&Param' + (b.paramIndex + 1) + '&';
          var idx = desc.indexOf(ph);
          if (idx < 0) { if (lv === 1) meta.droppedMissingPlaceholder++; return; }
          if (lv === 1) meta.keptBonuses++;
          var v;
          var grammarFix = VALUE_GRAMMAR_FIXES[c.id + ':' + pid + ':' + (b.paramIndex + 1)];
          if (grammarFix) {
            v = Number(grammarFix.value) || 0;
          } else if (potOverride && maygiKindAllows(potOverride, b.attr)) {
            var baseV = (potOverride.uptime > 1 || potOverride.mode === 'perStack') ? Number(b.value) : Number(b.valueMax != null ? b.valueMax : b.value);
            v = (Number(baseV) || 0) * potOverride.uptime;
          } else {
            v = effectiveValue(b, c, prow.group, desc, cds, null);
          }
          // StellaDB Bug List：赤霞 514104「长虹焰阵」文本写 272%，实际只允许 3 层×68%=204%。
          if (c.id === 'chixia' && pid === '514104' && b.attr === 'skillDmg') v *= (204 / 272);
          // StellaDB Bug List #25：火垂 511525 的 Glow/Halo 属性互换。Maygi Glow 行 uptime=20、Halo=0；
          // 实际 20 层流光给技能增伤（下方 skillDmg 保留 20×Param5），0 层光晕不给技能暴击率。
          if (c.id === 'huochui' && pid === '511525' && b.attr === 'skillCritRate') return;
          if (!v) return;
          if (lv === 1) {
            keptBonuses++;
            if (b.duration || (Number(b.stacks) || 1) > 1 || /概率|持续\s*\d|每秒|每\s*\d|叠加/.test(plainDesc(desc))) hasDynamicValue = true;
          }
          if (countEl) {
            var rawStackCount = Math.max(1, Number(b.stacks) || 1);
            if (rawStackCount <= 1) {
              // “队伍中每存在一个地系角色…”的 per-character 描述在 tooltip 中没有 stacks 字段。
              // 生成器统一按 3 人上限存总值（单值×3），运行时再乘 实际人数/3；否则 maxStacks=1 会永久只算 1 人。
              v *= 3;
              countMax = Math.max(countMax, 3);
            } else countMax = Math.max(countMax, rawStackCount);
          }
          var cond = conditionAt(desc, idx);
          var pcond = paramCondition(desc, b.paramIndex);
          if (cond && pcond) cond = { type: 'allOf', conditions: [cond, pcond] };
          else if (!cond && pcond) cond = pcond;
          var ck = cond ? JSON.stringify(cond) : 'always';
          branchConds[ck] = cond;
          var buckets = perBranch[ck] || (perBranch[ck] = {});
          var ensureBucket = function (key) { return buckets[key] || (buckets[key] = {}); };
          var ensureFiltered = function (t) {
            if (!Array.isArray(buckets.filtered)) buckets.filtered = [];
            var els = t.elements || [], roles = t.roles || [], positions = t.positions || [], keyF = JSON.stringify([els, roles, positions, !!t.excludeOwner]);
            var ent = buckets.filtered.find(function (x) { return x.key === keyF; });
            if (!ent) { ent = { key: keyF, elements: els, roles: roles, positions: positions, excludeOwner: !!t.excludeOwner, stats: {} }; buckets.filtered.push(ent); }
            return ent.stats;
          };
          var target = classify(b.attr, desc, idx, c);
          // 负防御是给敌方的减防（全队共享）；正防御才是我方生存向自拐。
          if (b.attr === 'defFlat' && v < 0) target = { type: 'enemy' };
          var seg = clauseAt(desc, idx), broad = broadClauseAt(desc, idx);
          if (b.attr === 'dmgMultiplier') {
            var named = NAMED_INTENSITY[c.id + ':' + pid + ':' + (b.paramIndex + 1)];
            var slot = named && named.length === 1 ? named[0] : ((potOverride && potOverride.multSlot) || intensitySlot(desc, seg, broad));
            if (!slot || (named && named.length !== 1)) { if (lv === 1) meta.intensityUnknown.push({ charId: c.id, potId: pid, name: p.name, value: v, desc: desc.slice(0, 180) }); slot = 'unknown'; }
            var addIntensity = function (bucket) { bucket.intensity = bucket.intensity || {}; bucket.intensity[slot] = round6((bucket.intensity[slot] || 0) + v); };
            if (target.type === 'self') addIntensity(ensureBucket('self'));
            else if (target.type === 'team') addIntensity(ensureBucket('team'));
            else if (target.type === 'main') addIntensity(ensureBucket('main'));
            else if (target.type === 'support') addIntensity(ensureBucket('support'));
            else if (target.type === 'elements') target.els.forEach(function (e) { var es = ensureBucket('elements'); es[e] = es[e] || {}; es[e].intensity = es[e].intensity || {}; es[e].intensity[slot] = round6((es[e].intensity[slot] || 0) + v); });
            else if (target.type === 'filter') addIntensity(ensureFiltered(target));
            else if (target.type === 'enemy') meta.intensityUnknown.push({ charId: c.id, potId: pid, name: p.name, note: 'intensity-on-enemy ignored' });
            return;
          }
          if (target.type === 'enemy') {
            if (lv === 1) meta.enemyDebuffBonuses++;
            addToBucket(ensureBucket('enemy'), b.attr, v, b.element);
          } else if (target.type === 'self') addToBucket(ensureBucket('self'), b.attr, v, b.element);
          else if (target.type === 'team') addToBucket(ensureBucket('team'), b.attr, v, b.element);
          else if (target.type === 'main') addToBucket(ensureBucket('main'), b.attr, v, b.element);
          else if (target.type === 'support') addToBucket(ensureBucket('support'), b.attr, v, b.element);
          else if (target.type === 'elements') target.els.forEach(function (e) {
            var es = ensureBucket('elements'); es[e] = es[e] || {};
            addToBucket(es[e], b.attr, v, b.element);
          });
          else if (target.type === 'filter') { if (lv === 1) meta.filteredBonuses = (meta.filteredBonuses || 0) + 1; addToBucket(ensureFiltered(target), b.attr, v, b.element); }
        });
        // 去掉空桶，并按条件分支归档
        Object.keys(perBranch).forEach(function (ck) {
          var buckets = perBranch[ck];
          Object.keys(buckets).forEach(function (k) { if (buckets[k] && !Object.keys(buckets[k]).length) delete buckets[k]; });
          if (!branchLevels[ck]) branchLevels[ck] = [];
          while (branchLevels[ck].length < lv - 1) branchLevels[ck].push({});
          branchLevels[ck].push(buckets);
        });
        meta.levelEntries++;
      }
      var bkeys = Object.keys(branchLevels);
      if (!bkeys.length) { branchLevels.always = []; branchConds.always = null; bkeys = ['always']; }
      bkeys.forEach(function (ck) { while (branchLevels[ck].length < max) branchLevels[ck].push({}); });
      potOut = { name: p.name || '', desc: desc };
      if (bkeys.length === 1 && bkeys[0] === 'always') potOut.levels = branchLevels.always;
      else {
        potOut.branches = bkeys.map(function (ck) { return { condition: branchConds[ck], levels: branchLevels[ck] }; });
        meta.conditionalPotentials++;
      }
      if (countEl) potOut.countScale = { element: countEl, maxStacks: countMax };
      if (potOverride) { potOut.confidence = 'maygi-uptime'; potOut.maygiUptime = round6(potOverride.uptime); potOut.valueMode = potOverride.mode; }
      else potOut.confidence = countEl ? 'heuristic-teamcount' : (!keptBonuses ? 'unparsed' : (hasDynamicValue ? 'text-stack-model' : 'raw-static'));
      potOut.model = { keptBonuses: keptBonuses, dynamic: hasDynamicValue, maygiRows: potOverride ? potOverride.rowKinds : [] };
      if (c.id === 'huochui' && pid === '511525') {
        potOut.bugOverride = 'StellaDB Bug List #25：Glow/Halo 属性互换；Maygi Glow 20 层按实际属性只计 skillDmg，Halo 0 层不计 skillCritRate。';
      }
      // StellaDB Bug List #50：特丽莎 512706「浊噬」的高档 P2 实际发给精英/首领（无论破韧），普通目标只用低档 P1。
      // 旧解析把 P1+P2 相加再乘 Maygi uptime=1.25；这里改为互斥分支，同场景只生效一档。
      if (c.id === 'telisha' && pid === '512706' && potOverride && prow.params && prow.params[0] && prow.params[1]) {
        var tU = potOverride.uptime;
        var toBoss = prow.params[1].map(function (s) { return { enemy: { elementDmgTaken: { water: round6(parseFloat(String(s).replace('%', '')) / 100 * tU) } } }; });
        var toNormal = prow.params[0].map(function (s) { return { enemy: { elementDmgTaken: { water: round6(parseFloat(String(s).replace('%', '')) / 100 * tU) } } }; });
        potOut = {
          name: p.name || '', desc: desc,
          branches: [
            { condition: { type: 'enemyTierMin', tier: 'elite' }, levels: toBoss },
            { condition: { type: 'enemyTierMax', tier: 'normal' }, levels: toNormal }
          ],
          confidence: 'maygi-uptime', maygiUptime: round6(tU), valueMode: potOverride.mode,
          bugOverride: 'StellaDB Bug List #50：精英/首领（无论破韧）使用高档 Param2；普通敌人只用低档 Param1。Maygi uptime=' + tU + ' 只乘一次，不再把两档相加。',
          model: { keptBonuses: 1, dynamic: true, maygiRows: potOverride.rowKinds }
        };
        meta.conditionalPotentials++;
      }
      // StellaDB Bug List #82：薇洛 516008「碎沫余音」新泡泡蛙会清掉薇洛自身 Buff，非水系队友保留；水系队友也不吃。
      if (c.id === 'wlsh' && pid === '516008' && potOverride && prow.params && prow.params[1]) {
        var wU = potOverride.uptime;
        var wLevels = prow.params[1].map(function (s) { return { teamExceptElements: { water: { atkPct: round6(parseFloat(String(s).replace('%', '')) / 100 * wU) } } }; });
        potOut = {
          name: p.name || '', desc: desc, levels: wLevels,
          confidence: 'maygi-uptime', maygiUptime: round6(wU), valueMode: potOverride.mode,
          bugOverride: 'StellaDB Bug List #82：自身被新召唤清除、非水系队友保留；只发给除 owner 外的非水系队友，8 层 × Param2 × Maygi uptime=8。',
          model: { keptBonuses: 1, dynamic: true, maygiRows: potOverride.rowKinds }
        };
      }
      ch.potentials[pid] = potOut;
    });
    // 天赋中的敌方易伤（旧 talentAcc 把它拍平成 vulnSum 后被跳过）：按原始天赋逐条折算有效值，进入全队敌方桶
    try {
      var tRes = fx.extractCharBonuses(r, row, { tables: tables, charId: c.id, levels: {}, includeTalents: true });
      var tEnemy = {};
      var tIntensity = {};
      var tIntensitySkipped = 0;
      (tRes.talents || []).forEach(function (t) {
        var rawG = ((r.talent || [])[t.groupIndex] || {});
        var rawB = ((rawG.boost || [])[t.boostIndex] || {});
        var td = plainDesc(rawB.descCN || rawB.desc || '');
        (t.bonuses || []).forEach(function (b) {
          if (/DmgTaken$/.test(b.attr || '')) {
            var ev = effectiveValue(b, c, 'talent', td, cds, null);
            if (!ev) return;
            addToBucket(tEnemy, b.attr, ev, b.element);
            meta.talentEnemyBonuses++;
          } else if (b.attr === 'dmgMultiplier') {
            // 天赋里的特定技能倍率：按描述里点名的攻击类型放 intensity，不能全局乘
            var slots = [];
            if (/普攻|普通攻击|长剑|巨剑|炽红斩|拂晓|曙光/.test(td)) slots.push('normal');
            if (/技能|主控技|援护技|流影光耀斩|断罪天星坠/.test(td)) slots.push('skill');
            if (/绝招|必杀/.test(td) && slots.indexOf('skill') < 0) slots.push('ult');
            if (/印记/.test(td)) slots.push('mark');
            if (/仆从/.test(td)) slots.push('minion');
            slots = Array.from(new Set(slots));
            if (!slots.length) { tIntensitySkipped++; return; }
            var iv = Number(b.value) || 0;
            if (!iv) return;
            slots.forEach(function (sl) { tIntensity[sl] = round6((tIntensity[sl] || 0) + iv); });
            meta.talentIntensityBonuses = (meta.talentIntensityBonuses || 0) + 1;
          }
        });
      });
      if (Object.keys(tEnemy).length) ch.talentsEnemy = tEnemy;
      if (Object.keys(tIntensity).length) ch.talentsIntensity = tIntensity;
      if (tIntensitySkipped) meta.talentIntensitySkipped = (meta.talentIntensitySkipped || 0) + tIntensitySkipped;
    } catch (eT) {}
    out.chars[c.id] = ch; meta.chars++;
  });
  Object.keys(out.chars).forEach(function (cid) {
    Object.keys(out.chars[cid].potentials).forEach(function (pid) {
      var pp = out.chars[cid].potentials[pid];
      meta.confidenceCounts = meta.confidenceCounts || {};
      meta.confidenceCounts[pp.confidence] = (meta.confidenceCounts[pp.confidence] || 0) + 1;
      var allLevels = pp.branches ? pp.branches.reduce(function (a, b) { return a.concat(b.levels); }, []) : (pp.levels || []);
      allLevels.forEach(function (lv) { Object.keys(lv).forEach(function (k) { meta.bucketCounts[k] = (meta.bucketCounts[k] || 0) + 1; }); });
    });
  });
  var outFile = path.join(ROOT, 'data/dps-scope.raw-local.json');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(out), 'utf8');
  console.log('dps-scope: chars ' + meta.chars + ', potentials ' + meta.potentials + ', levelEntries ' + meta.levelEntries);
  console.log('bonuses kept(lv1) ' + meta.keptBonuses + ', orphan dropped ' + meta.droppedMissingPlaceholder + ', enemy debuffs ' + meta.enemyDebuffBonuses + ', intensity unknown ' + meta.intensityUnknown.length);
  console.log('bucket counts', JSON.stringify(meta.bucketCounts));
  console.log('bytes', fs.statSync(outFile).size);
})();

module.exports = {
  clauseAt: clauseAt,
  broadClauseAt: broadClauseAt,
  classify: classify,
  intensitySlot: intensitySlot,
  plainDesc: plainDesc,
  triggerPeriod: triggerPeriod,
  effectiveValue: effectiveValue,
  round6: round6,
  addNum: addNum
};
