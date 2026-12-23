/**
 * check-dps.js —— DPS 计算器回归检查
 * 运行：node tools/check-dps.js
 *
 * 检查 65 支预设队全部可计算、每人 parts 之和 = 人物 DPS、全队 = 三人之和、
 * 面板/增伤分区字段齐全，以及作用域/条件场景/命中时间轴/potExtra/协奏/Maygi 参考断言。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'assets', 'data');
function read(n) { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, n), 'utf8')); }
const DATA = {};
DATA.characters = read('characters.json').characters;
DATA.patterns = read('patterns.json').patterns;
DATA.presetTeams = read('preset-teams.json').teams;
DATA.charSkills = read('character-skills.json');
DATA.charStats = read('character-stats.json');
DATA.potentialLevels = read('potential-levels.json');
DATA.discSkills = read('disc-skills.json');
DATA.charBuilds = read('char-builds.json');
DATA.emblems = read('emblems.json');
DATA.charEmblems = read('char-emblems.json');
DATA.dpsData = read('dps-data.json');
DATA.potExtra = read('pot-extra.json');
DATA.dpsScope = read('dps-scope.json');
DATA.noteEffects = read('note-effects.json');
DATA.talentScope = read('talent-scope.json');
DATA.hitSchedule = read('hit-schedule.json');
let maygi = null; try { maygi = read('maygi-ref.json'); } catch (e) {}

const sandbox = { DATA, console, window: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets/js/dps.js'), 'utf8'), sandbox);
const calc = sandbox.window.DpsCalc;
const TP = ['normal', 'skill', 'ult', 'mark', 'minion'];
let checks = 0, bad = 0;
function ok(cond, msg) { checks++; if (!cond) { bad++; console.log('  [X] ' + msg); } else if (process.env.DPS_VERBOSE) console.log('  [OK] ' + msg); }
function close(a, b, tol) { return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= (tol || 1e-8) * Math.max(1, Math.abs(a), Math.abs(b)); }

console.log('DPS 回归开始：' + DATA.presetTeams.length + ' 支队伍');
const summary = [];
for (const team of DATA.presetTeams) {
  const st = calc.defaultsFor(team);
  const r = calc.compute(team, st);
  ok(r && Number.isFinite(r.dps) && r.dps > 0, team.id + ' ' + team.name + ' DPS 有限且 > 0');
  ok(r.rows.length === (team.chars || []).length, team.id + ' 行数 = 队员数');
  let sumRows = 0;
  for (const row of r.rows) {
    const label = team.name + '/' + row.char.name;
    let sumParts = 0;
    for (const tp of TP) { ok(Number.isFinite(row.parts[tp]) && row.parts[tp] >= 0, label + ' parts.' + tp + ' 非负有限'); sumParts += row.parts[tp]; }
    ok(close(sumParts, row.dps, 1e-9), label + ' parts 之和 = 人物 DPS（' + sumParts + ' / ' + row.dps + '）');
    sumRows += row.dps;
    ok(row.panel && ['atk', 'hp', 'critRate', 'critDmg'].every(k => row.panel[k] && ['base', 'totalPct', 'allFriendly', 'squad', 'minionPct'].every(x => Number.isFinite(row.panel[k][x]))), label + ' 面板拆分字段齐全');
    ok(row.mods && row.mods.slotDmg && row.mods.elementDmg && row.mods.skillIntensity && row.mods.slotDmgTaken && row.mods.elementDmgTaken && Number.isFinite(row.mods.dmgMultiplier) && Number.isFinite(row.mods.VUL) && Number.isFinite(row.mods.PEN) && Number.isFinite(row.mods.critDmg) && row.mods.slotCritDmg, label + ' 增伤分区字段齐全');
    // 面板内部一致性：final = base * (1 + totalPct)
    ok(close(row.panel.atk.final, row.panel.atk.base * (1 + row.panel.atk.totalPct), 1e-9), label + ' ATK final = base×(1+totalPct)');
    ok(close(row.panel.hp.final, row.panel.hp.base * (1 + row.panel.hp.totalPct), 1e-9), label + ' HP final = base×(1+totalPct)');
    // 全队共享的敌方乘区必须与 debuffs 一致
    const expElemTaken = 1 + ((r.debuffs.element[row.char.element] || 0) + (r.debuffs.elementAll || 0));
    ok(close(row.mods.elementDmgTaken, expElemTaken, 1e-9), label + ' elementDmgTaken = 全队共享敌方桶');
  }
  ok(close(sumRows, r.dps, 1e-9), team.id + ' 全队 DPS = 三人 DPS 之和');
  summary.push({ id: team.id, name: team.name, dps: r.dps, rows: r.rows.length });
}

// ---- scope 断言 ----
const sc = DATA.dpsScope.chars;
ok(sc.hualing.potentials['515713'].levels[8].self.elementDmg.dark > 0 && sc.hualing.potentials['515713'].levels[8].elements.dark.elementDmg.dark > 0, '花铃 515713 同时拆出自身暗伤与全队暗系暗伤');
ok(sc.hualing.potentials['515731'].levels[8].elements.dark.atkPct > 0 && !sc.hualing.potentials['515731'].levels[8].self, '花铃 515731 是暗系全队攻击，不是自身');
ok(sc.tiliya.potentials['510721'].levels[0].enemy.elementDmgTaken.light > 0, '缇莉娅 510721 进入敌方 elementDmgTaken');
ok(Object.keys(sc.allie.potentials['513942'].levels[8].self.intensity).length === 1 && sc.allie.potentials['513942'].levels[8].self.intensity.ult > 0, '艾蕾 513942 只给绝招 intensity 一次');
ok(Object.keys(sc.allie.potentials['513943'].levels[8].self.intensity).length === 1 && sc.allie.potentials['513943'].levels[8].self.intensity.ult > 0, '艾蕾 513943 只给绝招 intensity');
ok(sc['firstlight-noya'].potentials['516241'].levels[8].self.skillDmg > 0, '尘沙 516241 的静态技能增伤进入自身技能桶');
ok(sc.dongxiang.potentials['513443'].levels[5].self.ultDmg > 3 && sc.dongxiang.potentials['513443'].levels[5].self.ultDmg < 7, '冬香 513443 按 Maygi 平均层数折算（不再 +1200% 永久，也不是只算 1 层）');
ok(sc.lalusy.potentials['515843'].levels[5].elements.fire.atkPct > 0.2 && sc.lalusy.potentials['515843'].levels[5].elements.fire.atkPct < 0.8, '菈露 515843 变身叠层按平均有效值折算（不再 +350% 永久）');
ok(sc.duona.potentials['513022'].levels[0].self.intensity && Number(sc.duona.potentials['513022'].levels[0].self.intensity.skill) > 1.5 && Number(sc.duona.potentials['513022'].levels[0].self.intensity.skill) < 1.9, '多娜 513022 按 Maygi 平均 17 层折算为技能倍率（+170%，不是 +300%）');
ok(DATA.dpsScope.meta && DATA.dpsScope.meta.maygiUptimePotentials > 300, 'Maygi Uptime 覆盖已写入 scope 生成元数据');
ok(sc.leafia.potentials['516129'].branches && sc.leafia.potentials['516129'].branches.length === 2, '优叶 516129 拆成「全队地系」与「仅 1 名地系」两个互斥分支');
ok(sc.hualing.potentials['515713'].countScale && sc.hualing.potentials['515713'].countScale.element === 'dark', '花铃 515713 标记按队伍暗系人数缩放');
ok(sc.allie.potentials['513913'].countScale && sc.allie.potentials['513913'].countScale.element === 'water' && close(sc.allie.potentials['513913'].levels[5].self.elementDmg.water, 0.6, 1e-9), '艾蕾 513913 每名水系角色计数按满 3 层水位生效（6级 +60% 水伤）');
ok(sc.duona.talentsEnemy && sc.duona.talentsEnemy.elementDmgTaken.water > 0 && sc.wlsh.talentsEnemy && sc.wlsh.talentsEnemy.elementDmgTaken.water > 0, '多娜/薇洛天赋的水系易伤进入全队敌方桶');
ok(sc.huochui.talentsEnemy && sc.huochui.talentsEnemy.elementDmgTaken.light > 0, '火垂天赋的光系易伤进入全队敌方桶');
ok((DATA.dpsScope.meta.intensityUnknown || []).length === 0, '8 条具名 dmgMultiplier 已按命中类型/全部伤害归类，intensityUnknown 为 0');
ok(sc.wlsh.potentials['516024'].levels.at(-1).self.intensity.skill === 0.5 && close(sc.wlsh.potentials['516024'].levels.at(-1).enemy.elementDmgTaken.water, 0.176), '薇洛 516024：自身倍率只取 +50%，敌方水系易伤独立取 Maygi 16 层');
const lastPotLevel = e => (e.branches ? e.branches[e.branches.length - 1].levels : e.levels).slice(-1)[0];
ok(lastPotLevel(sc.hualing.potentials['515707']).self.intensity.ult > 0 && lastPotLevel(sc['firstlight-noya'].potentials['516227']).self.intensity.normal > 0 && lastPotLevel(sc['firstlight-noya'].potentials['516230']).self.intensity.skill > 0, '花铃/尘沙具名倍率按实际伤害类型进入 intensity');
// Gerui bug correction: 514931 is Twilight's Verdict (self Terra DMG on triggering earth mark); Samsara's Judgment is 514943.
for (const gn of ['初代土印记', '二代土印记（小禾格芮春科）', '格芮四代土印记']) {
  const gt = DATA.presetTeams.find(t => t.name === gn);
  if (!gt) continue;
  const gr = calc.compute(gt, calc.defaultsFor(gt)).rows.find(x => x.char.id === 'gerui');
  ok(gr && close(gr.mods.byType.mark.elementDmg, gr.mods.elementDmg, 1e-9) && gr.mods.byType.mark.elementDmg > 5, '格芮 514931 正常增益自身土伤/土系印记（错扣的 514943 标签 bug 已移除）：' + gn);
}
ok(!/markElementExclude/.test(fs.readFileSync(path.join(ROOT, 'assets/js/dps.js'), 'utf8')), 'dps.js 不再把 514943「轮转者宣告审判」的印记漏乘 bug 错套到 514931');
// ---- StellaDB 选中 bug 修复：火垂 511525 / 特丽莎 512706 / 薇洛 516008 ----
const fflyScope = sc.huochui.potentials['511525'];
ok(fflyScope.levels[3].self.skillCritRate == null && close(fflyScope.levels[3].self.skillDmg, 1.12, 1e-9) && fflyScope.levels[8].self.skillCritRate == null && close(fflyScope.levels[8].self.skillDmg, 2.32, 1e-9), '火垂 511525：Glow 20 层只按实际互换后的技能增伤结算，Halo 0 层不计技能暴击率');
const fflyTeam = DATA.presetTeams.find(t => t.name === '尘沙火垂技伤双c卷分（慎用）');
if (fflyTeam) {
  const r1 = calc.compute(fflyTeam, calc.defaultsFor(fflyTeam)).rows.find(x => x.char.id === 'huochui');
  const tNo = JSON.parse(JSON.stringify(fflyTeam)), hi = tNo.chars.indexOf('huochui');
  delete tNo.pots[hi]['积光成刃'];
  const r0 = calc.compute(tNo, calc.defaultsFor(tNo)).rows.find(x => x.char.id === 'huochui');
  ok(r1 && r0 && close(r1.mods.byType.skill.critRate, r0.mods.byType.skill.critRate, 1e-9) && r1.mods.byType.skill.slotDmg > r0.mods.byType.skill.slotDmg + 1.0, '火垂 511525 运行时不再引入 +20% 技能暴击率，仍保留 +112% 技能增伤');
}
const telishaPot = sc.telisha.potentials['512706'];
const telBossBranch = telishaPot.branches && telishaPot.branches.find(b => b.condition && b.condition.type === 'enemyTierMin');
const telNormalBranch = telishaPot.branches && telishaPot.branches.find(b => b.condition && b.condition.type === 'enemyTierMax');
ok(telBossBranch && telNormalBranch && telBossBranch.levels[0].enemy.elementDmgTaken.water === 0.1375 && telBossBranch.levels[5].enemy.elementDmgTaken.water === 0.5375 && telNormalBranch.levels[5].enemy.elementDmgTaken.water === 0.425, '特丽莎 512706 浊噬：精英/首领只取高档 P2×1.25（L1=0.1375,L6=0.5375），普通只取低档 P1×1.25（L6=0.425）');
const telTeam = DATA.presetTeams.find(t => t.name === '多娜单c');
if (telTeam) {
  const actual = calc.compute(telTeam, calc.defaultsFor(telTeam));
  const tNo = JSON.parse(JSON.stringify(telTeam)), ti = tNo.chars.indexOf('telisha');
  if (ti >= 0) {
    for (const nm of Object.keys(tNo.pots[ti] || {})) { const pd = DATA.characters.find(c => c.id === 'telisha').potentials.find(p => p.name === nm); if (pd && String(pd.potId) === '512706') delete tNo.pots[ti][nm]; }
    const base = calc.compute(tNo, calc.defaultsFor(tNo));
    const dflt = actual.debuffs.element.water - base.debuffs.element.water;
    ok(close(dflt, 0.5375, 1e-8), '特丽莎 512706 默认 boss 场景只生效高档 0.5375，不再 P1+P2 双计');
    for (const tier of ['normal', 'elite']) {
      const sa = calc.defaultsFor(telTeam), sb = calc.defaultsFor(tNo);
      sa.scenario.enemyTier = tier; sb.scenario.enemyTier = tier;
      const ra = calc.compute(telTeam, sa), rb = calc.compute(tNo, sb);
      ok(close(ra.debuffs.element.water - rb.debuffs.element.water, tier === 'normal' ? 0.425 : 0.5375, 1e-8), '特丽莎 512706 场景=' + tier + ' 时只取对应一档易伤');
    }
  }
}
const wlshPot = sc.wlsh.potentials['516008'];
ok(wlshPot && !wlshPot.levels[5].elements && close(wlshPot.levels[5].teamExceptElements.water.atkPct, 0.744, 1e-9), '薇洛 516008 改为 teamExceptElements(water) 的 8 层 ATK 加成，不再发给水系');
const wlTeam = DATA.presetTeams.find(t => t.name === '优叶混伤（待开发）');
if (wlTeam) {
  const ra = calc.compute(wlTeam, calc.defaultsFor(wlTeam));
  const tNo = JSON.parse(JSON.stringify(wlTeam)), wi = tNo.chars.indexOf('wlsh');
  if (wi >= 0) {
    for (const nm of Object.keys(tNo.pots[wi] || {})) { const pd = DATA.characters.find(c => c.id === 'wlsh').potentials.find(p => p.name === nm); if (pd && String(pd.potId) === '516008') delete tNo.pots[wi][nm]; }
    const rn = calc.compute(tNo, calc.defaultsFor(tNo));
    const deltas = {};
    for (let k = 0; k < ra.rows.length; k++) deltas[ra.rows[k].char.id] = ra.rows[k].panel.atk.squad - rn.rows[k].panel.atk.squad;
    // 队伍等级 6 叠加纹章 potAdd +3 后运行时按 Lv9 的 1.08 生效；仅移除队伍等级时纹章仍给 Lv3 的 0.408，故隔离差为 1.08-0.408=0.672。
    ok(close(deltas.wlsh, 0, 1e-9) && close(deltas.leafia, 0.672, 1e-9) && close(deltas.yuanwei, 0, 1e-9), '薇洛 516008 在混合队只给非水队友优叶全队 ATK（生效 1.08）；薇洛自身与水系鸢尾不吃');
  }
}
// ---- Maygi 审计安全修正：基础暴击属性大小写匹配 / 新春科洛妮丝人数上限 / 审计分类 ----
ok(close(sc.wlsh.potentials['516023'].levels[0].team.critRate, 0.1, 1e-9) && close(sc.wlsh.potentials['516029'].levels[0].team.critDmg, 0.0912, 1e-9) && close(sc.zijin.potentials['512623'].levels[0].main.critDmg, 0.08, 1e-9) && close(sc.zijin.potentials['512625'].levels[0].main.critDmg, 0.09, 1e-9) && close(sc.zijin.potentials['512629'].levels[0].main.critRate, 0.024, 1e-9) && close(sc['firstlight-noya'].potentials['516243'].levels[0].self.critDmg, 0.12, 1e-9), 'Maygi 基础暴击率/暴伤项按大小写不敏感匹配参考 uptime（薇洛/紫槿/源初尘沙 6 项数值恢复）');
ok(sc.kelnxc.potentials['515922'].countScale && sc.kelnxc.potentials['515922'].countScale.maxStacks === 3 && close(sc.kelnxc.potentials['515922'].levels[0].self.skillDmg, 2.01, 1e-9) && sc.kelnxc.potentials['515923'].countScale.maxStacks === 3 && close(sc.kelnxc.potentials['515923'].levels[0].self.skillDmg, 0.48, 1e-9), '新春科洛妮丝 515922/515923 按每名地系角色 +67%/+16% 存三人总值，运行时按实际人数/3 缩放');
for (const [cn, minDps] of [['春科玫瑰流', 7500000], ['春科枯萎流', 3300000]]) {
  const ct = DATA.presetTeams.find(t => t.name === cn);
  if (!ct) continue;
  const cr = calc.compute(ct, calc.defaultsFor(ct));
  ok(cr && cr.dps > minDps && ct.chars.every(id => (DATA.characters.find(c => c.id === id) || {}).element === 'earth'), '新春科洛妮丝 countScale 三地队实际生效：' + cn);
}
ok(DATA.dpsScope.meta.conditionalPotentials >= 50, '潜能条件分支已扩展到敌方状态/精英/血量等硬条件');
const cov = DATA.potExtra.meta.coverage;
ok(cov && cov.parsedDamagePotentials === 326 && cov.estimatedDamagePotentials === 326 && cov.unresolvedDamage === 0, 'potExtra 伤害型覆盖 326/326，全部已建模（不再用 1276 当分母）');
for (const pair of [['tiliya', '510703'], ['chixia', '514124'], ['huochui', '511501'], ['jiaotang', '514712'], ['zijin', '512601'], ['kelnxc', '515902']]) {
  const e = DATA.potExtra.chars[pair[0]] && DATA.potExtra.chars[pair[0]][pair[1]];
  ok(e && e.levels.length === 13 && e.levels.some(x => Object.keys(x).length > 0) && e.basis, 'potExtra 已解析 ' + pair.join(':'));
}
const peUnresolved = DATA.potExtra.meta.unresolved || [];
for (const pid of ['510742', '514210', '516012']) {
  const u = peUnresolved.find(x => x.potId === pid);
  ok(u && u.damageType === false && u.category === 'shield', 'potExtra ' + pid + ' 明确归类为护盾（不算缺失伤害）');
}
ok(DATA.potExtra.chars.chixia['514124'].capLevels && DATA.potExtra.chars.chixia['514124'].maxRate.length === 13, 'potExtra 对生命周期有上界的假设项输出 capLevels/maxRate');
const hs = DATA.hitSchedule;
ok(hs && hs.meta.missingRows.length === 0 && hs.chars.chixia.entries.find(e => e.slot === 'ultimate' && e.paramKey === 'Param1').hitsPerCast === 15, '命中时间轴：被描述引用的 HitDamage 缺行为 0；赤霞绝招 P1 采用 15 次变体');
const orphanRefs = (hs.meta && hs.meta.orphanHitDamageRefs) || [];
ok(orphanRefs.length === 3 && [141400002, 141400003, 158400001].every(id => orphanRefs.some(x => Number(x.hitDamageId) === id && x.countedInDps === false && x.rawRowMissing === true)), '命中时间轴：3 条无消费路径的 HitDamage 残留引用单独归为 orphan（不计 DPS）');
const orphanEntries = [hs.chars.chixia, hs.chars.lalusy].flatMap(ch => ch.entries.filter(e => e.rawRowMissing));
ok(orphanEntries.length === 3 && orphanEntries.every(e => e.missing === false && e.orphanedReference === true && e.hitsPerCast === 0 && e.countedInDps === false), '命中时间轴：orphan 条目不再标 missing、hitsPerCast=0 且 countedInDps=false');
ok([hs.chars.chixia, hs.chars.lalusy].every(ch => (ch.unresolved || []).length === 0 && Object.values(ch.skillHits).flatMap(x => Object.values(x)).every(a => a.length === 13 && a.every(v => Number.isFinite(v) && v >= 0))), '命中时间轴：赤霞/圣夜菈露 unresolved 为空，skillHits 13 档有限且非负');
ok(hs.chars.tiliya.entries.find(e => e.slot === 'ultimate' && e.paramKey === 'Param2').hitsPerCast === 7 && hs.chars.jinglin.entries.find(e => e.slot === 'supportSkill' && e.paramKey === 'Param1').hitsPerCast === 15, '命中时间轴：缇莉娅绝招 P2=7、璟麟援护=15');
const duonaDupEntries = hs.chars.duona.entries.filter(e => String(e.hitDamageId) === '130310003');
ok(duonaDupEntries.filter(e => e.slot === 'normalAtk' && e.countedInDps === true).length === 1 && duonaDupEntries.filter(e => e.slot === 'skill' && e.countedInDps === false).length === 2 && (hs.meta.crossSlotDuplicates || []).some(x => x.charId === 'duona' && String(x.hitDamageId) === '130310003') && (hs.meta.unresolvedRepeats || []).length === 0, '多娜 130310003 确认由灵巧态普攻 normalAtk.Param2 消费，主控技 Param2/Param3 残留引用均不计');
const jtSupportP2 = hs.chars.jiaotang.entries.find(e => e.slot === 'supportSkill' && e.paramKey === 'Param2');
ok(jtSupportP2 && jtSupportP2.hitsPerCast === 5 && jtSupportP2.confidence === 'text-projectile-count', '焦糖援护技魔音振翅 Param2 按原文 5 枚音符各命中一次 → hitsPerCast=5');
const xiyaUltP1 = hs.chars.xiya.entries.find(e => e.slot === 'ultimate' && e.paramKey === 'Param1');
ok(xiyaUltP1 && xiyaUltP1.hitsPerCast === 40 && xiyaUltP1.confidence === 'decompiled-script-ticks' && hs.chars.xiya.modifiers.some(m => m.potId === '515543' && m.ops.some(op => op.type === 'hitsSet' && op.value === 50)), '希娅圣汐狂潮：Hotfix 2.3.0 脚本 0.1s×4s=40 发；515543 改为 0.08s →50 发（运行时 modifier）');
const xiyaTestTeam = DATA.presetTeams.find(t => t.name === '早期希娅对单');
if (xiyaTestTeam) {
  const rx0 = calc.compute(xiyaTestTeam, calc.defaultsFor(xiyaTestTeam)).rows.find(x => x.char.id === 'xiya');
  const xTeam = JSON.parse(JSON.stringify(xiyaTestTeam)), xi = xTeam.chars.indexOf('xiya');
  const xPot = DATA.characters.find(c => c.id === 'xiya').potentials.find(p => String(p.potId) === '515543');
  if (rx0 && xi >= 0 && xPot) {
    xTeam.pots[xi][xPot.name] = 1;
    const rx1 = calc.compute(xTeam, calc.defaultsFor(xTeam)).rows.find(x => x.char.id === 'xiya');
    ok(rx1 && close(rx1.perTypeRate.ult, rx0.perTypeRate.ult * 1.25, 1e-8), '希娅 515543 巨浪归虚运行时绝招速率 ×1.25（40 发→50 发）');
  }
}
const duona513023 = DATA.potExtra.chars.duona && DATA.potExtra.chars.duona['513023'];
ok(duona513023 && close(duona513023.levels[0].skill, 0.936429, 1e-6) && close(duona513023.levels[12].skill, 3.171429, 1e-6), '多娜 513023 每 3 次射击=9 箭/3=3 股霜浪每 14 秒（不再把 P6 基础霜浪当第 10 次射击）');
const firenze511005 = DATA.potExtra.chars.feilengcui && DATA.potExtra.chars.feilengcui['511005'];
ok(firenze511005 && firenze511005.levels[5].skill === 0.724 && firenze511005.conditionalEvents && firenze511005.conditionalEvents.length === 1 && close(firenze511005.conditionalEvents[0].levels[5].skill, 0.724, 1e-9), '翡冷翠 511005 基础 40% 概率与全暗队/暗灼条件追加 40% 分开建模');
for (const fn of ['翡冷翠绝招乙叶', '翡冷翠乙叶双技伤']) {
  const ft = DATA.presetTeams.find(t => t.name === fn);
  if (!ft) continue;
  const fr = calc.compute(ft, calc.defaultsFor(ft));
  const fz = fr.rows.find(x => x.char.id === 'feilengcui');
  const fb = fz && (fz.extraBreakdown || []).filter(x => x.pid === '511005');
  ok(fb && fb.length === 2 && fb.some(x => x.conditional === true) && close(fb.reduce((s, x) => s + x.appliedRate, 0), 1.448, 1e-9), '翡冷翠 511005 全暗队按 80% 生效（StellaDB Bug），技能额外倍率 0.724+0.724/s：' + fn);
}
const hitAt = (cid, slot, key) => hs.chars[cid].entries.find(e => e.slot === slot && e.paramKey === key);
ok(hitAt('snowish-nazuna', 'skill', 'Param1').hitsPerCast === 12 && hitAt('snowish-nazuna', 'ultimate', 'Param2').hitsPerCast === 40, '圣夜小禾基础时间轴：铃儿响叮当 3s/0.5s×2=12 发，蛋糕轮舞曲 10s/0.5s×2=40 发');
ok(hitAt('snowish-nazuna', 'skill', 'Param1').periodicBase && hitAt('snowish-nazuna', 'ultimate', 'Param2').periodicBase && hs.chars['snowish-nazuna'].modifiers.length === 4, '圣夜小禾四个改持续时间/间隔/弹数的潜能已输出为 hit modifiers');
const snowSkillTeam = DATA.presetTeams.find(t => t.name === '小禾圣夜技伤（强强）');
const snowUltTeam = DATA.presetTeams.find(t => t.name === '小禾圣夜绝招');
if (snowSkillTeam) { const rr = calc.compute(snowSkillTeam, calc.defaultsFor(snowSkillTeam)); const sr = rr.rows.find(x => x.char.id === 'snowish-nazuna'); ok(sr && sr.perTypeRate.skill > 12 && rr.dps > 20000000, '圣夜小禾技伤队应用 516601+516602 后技能倍率约 12.6/s、队伍 > 2000万'); }
if (snowUltTeam) { const rr = calc.compute(snowUltTeam, calc.defaultsFor(snowUltTeam)); const sr = rr.rows.find(x => x.char.id === 'snowish-nazuna'); ok(sr && sr.perTypeRate.ult > 8 && rr.dps > 12000000, '圣夜小禾绝招队应用 516603+516604 后绝招倍率 > 8/s、队伍 > 1200万'); }
ok(hitAt('duona', 'ultimate', 'Param1').hitsPerCast === 12 && hitAt('canglan', 'skill', 'Param1').hitsPerCast === 12 && hitAt('kaede', 'ultimate', 'Param2').hitsPerCast === 16, '周期领域通用修正：多娜绝招12、苍兰技能12、枫绝招16');
ok(hitAt('kaede', 'supportSkill', 'Param3').hitsPerCast === 8 && hitAt('wuyu', 'supportSkill', 'Param1').hitsPerCast === 12 && hitAt('huayuan', 'skill', 'Param1').hitsPerCast === 16, '其他多发类：枫援护8、雾语援护12、花原技能16');
ok(hitAt('shimiao', 'normalAtk', 'Param1').hitsPerCast === 2 && hitAt('shimiao', 'normalAtk', 'Param3').hitsPerCast === 2, '同一 Param 在多段描述重复出现：师渺六连击的 P1/P3 各出现两次');
ok(hitAt('xiya', 'normalAtk', 'Param1').hitsPerCast === 20 && hitAt('xiya', 'normalAtk', 'Param3').hitsPerCast === 20, '希娅普攻雪兔扫射按逐发计数 20 发/轮（P1、P3）');
ok(DATA.potExtra.chars.kaede['512121'].levels[0].skill > 2 && DATA.potExtra.chars.kaede['512122'].levels[0].skill > 0.5, '枫轮转不息约2.1/s、回旋激荡约0.61/s（不再被通用文本解析低估）');
const markTeam = DATA.presetTeams.find(t => t.name === '斯帕克拉四代土印记');
if (markTeam) { const rr = calc.compute(markTeam, calc.defaultsFor(markTeam)); const sp = rr.rows.find(x => x.char.id === 'sipakela'); ok(sp && sp.perTypeRate.mark >= 0.609 && sp.parts.mark > 8000000, '印记流：斯帕克拉印记触发率采用 Maygi 参考下限，印记伤害恢复至 >800万'); }
const chitoseNormalTeam = DATA.presetTeams.find(t => t.name === '早期千都世普攻流');
if (chitoseNormalTeam) { const rr = calc.compute(chitoseNormalTeam, calc.defaultsFor(chitoseNormalTeam)); const q = rr.rows.find(x => x.char.id === 'qiandushi'); ok(q && q.parts.normal > 15000000 && (q.extraBreakdown || []).some(e => e.pid === '514402' && e.type === 'normal'), '千都世 514402 镜影流锋按 60% 普攻镜像计入 normal'); }
const kaedeMarkTeam = DATA.presetTeams.find(t => t.name === '三均衡高配枫单c');
if (kaedeMarkTeam) { const rr = calc.compute(kaedeMarkTeam, calc.defaultsFor(kaedeMarkTeam)); const k = rr.rows.find(x => x.char.id === 'kaede'); ok(k && k.parts.mark > 100000 && (k.extraBreakdown || []).some(e => e.type === 'mark' && e.confidence === 'potential-text-trigger'), '枫 512122 回旋魔刃明确触发火系印记，mark 桶不再为 0'); }

// ---- 逐条天赋作用域 ----
const tsc = DATA.talentScope.chars;
ok(DATA.talentScope.meta.talents === 220 && DATA.talentScope.meta.duplicatePassiveRowsRemoved > 1000, '44 人 × 5 条主动天赋已作用域化，重复静态被动已去重');
ok(tsc.hupo.passives.atkFlat === 60 && tsc.hupo.passives.hpFlat === 690, '琥珀被动 ATK 60 / HP 690 只计一次（不再按五组重复累加）');
const noyaStory = tsc['firstlight-noya'].talents.find(x => x.index === 2);
ok(noyaStory.stages.length === 2 && noyaStory.stages[0].condition === null && noyaStory.stages[0].buckets.self.hpPct > 0 && noyaStory.stages[1].condition.type === 'enemyHasStatus', '源初尘沙 T2：生命% 无条件生效，具名倍率单独依赖「闪烁」状态');
ok(JSON.stringify(tsc['firstlight-noya'].talents.find(x => x.index === 5).stages).indexOf('0.195') >= 0, '源初尘沙 T5 两形态倍率按 50/50 分摊，不把 21%+18% 同时叠到普攻');
const shieldTeam = DATA.presetTeams.find(t => (t.chars || []).indexOf('kaede') >= 0);
if (shieldTeam) {
  const ds = calc.defaultsFor(shieldTeam), dsNo = JSON.parse(JSON.stringify(ds)), dsYes = JSON.parse(JSON.stringify(ds));
  dsNo.scenario.teamShield = 'no'; dsYes.scenario.teamShield = 'yes';
  const rn = calc.compute(shieldTeam, dsNo), ry = calc.compute(shieldTeam, dsYes);
  const kn = rn.rows.find(x => x.char.id === 'kaede'), ky = ry.rows.find(x => x.char.id === 'kaede');
  ok(kn && ky && ky.mods.dmgMultiplier > kn.mods.dmgMultiplier + 0.2, '枫 T2 的「主控有护盾」条件可随场景开关生效/关闭');
  const kLed = ky.talentLedger.find(x => x.index === 2), kLedNo = kn.talentLedger.find(x => x.index === 2);
  ok(kLed && kLedNo && kLed.active === true && kLedNo.active === false, '枫 T2 条件判定记录到 talentLedger');
}
const allieTierTeam = DATA.presetTeams.find(t => (t.chars || []).indexOf('allie') >= 0);
if (allieTierTeam) {
  const dsN = calc.defaultsFor(allieTierTeam), dsB = JSON.parse(JSON.stringify(dsN));
  dsN.scenario.enemyTier = 'normal'; dsB.scenario.enemyTier = 'boss';
  const rN = calc.compute(allieTierTeam, dsN), rB = calc.compute(allieTierTeam, dsB);
  const rowN = rN.rows.find(x => x.char.id === 'allie'), rowB = rB.rows.find(x => x.char.id === 'allie');
  ok(rowN && rowB && rowN.talentLedger.find(x => x.index === 5).active === false && rowB.talentLedger.find(x => x.index === 5).active === true, '艾蕾 T5 随敌人普通/首领切换条件生效');
  ok(rowB.mods.elementDmg > rowN.mods.elementDmg + 0.29, '艾蕾 T5 首领时实际增加水系增伤 30%');
}
const firstTeam = DATA.presetTeams[0];
const dsHp = calc.defaultsFor(firstTeam), dsLow = JSON.parse(JSON.stringify(dsHp));
dsLow.scenario.teamHpPct = 10;
const noyaHi = calc.compute(firstTeam, dsHp).rows.find(x => x.char.id === 'firstlight-noya');
const noyaLo = calc.compute(firstTeam, dsLow).rows.find(x => x.char.id === 'firstlight-noya');
if (noyaHi && noyaLo) {
  ok(noyaHi.talentLedger.find(x => x.index === 5).active === true && noyaLo.talentLedger.find(x => x.index === 5).active === false, '源初尘沙 T5「生命高于20%」随我方生命场景切换');
  ok(noyaLo.mods.skillIntensity.normal < noyaHi.mods.skillIntensity.normal, '源初尘沙 T5 失活后普攻特定倍率同步下降');
}
// 协奏等级只吃三张辅位秘纹的初始音符：主位堆满同类 supportNote 也不能激活
const fakeTeam = Object.assign({}, DATA.presetTeams[0], { mainPatterns: ['p001', 'p001', 'p007'], subPatterns: ['p003', 'p004', 'p005'] });
const fakeSt = calc.defaultsFor(fakeTeam);
const fakeR = calc.compute(fakeTeam, fakeSt);
ok(!(fakeR.notes || []).some(n => n.kind === 'harmony:p001:h1' && String(n.target || '').length), '协奏初始音符只计三张辅位，主位 supportNote 不再抬高协奏等级');

// ---- 敌人 debuff 全队生效 + dmgMultiplier 不串类型（预设队 5 艾蕾技伤） ----
const allieTeam = DATA.presetTeams.find(t => t.id === 't_mumpbn8nsqqe');
if (allieTeam) {
  const r = calc.compute(allieTeam, calc.defaultsFor(allieTeam));
  const a = r.rows.find(x => x.char.id === 'allie');
  ok(r.debuffs.element.water > 0, '艾蕾队存在全队共享的水系易伤');
  ok(r.rows.every(x => x.mods.elementDmgTaken === a.mods.elementDmgTaken), '同属性队员拿到相同的 elementDmgTaken');
  ok(close(a.mods.skillIntensity.skill, 1, 1e-9) && a.mods.skillIntensity.ult >= 1.29, '艾蕾的绝招倍率加成不污染技能伤害');
  ok(close(a.mods.dmgMultiplier, 1, 1e-9), 'dmgMultiplier 不再被当作全局乘区');
  ok(a.panel.atk.allFriendly >= a.panel.atk.squad - 1e-9, 'All-Friendly ≥ Squad（Squad 是队友给的子集）');
  ok(a.panel.atk.totalPct > a.panel.atk.allFriendly - 1e-9, 'Total% 含自身项，不只在 All-Friendly 内');
}
// ---- 尘沙（源初）默认队：516241 不再进绝招桶；HP 基础 99,662 + 纪录 29,270 ----
const noyaTeam = DATA.presetTeams.find(t => t.id === 't_mvhmmwyjhi8g');
if (noyaTeam) {
  const r = calc.compute(noyaTeam, calc.defaultsFor(noyaTeam));
  const n = r.rows.find(x => x.char.id === 'firstlight-noya');
  ok(n && n.isHpScale, '尘沙（源初）按 HP 结算');
  ok(n.panel.hp.base >= 128932, '尘沙基础 HP 至少 128,932（99,662 + 29,270 纪录）');
  ok(close(n.parts.ult, 0, 1e-9), '尘沙（源初）516241 不再把技能伤害计入绝招桶');
}
const sipakelaTeam = DATA.presetTeams.find(t => t.name === '斯帕克拉主控技伤二代');
if (sipakelaTeam) {
  const r = calc.compute(sipakelaTeam, calc.defaultsFor(sipakelaTeam));
  const sp = r.rows.find(x => x.char.id === 'sipakela');
  ok(sp && sp.mods.elementDmgTaken < 2.0 && sc.leafia.potentials['516129'].branches.some(b => b.condition && b.condition.type === 'exactlyOneElement'), '斯帕克拉队 3 名地系角色不触发「仅 1 名地系」分支（全队地系分支正常生效，易伤<2.0）');
  ok(sp && Number.isFinite(sp.extra.skill) && sp.extra.skill > 0, 'potExtra 额外机制按频率解析计入且不再硬封顶');
}
const duonaTeam = DATA.presetTeams.find(t => t.name === '多娜单c');
if (duonaTeam) {
  const r = calc.compute(duonaTeam, calc.defaultsFor(duonaTeam));
  const dn = r.rows.find(x => x.char.id === 'duona');
  ok(dn && dn.extra.skill > 0.5 && dn.extra.skill < 2.5, '多娜箭矢追击按施放频率估算，不再出现 24/s 的常驻满触发');
  ok(dn && (dn.extraBreakdown || []).every(e => !e.capped), '额外机制条目不再被固定 0.8/s 硬截断');
}
// ---- 内核向量 ----
ok(close(calc.defenseFactor(500, 0), 0.5), 'DEF 500 → ×0.5');
ok(close(calc.defenseFactor(350, 0), 0.6022727272727273), 'DEF 350 → ×0.6022727');
ok(close(calc.defenseFactor(199, 0), 0.737881981032666), 'DEF 199 → ×0.7378820');
ok(close(calc.resistanceFactor(250, 0, 0), 0.75), 'RES 250 → ×0.75');
ok(close(calc.resistanceFactor(570, 0, 0), 0.5478307316, 1e-8), 'RES 570 → ×0.5478307');
ok(close(calc.resistanceFactor(750, 0, 0), 0.4), 'RES 750 → ×0.40');
ok(close(calc.resistanceFactor(2000, 0, 0), 0.01, 1e-8), 'RES 2000 → ×0.01');
ok(close(calc.resistanceFactor(-60, 0, 0.05), 1.032, 1e-8), 'RES -60 / VUL 0.05 → ×1.032');
ok(close(calc.resistanceFactor(500, 250, 0), 0.75), 'RES 500 − PEN 250 = 250 → ×0.75（PEN 不是上限 250，而是完整生效）');
ok(close(calc.resistanceFactor(250, 300, 0), 1), 'RES 250 − PEN 300 ≤ 0 → ×1');

// ---- Maygi 参考 ----
if (maygi) {
  ok(Object.keys(maygi.chars || {}).length === 38, 'Maygi 参考：38/44 角色有表页');
  const f = maygi.chars['firstlight-noya'];
  ok(f && close(f.final.damagePerSecond, 304502.7385, 1e-7), 'Maygi 参考：Firstlight Noya DPS 304,502.7385');
  ok(f && close(f.panel.hp.totalBase, 128932), 'Maygi 参考：HP 128,932');
}
// ---- 不再存在平均分启发式 ----
const src = fs.readFileSync(path.join(ROOT, 'assets/js/dps.js'), 'utf8');
ok(!/teamShare|shareK\s*=|\(\s*nMembers\s*-\s*1\s*\)\s*\/\s*nMembers/.test(src), 'dps.js 已移除队友均分启发式');

summary.sort((a, b) => b.dps - a.dps);
console.log('\n前 12 队（稳态 DPS）：');
summary.slice(0, 12).forEach((x, i) => console.log(String(i + 1).padStart(2) + '  ' + String(x.dps.toFixed(0)).padStart(12) + '  ' + x.name));
console.log('\n检查 ' + checks + ' 项，失败 ' + bad + ' 项。');
if (bad) process.exit(1);
console.log('DPS 回归全部通过。');
