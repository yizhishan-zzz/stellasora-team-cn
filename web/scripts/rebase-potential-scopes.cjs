/**
 * 将增强后的潜能受益对象（raw-local 草稿）与线上基线 dps-scope 的数值模型合并：
 * - 对象未变：保留线上基线的有效值（避免重新生成器版本不同导致全站数值漂移）；
 * - 对象被纠正：把基线中原本加总的值按草稿的新对象比例重分配（总额守恒）；
 * - 线上旧数据因不支持而缺失的 defFlat / 新识别条目：采用增强草稿的值；
 * - 只写合并版 data/dps-scope.json，不写线上共享 assets/data/dps-scope.json。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const BASELINE = path.resolve(__dirname, '..', 'assets/data/dps-scope.json');
const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const draft = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dps-scope.raw-local.json'), 'utf8'));
const out = structuredClone(baseline);
out.generatedAt = new Date().toISOString();
out.source = baseline.source + ' + local enhanced recipient rules (scripts/build-potential-scopes-local.cjs)';
out.localEnhancement = { baselineGeneratedAt: baseline.generatedAt, rules: '敌方易伤全队共享；我方增伤按文本指定对象，未指明默认全队；元素/职业复合限定；缺失的防御类词条补齐' };
const T = {
  simple: k => ({ simple: k }),
  filter: (elements, roles, positions, excludeOwner) => ({ filter: { elements: [...elements].sort(), roles: [...roles].sort(), positions: [...positions].sort(), excludeOwner: !!excludeOwner } }),
};
function targetKey(t) { return t.simple ? t.simple : 'F:' + JSON.stringify([t.filter.elements, t.filter.roles, t.filter.positions, t.filter.excludeOwner]); }
function flattenLevel(lv) {
  const map = {};
  function add(target, stats) {
    if (!stats || typeof stats !== 'object') return;
    for (const [k, v] of Object.entries(stats)) {
      if (v && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) { if (typeof sv !== 'number' || !isFinite(sv)) continue; const leaf = k + '.' + sk; (map[leaf] ||= []).push({ target, value: sv }); }
      else if (typeof v === 'number' && isFinite(v)) (map[k] ||= []).push({ target, value: v });
    }
  }
  for (const k of ['self', 'team', 'enemy']) if (lv[k]) add(T.simple(k), lv[k]);
  if (lv.main) add(T.filter([], [], ['main'], false), lv.main);
  if (lv.support) add(T.filter([], [], ['support'], false), lv.support);
  if (lv.elements) for (const [el, obj] of Object.entries(lv.elements)) add(T.filter([el], [], [], false), obj);
  if (Array.isArray(lv.filtered)) for (const f of lv.filtered) add(T.filter(f.elements || [], f.roles || [], f.positions || [], f.excludeOwner), f.stats);
  return map;
}
function addStat(bucket, stat, value) {
  const p = stat.indexOf('.');
  if (p < 0) { bucket[stat] = (Number(bucket[stat]) || 0) + value; return; }
  const parent = stat.slice(0, p), child = stat.slice(p + 1);
  if (!bucket[parent] || typeof bucket[parent] !== 'object') bucket[parent] = {};
  bucket[parent][child] = (Number(bucket[parent][child]) || 0) + value;
}
function put(buckets, t, stat, value) {
  if (!value || !isFinite(value)) return;
  if (t.simple) { addStat(buckets[t.simple] || (buckets[t.simple] = {}), stat, value); return; }
  const f = t.filter;
  if (f.elements.length === 1 && !f.roles.length && !f.positions.length && !f.excludeOwner) { const el = f.elements[0]; const es = buckets.elements || (buckets.elements = {}); addStat(es[el] || (es[el] = {}), stat, value); return; }
  if (!f.elements.length && !f.roles.length && !f.excludeOwner && f.positions.length === 1 && (f.positions[0] === 'main' || f.positions[0] === 'support')) { const k = f.positions[0]; addStat(buckets[k] || (buckets[k] = {}), stat, value); return; }
  if (!Array.isArray(buckets.filtered)) buckets.filtered = [];
  const key = JSON.stringify([f.elements, f.roles, f.positions, f.excludeOwner]);
  let ent = buckets.filtered.find(x => x.key === key);
  if (!ent) { ent = { key, elements: f.elements, roles: f.roles, positions: f.positions, excludeOwner: f.excludeOwner, stats: {} }; buckets.filtered.push(ent); }
  addStat(ent.stats, stat, value);
}
const stats = { potentialsChanged: 0, statGroupsMoved: 0, statGroupsAdded: 0, valuesRebalanced: 0, skippedSpecial: 0 };
function hasSpecial(lv) { return !!(lv && lv.teamExceptElements); }
function rebaseLevel(oldLv, newLv) {
  if (!newLv || typeof newLv !== 'object') return structuredClone(oldLv);
  const a = flattenLevel(oldLv), b = flattenLevel(newLv), buckets = {};
  const all = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const stat of all) {
    if (/\.unknown$/.test(stat)) continue;
    const oldList = (a[stat] || []).filter(x => Number.isFinite(x.value) && x.value !== 0);
    const newList = (b[stat] || []).filter(x => Number.isFinite(x.value) && x.value !== 0);
    if (!newList.length) { for (const x of oldList) put(buckets, x.target, stat, x.value); continue; }
    if (!oldList.length) { stats.statGroupsAdded++; for (const x of newList) put(buckets, x.target, stat, x.value); continue; }
    const oldKeys = new Set(oldList.map(x => targetKey(x.target))), newKeys = new Set(newList.map(x => targetKey(x.target)));
    const same = oldKeys.size === newKeys.size && [...oldKeys].every(k => newKeys.has(k));
    if (same) { for (const x of oldList) put(buckets, x.target, stat, x.value); continue; }
    stats.statGroupsMoved++;
    const oldTotal = oldList.reduce((s, x) => s + x.value, 0), newTotal = newList.reduce((s, x) => s + x.value, 0);
    if (!oldTotal || !newTotal || Math.sign(oldTotal) !== Math.sign(newTotal)) { for (const x of newList) put(buckets, x.target, stat, x.value); continue; }
    stats.valuesRebalanced++;
    for (const x of newList) put(buckets, x.target, stat, Math.round(x.value * oldTotal / newTotal * 1e6) / 1e6);
  }
  return buckets;
}
for (const [cid, ch] of Object.entries(baseline.chars)) {
  if (!out.chars[cid]) out.chars[cid] = structuredClone(ch);
  for (const [pid, p] of Object.entries(ch.potentials || {})) {
    const levelsOld = p.levels || null, branchesOld = p.branches || null;
    const q = draft.chars[cid] && draft.chars[cid].potentials && draft.chars[cid].potentials[pid];
    if (!q) continue;
    const allOld = levelsOld || (branchesOld || []).flatMap(b => b.levels || []);
    if (allOld.some(hasSpecial)) { stats.skippedSpecial++; continue; }
    // 旧基线整条未解析（如只有防御类词条）：直接采用增强草稿的数值与条件分支。
    if (allOld.every(lv => !lv || Object.keys(lv).length === 0)) {
      const mappedLevels = q.levels && q.levels.map(lv => rebaseLevel({}, lv));
      const mappedBranches = q.branches && q.branches.map(br => ({ ...br, levels: (br.levels || []).map(lv => rebaseLevel({}, lv)) }));
      const anyVal = (mappedLevels || []).some(lv => Object.keys(lv).length) || (mappedBranches || []).some(br => br.levels.some(lv => Object.keys(lv).length));
      if (anyVal) { stats.potentialsChanged++; const nextPot = { ...out.chars[cid].potentials[pid], ...(mappedLevels ? { levels: mappedLevels } : { branches: mappedBranches }), localRecipientFix: true }; if (!mappedLevels) delete nextPot.levels; out.chars[cid].potentials[pid] = nextPot; }
      continue;
    }
    let changed = false;
    let newLevels;
    if (levelsOld) newLevels = levelsOld.map((lv, i) => { const r = rebaseLevel(lv, q.levels && q.levels[i]); if (JSON.stringify(r) !== JSON.stringify(lv)) changed = true; return r; });
    let newBranches;
    if (branchesOld) newBranches = branchesOld.map((b, bi) => ({ ...b, levels: (b.levels || []).map((lv, i) => { const r = rebaseLevel(lv, q.branches && q.branches[bi] && q.branches[bi].levels && q.branches[bi].levels[i]); if (JSON.stringify(r) !== JSON.stringify(lv)) changed = true; return r; }) }));
    if (!changed) continue;
    stats.potentialsChanged++;
    const orig = out.chars[cid].potentials[pid];
    if (newLevels) out.chars[cid].potentials[pid] = { ...orig, levels: newLevels, localRecipientFix: true };
    else out.chars[cid].potentials[pid] = { ...orig, branches: newBranches, localRecipientFix: true };
  }
}
// 普通潜能（金/彩/通用）上限 9 档；核心潜能本身固定 1 档，其中技能成长型的效果表保留技能等级 1–13 的档位。
const POT_META = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', 'assets/data/potential-levels.json'), 'utf8'));
let trimmed = 0, coreSkillTables = 0, coreFixedTables = 0;
for (const [cid, ch] of Object.entries(out.chars)) for (const [pid, p] of Object.entries(ch.potentials || {})) {
  const meta = (POT_META[cid] || {})[pid] || {};
  const core = /Core$/.test(String(meta.group || ''));
  if (core) { if (Number(meta.max) > 1) coreSkillTables++; else coreFixedTables++; continue; }
  if (Array.isArray(p.levels) && p.levels.length > 9) { p.levels = p.levels.slice(0, 9); trimmed++; }
  if (Array.isArray(p.branches)) for (const br of p.branches) if (Array.isArray(br.levels) && br.levels.length > 9) { br.levels = br.levels.slice(0, 9); trimmed++; }
}
out.meta = { ...(baseline.meta || {}), localEnhancement: { ...stats, maxNormalPotentialLevel: 9, corePotentialTiers: 1, coreSkillLevelMax: 13, coreSkillTables, coreFixedTables, trimmedNormalLevelArrays: trimmed } };
const target = path.join(__dirname, '..', 'assets/data/dps-scope.json');
fs.writeFileSync(target, JSON.stringify(out), 'utf8');
console.log(JSON.stringify({ ...stats, bytes: fs.statSync(target).size }));
