/**
 * build-hit-schedule.js —— 由原始 HitDamage 工具提示生成「每技能每次施放」命中时间轴
 *
 * 输入：tools/dps-hit-lib.js 解码后的角色四槽 hits
 * 输出：assets/data/hit-schedule.json
 *   chars[id].skillHits = 与 dps-data.skillHits 同形（每级每次施放总倍率，13 档）
 *   chars[id].entries   = 每个命中参数的 hitsPerCast / 证据 / 置信度
 *   chars[id].unresolved= 被技能描述引用、但缺 HitDamage 行的参数（保留为 0，不猜倍率）
 *   meta.orphanHitDamageRefs = Skill.ParamN 残留的 HitDamage 引用，但 tooltip 为空且技能描述从未引用：
 *      不是可计入 DPS 的命中段（无倍率/类型/消费路径），保留为 0 并单独审计，不伪造行也不混入缺失命中。
 *
 * 次数优先级：
 *   1) 文本明确「&ParamN&xM」且 M>1：采用 M；
 *   2) 否则取 raw hitSources / areaEffectVariants：
 *      - 有 variants 时取与描述间隔匹配的 variant（赤霞绝招 0.3s → 15 hits），否则取 hits 最大 variant；
 *      - 只有一个 emitter：使用其 hits（周期区域 7/15 次等）；
 *      - 多个 emitter：旋转武器/互斥变体取单体最大值，不把 5 个变体相加；简单弹体才按枚数合计；
 *   3) 只有文本提示时按文本。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const lib = require('./dps-hit-lib.js');
const ROOT = path.join(__dirname, '..');
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'ss-data', 'character.json'), 'utf8'));
const site = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/data/characters.json'), 'utf8')).characters;
const SLOTS = ['normalAtk', 'skill', 'supportSkill', 'ultimate'];
const TYPE = { 'Auto Attack': 'normal', 'Skill': 'skill', 'Ultimate': 'ult', 'Mark': 'mark', 'Minion': 'minion' };
const SIMPLE = /^(AdventureBullet|AdventureBezierBullet|AdventureProjectile|AdventureBomb|AdventureTimeBomb|AdventureVerticalProjectile|AdventureBoomerang|AdventureFlyShield)\b/;
// 潜能对技能命中次数的显式修改（只列 raw 文本明确写出的机制；运行时按所选潜能等级求值）。
const HIT_MODIFIERS = {
  'xiya': [
    { potId: '515543', slot: 'ultimate', paramKey: 'Param1', ops: [{ type: 'hitsSet', value: 50 }], basis: '巨浪归虚：绝招轰炸间隔由脚本常量 shootInterval=0.1 秒改为 shootInterval_43=0.08 秒；4 秒内由 40 发变为 50 发（Hotfix 2.3.0 SkillScript_Ultra）' }
  ],
  'snowish-nazuna': [
    { potId: '516601', slot: 'skill', paramKey: 'Param1', ops: [{ type: 'durationAdd', value: 4.5 }, { type: 'intervalMult', value: 0.65 }], basis: '铃声交响：主控技持续时间 +4.5 秒，发射间隔缩短 35%' },
    { potId: '516602', slot: 'skill', paramKey: 'Param1', ops: [{ type: 'projectileAdd', value: 1 }], basis: '循铃使者：施放主控技期间每次发射雪愿铃铛数量 +1' },
    { potId: '516603', slot: 'ultimate', paramKey: 'Param2', ops: [{ type: 'durationFromPotParam', paramIndex: 1 }], basis: '甜心锁定：甜蜜时光持续时间延长至潜能 Param1 的秒数' },
    { potId: '516604', slot: 'ultimate', paramKey: 'Param2', ops: [{ type: 'projectileAddFromPotParam', paramIndex: 1 }], basis: '甜蜜统御：每次发射的奶油飞弹数量增加潜能 Param1 发' }
  ]
};
// 原始 HitDamage 未给数量、但可由玩家逐发计数确认的固定弹数（仅在证据明确时列出，不用于周期推算）。
const HIT_OVERRIDES = {
  'xiya|normalAtk|Param1': { hits: 20, confidence: 'community-counted-bullets', evidence: '雪兔扫射为约20发子弹/轮（NGA希娅跑A原理帖逐发计数）；HitDamage 单行只给单发倍率' },
  'xiya|normalAtk|Param3': { hits: 20, confidence: 'community-counted-bullets', evidence: '第三段同为雪兔扫射，沿用约20发/轮；HitDamage 单行只给单发倍率' },
  'mimiebo|skill|Param2': { hits: 6, confidence: 'stelladb-buglist-override', evidence: 'StellaDB Bug List：Minova 二垒打长按阶段实际上限 1.7 秒，只有 6 跳而不是文本 3 秒/10 跳；https://stelladb.pages.dev/bug' },
  'jiaotang|supportSkill|Param2': { hits: 5, confidence: 'text-projectile-count', evidence: '援护技「魔音振翅」原始描述：发射5枚音符攻击附近目标，每枚造成攻击力&Param2&的暗系伤害；5 枚各结算 1 次、CD12s（HitDamage 单行只给单发倍率）' },
  'xiya|ultimate|Param1': { hits: 40, confidence: 'decompiled-script-ticks', evidence: 'Hotfix 2.3.0 反编译 SkillScript_Ultra(15501)：shootInterval=0.1s、shootTime=4s，Shoot() 从 curInterval=0 起在 t=0..3.9 每 0.1s 调用 PlayAreaEffect(AreaEffect_15501_Ultra)（共 40 发）；选 515543 时 shootInterval_43=0.08s → 50 发；https://github.com/MorphTheMoth/Stella-Sora-Combat-Logger/blob/main/decompilation/hotfix/2.3.0/Hotfix.decompiled.cs' }
};

function hitsOfSource(s) {
  const m = String(s).match(/(\d+)\s+hits?\b/);
  return m ? Math.max(1, Number(m[1])) : 1;
}
function sourceKind(s) {
  const m = String(s).match(/^([A-Za-z]+)/);
  return m ? m[1] : 'Unknown';
}
function paramNum(slotInfo, key) {
  const i = Number(String(key).replace(/^Param/, '')) - 1;
  const raw = slotInfo && slotInfo.paramsRaw && slotInfo.paramsRaw[i];
  const n = parseFloat(String(raw == null ? '' : raw).replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? n : null;
}
function descTiming(slotInfo) {
  const d = String(slotInfo.desc || '');
  let duration = null, interval = null, durationPhrase = null, intervalPhrase = null;
  let m, dre = /(?:持续|存在)(?:打击)?[^。\x0b\n\d]{0,10}?(?:&Param(\d+)&|(\d+(?:\.\d+)?))秒/g;
  while ((m = dre.exec(d))) { const dv = m[1] ? paramNum(slotInfo, 'Param' + m[1]) : Number(m[2]); if (dv > 0 && (!duration || dv > duration)) { duration = dv; durationPhrase = m[0]; } }
  m = d.match(/每(?:间)?隔?\s*(?:&Param(\d+)&|(\d+(?:\.\d+)?)|一)?\s*秒/);
  if (m) { interval = m[1] ? paramNum(slotInfo, 'Param' + m[1]) : (m[2] ? Number(m[2]) : 1); intervalPhrase = m[0]; }
  return { duration: duration > 0 ? duration : null, interval: interval > 0 ? interval : null, durationPhrase: durationPhrase, intervalPhrase: intervalPhrase };
}

function rawCandidate(hit, descCN, slotInfo) {
  const sources = Array.isArray(hit.hitSources) ? hit.hitSources.filter(Boolean) : [];
  const variants = Array.isArray(hit.areaEffectVariants) ? hit.areaEffectVariants.filter(x => x && Number(x.hits) > 0) : [];
  const cands = [];
  const tm = descTiming(slotInfo);
  // variant：与描述里的「每X秒」一致者优先
  if (variants.length) {
    let iv = null;
    const im = String(descCN || '').match(/每\s*(\d+(?:\.\d+)?)\s*秒/);
    if (im) iv = Number(im[1]);
    let best = null, matched = false;
    if (tm.duration != null) {
      const both = variants.filter(v => Math.abs(Number(v.hitInterval) - (tm.interval || Number(v.hitInterval))) < 0.051 && Math.abs(Number(v.duration) - tm.duration) <= Math.max(0.35, tm.duration * 0.06));
      if (both.length) { best = both.reduce((a, b) => Number(b.hits) > Number(a.hits) ? b : a); matched = true; }
    }
    if (iv != null) {
      const exact = variants.filter(v => Math.abs(Number(v.hitInterval) - iv) < 0.051);
      if (exact.length && !best) best = exact.reduce((a, b) => Number(b.hits) > Number(a.hits) ? b : a);
    }
    if (!best) best = variants.reduce((a, b) => Number(b.hits) > Number(a.hits) ? b : a);
    cands.push({ hits: Number(best.hits), kind: 'variant', matchedDesc: matched || (tm.duration == null && iv != null && Math.abs(Number(best.hitInterval) - iv) < 0.051), confidence: matched ? 'raw-variant-duration+interval' : (iv != null && Math.abs(Number(best.hitInterval) - iv) < 0.051 ? 'raw-variant-interval' : 'raw-variant-max'), evidence: 'areaEffectVariants hits=' + best.hits + ', duration=' + best.duration + ', hitInterval=' + best.hitInterval + (tm.duration != null ? ', descDuration=' + tm.duration : '') + (iv != null ? ', descInterval=' + iv : '') });
  }
  if (sources.length) {
    const parsed = sources.map(s => ({ text: String(s), kind: sourceKind(s), hits: hitsOfSource(s) }));
    if (parsed.length === 1) {
      const sd = parseFloat((parsed[0].text.match(/duration\s+(\d+(?:\.\d+)?)s/) || [])[1]);
      const si = parseFloat((parsed[0].text.match(/hit interval\s+(\d+(?:\.\d+)?)s/) || [])[1]);
      const sm = tm.duration != null && tm.interval != null && isFinite(sd) && isFinite(si) && Math.abs(sd - tm.duration) <= Math.max(0.35, tm.duration * 0.06) && Math.abs(si - tm.interval) < 0.051;
      cands.push({ hits: parsed[0].hits, kind: 'single', matchedDesc: sm, confidence: sm ? 'raw-single-emitter-duration+interval' : (parsed[0].hits > 1 ? 'raw-single-emitter-hits' : 'raw-single-emitter'), evidence: parsed[0].text });
    } else if (parsed.every(p => SIMPLE.test(p.text))) {
      // 简单弹幕：多枚各自命中一次才相加；每个 emitter 自带 hits 的多段仍保守取最大值，避免把多阶段变体误当同时命中
      const allOne = parsed.every(p => p.hits === 1);
      const total = allOne ? parsed.length : parsed.reduce((m, p) => Math.max(m, p.hits), 0);
      cands.push({ hits: total, kind: 'multi-projectile', confidence: allOne ? 'raw-multi-projectile' : 'raw-multi-projectile-max', evidence: parsed.length + ' simple sources: ' + parsed.map(p => p.text).join(' || ').slice(0, 360) });
    } else {
      const maxSingle = parsed.reduce((a, b) => b.hits > a.hits ? b : a);
      cands.push({ hits: maxSingle.hits, kind: 'multi-emitter-max', confidence: 'raw-multi-emitter-max', evidence: parsed.length + ' emitters, max single=' + maxSingle.hits + ': ' + maxSingle.text });
    }
  }
  if (!cands.length) return null;
  return cands.reduce((a, b) => b.hits > a.hits ? b : a);
}

/**
 * 描述型周期弹幕：同一句话内「持续 X 秒 / 每 Y 秒 / 发射 Z 发」共同修饰某个造成伤害的 Param。
 * 只在该 Param 位于周期短语之后、且期间没有「随后/然后/结束时」等一次性事件分隔时生效。
 */
