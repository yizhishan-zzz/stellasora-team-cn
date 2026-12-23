/**
 * build-note-effects.js —— 导出秘纹主调 / 协奏的「无条件效果 + 完整作用域」
 *
 * 与旧版按描述关键词猜「全队增攻」不同，这里直接复用 dps-note-lib 对
 * 主调、h1、h2 的结构化解析结果，保留元素 / 站位 / 职业 / 花令旅团 /
 * 敌方易伤等 scope。运行时只按 scope 对实际受益者生效。
 *
 * 输出：assets/data/note-effects.json
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const note = require('./dps-note-lib.js');
const DATA = path.join(ROOT, 'assets', 'data');
const SS = path.join(__dirname, 'ss-data');

const patterns = JSON.parse(fs.readFileSync(path.join(DATA, 'patterns.json'), 'utf8')).patterns || [];
const discSkills = JSON.parse(fs.readFileSync(path.join(DATA, 'disc-skills.json'), 'utf8'));
const discRaw = JSON.parse(fs.readFileSync(path.join(SS, 'disc.json'), 'utf8'));
const out = { generatedAt: new Date().toISOString(), source: 'dps-note-lib.js / ss-data', patterns: {} };

function slimEffect(e) {
  if (!e || !e.stat) return null;
  const o = {
    stat: e.stat,
    element: e.element || e.damageElement || null,
    values: (e.values || []).map(function (v) { return Math.round((Number(v) || 0) * 1e6) / 1e6; }),
    scope: e.scope || null
  };
  if (e.damageElement) o.damageElement = e.damageElement;
  if (e.damageType) o.damageType = e.damageType;
  if (e.vuln) o.vuln = true;
  if (e.valuesRaw) o.valuesRaw = e.valuesRaw;
  return o;
}

function effectsOf(desc) {
  const res = [];
  ((desc && desc.clauses) || []).forEach(function (c) {
    if (c.conditional) return;
    (c.effects || []).forEach(function (e) {
      const s = slimEffect(e);
      if (s && s.values.some(function (v) { return v !== 0; })) res.push(s);
    });
  });
  return res;
}

let chars = 0, np = 0;
patterns.forEach(function (p) {
  const raw = discRaw[String(p.sid)]; const ds = discSkills[p.id];
  if (!raw || !ds) return;
  let d = null;
  try { d = note.describePatternNotes(raw, ds, SS); } catch (e) { d = null; }
  if (!d) return;
  const rec = {};
  try {
    const ms = note.describeMainSkill(raw.mainSkill, ds, SS);
    if (ms) {
      const pl = ms.paramsLevels || note.parseParamsToLevels(raw.mainSkill.params || (ds.main && ds.main.params) || '');
      const clauses = note.parseSecondaryClauses(ms.descRaw, pl, ms.maxLevel || pl.length || 1);
      const effects = effectsOf({ clauses: clauses });
      if (effects.length) rec.main = { effects: effects, maxLevel: ms.maxLevel || pl.length || 1, desc: ms.desc };
    }
  } catch (e) {}
  ['h1', 'h2'].forEach(function (hk) {
    const sec = d[hk]; if (!sec) return;
    const effects = effectsOf(sec);
    if (!effects.length) return;
    rec[hk] = {
      effects: effects,
      reqs: (sec.levels || []).map(function (lv) { return lv.requirements || {}; }),
      maxLevel: (sec.levels || []).length || 5
    };
  });
  if (Object.keys(rec).length) { out.patterns[p.id] = rec; np++; }
});
fs.writeFileSync(path.join(DATA, 'note-effects.json'), JSON.stringify(out), 'utf8');
console.log('note-effects: patterns ' + np + ' / ' + patterns.length + ', bytes ' + fs.statSync(path.join(DATA, 'note-effects.json')).size);
['main', 'h1', 'h2'].forEach(function (k) {
  let n = 0; Object.keys(out.patterns).forEach(function (pid) { n += (out.patterns[pid][k] && out.patterns[pid][k].effects.length) || 0; });
  console.log('  ' + k + ' effects: ' + n);
});