function textPeriodic(slotInfo, hit) {
  if (!hit || !hit.paramKey) return null;
  const desc = String(slotInfo.desc || '');
  // 召唤物每次自爆一次：每 X 秒召唤、法阵持续 D 秒 → D/X 个召唤物各造成一次 Param 伤害。
  if (hit.damageType && hit.damageType.key === 'Minion') {
    const sm = desc.match(/每(?:隔)?\s*(?:&Param(\d+)&|(\d+(?:\.\d+)?))\s*秒召唤[^。\x0b\n]*?持续\s*(?:&Param(\d+)&|(\d+(?:\.\d+)?))秒/);
    if (sm) {
      const iv = sm[1] ? paramNum(slotInfo, 'Param' + sm[1]) : Number(sm[2]);
      const du = sm[3] ? paramNum(slotInfo, 'Param' + sm[3]) : Number(sm[4]);
      if (iv > 0 && du > 0) return { hits: du / iv, kind: 'text-summon-count', matchedDesc: true, confidence: 'text-summon-count', evidence: 'desc: summon every ' + iv + 's for ' + du + 's → ' + (du / iv) + ' summons × one self-destruct each' };
    }
  }
  const key = '&' + hit.paramKey + '&';
  const at = desc.indexOf(key);
  if (at < 0) return null;
  // 当前句：向前后找到 。\x0b\n 边界
  let a = Math.max(desc.lastIndexOf('。', at - 1), desc.lastIndexOf('\x0b', at - 1), desc.lastIndexOf('\n', at - 1));
  let b = desc.length;
  ['。', '\x0b', '\n'].forEach(function (ch) { const p = desc.indexOf(ch, at); if (p >= 0 && p < b) b = p; });
  const sent = desc.slice(a + 1, b);
  const localAt = at - (a + 1);
  // 1) 多枚飞镖/每枚多轮：发射2枚…每1枚…8轮 → 16 次
  if (/发射|扔出|射出/.test(sent)) {
    const rm = sent.match(/(?:发射|扔出|射出)\s*(?:&Param(\d+)&|(\d+)|([一二两三四五六七八九十]+))\s*(?:枚|道|个|颗)[^。]*?每\s*(?:1|一)?\s*(?:枚|道|个|颗)[^。]*?(\d+)\s*(?:轮|次)/);
    if (rm) {
      const n1 = rm[1] ? paramNum(slotInfo, 'Param' + rm[1]) : (rm[2] ? Number(rm[2]) : ({ '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5 }[rm[3]] || 0));
      const n2 = Number(rm[4]);
      if (n1 > 0 && n2 > 0) return { hits: n1 * n2, kind: 'text-multi-round', matchedDesc: true, confidence: 'text-multi-round', evidence: 'desc: ' + n1 + ' projectiles × ' + n2 + ' rounds = ' + (n1 * n2) + ' hits/cast' };
    }
  }
  // 2) 周期领域：同句出现「每/每隔 X 秒」+「持续/存在/最多持续打击 D 秒」。
  let im = null, periods = [];
  const ire = /每(?:间)?隔?\s*(?:&Param(\d+)&|(\d+(?:\.\d+)?)|一)?\s*秒/g;
  let p;
  while ((p = ire.exec(sent))) {
    if (p.index < localAt) periods.push(p);
  }
  if (!periods.length) return null;
  im = periods[periods.length - 1];
  const between = sent.slice(im.index, localAt);
  if (/随后|然后|结束时|再次施放|之后产生|引爆/.test(between)) return null;
  if (/星芒|风墙|印记/.test(between) && !/造成|攻击/.test(sent.slice(im.index, im.index + 8))) return null;
  const dre = /(?:最多)?(?:持续|存在)(?:打击)?[^。\x0b\n\d]{0,12}?(?:&Param(\d+)&|(\d+(?:\.\d+)?))\s*秒/g;
  const durations = []; let dm;
  while ((dm = dre.exec(sent))) {
    if (dm[0].indexOf('每') >= 0) continue;
    const dv = dm[1] ? paramNum(slotInfo, 'Param' + dm[1]) : Number(dm[2]);
    if (dv > 0) durations.push(dv);
  }
  if (!durations.length) {
    // 例：枫「庇护持续期间，每间隔1.5秒…」；持续时间由技能 Param2 的 (BuffValue,Time) 给出。
    const bm = desc.match(/Param(\d+):\s*&Param\1&\s*\(BuffValue,Time\)/);
    if (bm) { const bv = paramNum(slotInfo, 'Param' + bm[1]); if (bv > 0) durations.push(bv); }
  }
  if (!durations.length) return null;
  // 同一句可能有「持续缓慢移动，每0.5秒…持续8秒」；真正的领域寿命取较大的那个明确秒数。
  const duration = Math.max.apply(null, durations);
  let interval;
  if (im[1]) interval = paramNum(slotInfo, 'Param' + im[1]);
  else if (im[2]) interval = Number(im[2]);
  else interval = 1;
  const preCount = sent.slice(im.index, Math.min(sent.length, localAt + 4));
  let count = 1;
  const cm = preCount.match(/(?:发射|射出|扔出|产生|挥出|打出|投出|落下)\s*(?:&Param(\d+)&|(\d+)|([一二两三四五六七八九十]+))\s*(?:发|枚|道|个|颗|只|顶|把)/);
  if (cm) {
    if (cm[1]) count = paramNum(slotInfo, 'Param' + cm[1]);
    else if (cm[2]) count = Number(cm[2]);
    else count = ({ '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 })[cm[3]] || 1;
  }
  if (!(duration > 0) || !(interval > 0) || !(count > 0)) return null;
  const hits = duration / interval * count;
  return { hits: hits, kind: 'text-periodic', matchedDesc: true, confidence: 'text-periodic-duration+interval', evidence: 'desc: duration=' + duration + 's, interval=' + interval + 's, projectiles=' + count + ' → ' + hits.toFixed(4) + ' hits/cast', periodicBase: { duration: duration, interval: interval, projectiles: count } };
}

function buildHit(slotInfo, hit) {
  if (hit.missing) {
    let type = null;
    const mt = String(hit.damageTypeText || '').match(/^(Auto Attack|Skill|Ultimate|Mark|Minion)\b/);
    if (mt) type = TYPE[mt[1]];
    const desc = String(slotInfo.desc || '');
    const referenced = desc.indexOf('&' + hit.paramKey + '&') >= 0 || Number(hit.repeatFromDesc) > 0;
    if (!referenced) {
      return {
        missing: false, rawRowMissing: true, orphanedReference: true, type: null,
        paramKey: hit.paramKey, hitDamageId: hit.hitDamageId, hitsPerCast: 0,
        confidence: 'orphan-hitdamage-reference',
        evidence: 'Skill.' + slotInfo.skillId + '.' + hit.paramKey + '=' + (hit.rawReference || 'HitDamage,DamageNum,' + hit.hitDamageId)
          + ' 为残留 HitDamage 引用；paramsTooltips 对应项为空，且技能描述从未引用 &' + hit.paramKey + '&（仅列于参数表）；无倍率/类型/消费路径，按孤立引用保留 0 且不计 DPS，不猜行值'
      };
    }
    return { missing: true, type, paramKey: hit.paramKey, hitDamageId: hit.hitDamageId, hitsPerCast: 0, confidence: 'missing-hitdamage-row', evidence: hit.rawReference || hit.note || 'HitDamage.json 缺少该行（技能描述引用了该参数）' };
  }
  const type = hit.damageType && TYPE[hit.damageType.key];
  if (!type) return null;
  const hint = Number(hit.repeatFromDesc) > 0 ? Number(hit.repeatFromDesc) : null;
  const rc = rawCandidate(hit, slotInfo.desc, slotInfo);
  const tc = textPeriodic(slotInfo, hit);
  let chosen;
  if (hint != null && hint > 1) {
    // 文本明说 xM 时以 M 为主；raw 只可能在同一个 emitter 上给出更多真实周期段（例如描述 x6 但实体 6 次 + 另 1 弹体时保持文本 6 更保守）。
    if (rc && rc.kind === 'single' && rc.hits > hint && rc.hits > 1) {
      // 文本 xN 指的是同一参数总次数；除非 raw 只有单个周期 emitter 且 hits 明显来自 hitSources 的 N hits，否则不覆盖。
      chosen = { hits: hint, kind: 'text-repeat', confidence: 'text-repeat', evidence: hit.repeatFromDesc + 'x from desc; raw candidate=' + rc.hits + ' (' + rc.kind + ')' };
      if (/hit interval/.test(rc.evidence) && /hits/.test(rc.evidence) && hint !== rc.hits) {
        chosen = { hits: Math.max(hint, rc.hits), kind: 'text+raw-single-area', confidence: 'text+raw-single-area', evidence: 'text x' + hint + '; ' + rc.evidence };
      }
    } else chosen = { hits: hint, kind: 'text-repeat', confidence: 'text-repeat', evidence: hit.repeatFromDesc + 'x from desc' + (rc ? '; raw=' + rc.hits + ' (' + rc.kind + ')' : '') };
  } else if (tc && (!rc || !rc.matchedDesc || rc.hits === 1)) {
    // 描述给出明确周期/持续/发数，而 raw 只是单发占位、生命周期不符或变体属另一效果时，以文字公式为准。
    chosen = tc;
  } else if (rc) {
    chosen = rc;
    if (hint === 1 && rc.hits > 1 && rc.kind !== 'text-repeat') chosen = Object.assign({}, rc, { evidence: rc.evidence + '; (text has no xN)' });
  } else {
    chosen = { hits: 1, kind: 'default-one', confidence: 'default-single-hit', evidence: 'no repeat hint / hitSources; count 1' };
  }
  chosen.hits = Math.max(1, Math.round(chosen.hits));
  // 同一 Param 在技能描述中多次出现，代表多个阶段都用同一档倍率（如师渺六连击 P1/P1/P2/P3/P3/P4）。
  const occ = (String(slotInfo.desc || '').match(new RegExp('&' + hit.paramKey + '&', 'g')) || []).length;
  if (occ > 1 && chosen.hits > 0) {
    chosen.hits *= occ;
    chosen.confidence = (chosen.confidence || '') + '+placeholder-multiplicity';
    chosen.evidence = (chosen.evidence || '') + '; same Param referenced ' + occ + ' times in desc → ×' + occ;
  }
  return { missing: false, type: type, paramKey: hit.paramKey, hitDamageId: hit.hitDamageId, hitsPerCast: chosen.hits, confidence: chosen.confidence, evidence: chosen.evidence, periodicBase: chosen.periodicBase || null, fractionByLevel: hit.fractionByLevel, levelType: hit.levelType ? hit.levelType.scale : null, rawRepeat: hint };
}

function build() {
  const out = { meta: { generatedAt: new Date().toISOString(), source: 'tools/dps-hit-lib.js → paramsTooltips.hitSources / areaEffectVariants / desc repeat', basis: 'hitsPerCast (every cast, before cooldown)', counts: {}, confidence: {}, conflicts: [], missingRows: [], orphanHitDamageRefs: [], crossSlotDuplicates: [], unresolvedRepeats: [] }, chars: {} };
  let maygi = null;
  try { maygi = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/data/maygi-ref.json'), 'utf8')); } catch (e) {}
  site.forEach(function (c) {
    const r = raw[String(c.sid)]; if (!r) return;
    const decoded = lib.buildCharacterHits(r);
    const skillHits = {}, entries = [], unresolved = [];
    SLOTS.forEach(function (slot) {
      const s = decoded.skills[slot]; if (!s) return;
      const obj = {};
      s.hits.forEach(function (hit) {
        const e = buildHit(s, hit); if (!e) return;
        const ov = HIT_OVERRIDES[[c.id, slot, hit.paramKey].join('|')];
        if (ov) { e.hitsPerCast = ov.hits; e.confidence = ov.confidence; e.evidence = ov.evidence; }
        const row = Object.assign({ slot: slot, skillId: s.skillId, skillName: s.name }, e);
        row._fractions = e.fractionByLevel || [];
        row.countedInDps = true;
        delete row.fractionByLevel;
        entries.push(row);
        out.meta.counts.entries = (out.meta.counts.entries || 0) + 1;
        out.meta.confidence[e.confidence] = (out.meta.confidence[e.confidence] || 0) + 1;
        out.meta.counts['slot.' + slot] = (out.meta.counts['slot.' + slot] || 0) + 1;
        if (e.orphanedReference) {
          row.countedInDps = false;
          out.meta.orphanHitDamageRefs.push({ charId: c.id, charName: c.name, slot: slot, skill: s.name, paramKey: e.paramKey, hitDamageId: e.hitDamageId, rawRowMissing: true, countedInDps: false, evidence: e.evidence });
          out.meta.counts.orphanHitDamageRefs = (out.meta.counts.orphanHitDamageRefs || 0) + 1;
          return;
        }
        if (e.missing) {
          unresolved.push(row);
          out.meta.missingRows.push({ charId: c.id, charName: c.name, slot: slot, skill: s.name, paramKey: e.paramKey, hitDamageId: e.hitDamageId });
          return;
        }
        if (e.confidence.indexOf('multi-emitter') >= 0 || e.confidence.indexOf('max') >= 0) {
          out.meta.conflicts.push({ charId: c.id, charName: c.name, slot: slot, skill: s.name, paramKey: e.paramKey, hitDamageId: e.hitDamageId, hitsPerCast: e.hitsPerCast, confidence: e.confidence, evidence: e.evidence });
        }
        const arr = e.fractionByLevel || [];
        if (!arr.length) return;
        const dst = obj[e.type] || (obj[e.type] = new Array(13).fill(0));
        for (let i = 0; i < 13; i++) dst[i] += (Number(arr[Math.min(i, arr.length - 1)]) || 0) * e.hitsPerCast;
      });
      Object.keys(obj).forEach(function (k) { obj[k] = obj[k].map(function (v) { return Math.round(v * 1e6) / 1e6; }); });
      if (Object.keys(obj).length) skillHits[slot] = obj;
    });
    // 跨槽位重复消费：多娜 130310003 是灵巧态普攻行（SkillId=13010002），已被 normalAtk.Param2 消费；
    // 主控技参数表里残留的 Param2/Param3 未被描述引用，两处均不得再计入技能槽。
    const normalOwners = {};
    entries.forEach(function (e) { if (e.slot === 'normalAtk' && !e.missing && !e.orphanedReference) normalOwners[String(e.hitDamageId)] = e; });
    const crossSlotSeen = {};
    SLOTS.forEach(function (slot) {
      if (slot === 'normalAtk') return;
      const s = decoded.skills[slot]; if (!s) return;
      const desc = String(s.desc || '');
      entries.forEach(function (e) {
        if (e.slot !== slot || e.missing || e.orphanedReference) return;
        const key = String(e.hitDamageId);
        const owner = normalOwners[key];
        if (!owner || crossSlotSeen[key] || e.type !== 'normal' || owner.type !== 'normal') return;
        if (desc.indexOf('&' + e.paramKey + '&') >= 0) return;
        const peers = entries.filter(function (x) { return x.slot === slot && !x.missing && String(x.hitDamageId) === key; });
        peers.forEach(function (pe) {
          pe.countedInDps = false;
          pe.duplicateDisposition = 'already-counted-by-normalAtk';
          pe.duplicateWith = 'normalAtk.' + owner.paramKey;
          const arr = skillHits[slot] && skillHits[slot][pe.type];
          if (arr) for (let i = 0; i < 13; i++) arr[i] = Math.max(0, arr[i] - ((Number(pe._fractions[Math.min(i, Math.max(0, pe._fractions.length - 1))]) || 0) * pe.hitsPerCast));
        });
        Object.keys(skillHits[slot] || {}).forEach(function (k) { skillHits[slot][k] = skillHits[slot][k].map(function (v) { return Math.round(v * 1e6) / 1e6; }); });
        const rec = { charId: c.id, charName: c.name, slot: slot, skill: s.name, hitDamageId: key, params: ['normalAtk.' + owner.paramKey].concat(peers.map(function (pe) { return slot + '.' + pe.paramKey; })), disposition: 'already-counted-by-normalAtk-other-params-suppressed', desc: desc.slice(0, 200) };
        out.meta.duplicates.push(rec);
        out.meta.crossSlotDuplicates.push(rec);
        crossSlotSeen[key] = true;
      });
    });
    // 重复 hitDamageId：两个不同参数都引用同一行时，看是否都在技能描述里被占位符引用。
    // 都在引用 => 按两个独立阶段保留；只有一个引用 => 标为待复核的疑似重复消费。
    SLOTS.forEach(function (slot) {
      const s = decoded.skills[slot]; if (!s) return;
      const desc = String(s.desc || '');
      const groups = {};
      entries.forEach(function (e) { if (e.slot === slot && !e.missing && !e.orphanedReference && e.countedInDps !== false) (groups[String(e.hitDamageId)] = groups[String(e.hitDamageId)] || []).push(e); });
      Object.keys(groups).forEach(function (id) {
        const g = groups[id]; if (g.length < 2) return;
        const refs = g.map(function (e) { return desc.indexOf('&' + e.paramKey + '&') >= 0; });
        const independent = refs.every(Boolean);
        g.forEach(function (e) { e.duplicateGroupSize = g.length; e.duplicateDisposition = independent ? 'independent-stages-both-params-referenced' : 'unresolved-possibly-duplicate-consumption'; });
        if (!independent) {
          // 未确认的重复消费：只保留第一处进入 DPS，其余仍留在 entries 审计中但不重复计伤害。
          g.slice(1).forEach(function (e) {
            e.countedInDps = false;
            const arr = skillHits[slot] && skillHits[slot][e.type];
            if (arr) for (let i = 0; i < 13; i++) arr[i] = Math.max(0, arr[i] - ((Number(e._fractions[Math.min(i, Math.max(0, e._fractions.length - 1))]) || 0) * e.hitsPerCast));
          });
          Object.keys(skillHits[slot] || {}).forEach(function (k) { skillHits[slot][k] = skillHits[slot][k].map(function (v) { return Math.round(v * 1e6) / 1e6; }); });
        }
        const rec = { charId: c.id, charName: c.name, slot: slot, skill: s.name, hitDamageId: id, params: g.map(function (e) { return e.paramKey; }), disposition: independent ? 'independent-stages-both-params-referenced' : 'unresolved-possibly-duplicate-consumption', desc: desc.slice(0, 200) };
        out.meta.duplicates = out.meta.duplicates || [];
        out.meta.duplicates.push(rec);
        if (!independent) out.meta.unresolvedRepeats.push(rec);
      });
    });
    entries.forEach(function (e) { e.fractionCurve = e._fractions || []; delete e._fractions; });
    // 自检：13 档、有限、非负
    Object.keys(skillHits).forEach(function (slot) { Object.keys(skillHits[slot]).forEach(function (tp) {
      const a = skillHits[slot][tp];
      if (a.length !== 13 || !a.every(v => Number.isFinite(v) && v >= 0)) throw new Error('bad skillHits array: ' + c.id + ' ' + slot + ' ' + tp);
    }); });
    const mods = (HIT_MODIFIERS[c.id] || []).map(function (m) {
      const p = (c.potentials || []).find(x => String(x.potId) === m.potId);
      return Object.assign({ potName: p ? p.name : m.potId }, m);
    });
    const markProcRate = maygi && maygi.chars && maygi.chars[c.id] && maygi.chars[c.id].final && maygi.chars[c.id].final.derived && Number(maygi.chars[c.id].final.derived.markProcRate);
    out.chars[c.id] = { skillHits: skillHits, entries: entries, unresolved: unresolved, modifiers: mods, markProcRate: markProcRate > 0 ? Math.min(1, markProcRate) : 0 };
    out.meta.counts.chars = (out.meta.counts.chars || 0) + 1;
  });
  return out;
}

if (require.main === module) {
  const out = build();
  const file = path.join(ROOT, 'assets/data/hit-schedule.json');
  fs.writeFileSync(file, JSON.stringify(out), 'utf8');
  console.log('hit-schedule: chars ' + out.meta.counts.chars + ', entries ' + out.meta.counts.entries + ', missing rows ' + out.meta.missingRows.length + ', orphan refs ' + out.meta.orphanHitDamageRefs.length + ', conflicts/guards ' + out.meta.conflicts.length);
  console.log('confidence', JSON.stringify(out.meta.confidence));
  const ch = out.chars.chixia || {};
  const e = (ch.entries || []).find(x => x.slot === 'ultimate' && x.paramKey === 'Param1');
  console.log('chixia ultimate P1', e && JSON.stringify({ hits: e.hitsPerCast, confidence: e.confidence, evidence: e.evidence }));
  for (const [cid, slot, p] of [['tiliya', 'ultimate', 'Param2'], ['jinglin', 'supportSkill', 'Param1'], ['kanasi', 'skill', 'Param2']]) {
    const x = (out.chars[cid]?.entries || []).find(y => y.slot === slot && y.paramKey === p);
    console.log(cid, slot, p, x ? x.hitsPerCast + ' (' + x.confidence + ')' : 'n/a');
  }
  if (process.argv.indexOf('--check') >= 0) {
    if (out.meta.missingRows.length !== 0) throw new Error('expected zero referenced missing HitDamage rows');
    const orphans = out.meta.orphanHitDamageRefs || [];
    if (orphans.length !== 3) throw new Error('expected exactly 3 orphan HitDamage references');
    for (const id of [141400002, 141400003, 158400001]) {
      const row = orphans.find(x => Number(x.hitDamageId) === id);
      if (!row || row.countedInDps !== false || row.rawRowMissing !== true) throw new Error('orphan HitDamage reference not classified: ' + id);
    }
    for (const cid of ['chixia', 'lalusy']) {
      const ch = out.chars[cid];
      if ((ch.unresolved || []).length) throw new Error(cid + ' has unresolved referenced hits');
      for (const e of ch.entries.filter(x => x.rawRowMissing)) {
        if (e.missing !== false || e.hitsPerCast !== 0 || e.countedInDps !== false) throw new Error(cid + ' orphan entry invariant failed');
      }
    }
    if ((out.meta.unresolvedRepeats || []).length !== 0) throw new Error('expected zero unresolved duplicate consumptions');
    const duonaDup = (out.meta.crossSlotDuplicates || []).find(x => x.charId === 'duona' && String(x.hitDamageId) === '130310003');
    if (!duonaDup) throw new Error('Duona 130310003 cross-slot duplicate record missing');
    const duonaDupEntries = out.chars.duona.entries.filter(e => String(e.hitDamageId) === '130310003');
    if (duonaDupEntries.filter(e => e.slot === 'normalAtk' && e.countedInDps === true).length !== 1 || duonaDupEntries.filter(e => e.slot === 'skill' && e.countedInDps === false).length !== 2) throw new Error('Duona 130310003 must only be counted in normalAtk.Param2');
    const jt = out.chars.jiaotang.entries.find(e => e.slot === 'supportSkill' && e.paramKey === 'Param2');
    if (!jt || jt.hitsPerCast !== 5) throw new Error('Jiaotang support Param2 should be 5 notes');
    if (!e || e.hitsPerCast !== 15) throw new Error('Chixia ult should be 15 hits');
    console.log('check passed');
  }
}
module.exports = { build: build, buildHit: buildHit, rawCandidate: rawCandidate };
