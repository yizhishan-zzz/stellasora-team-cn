import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createEngine } from '../src/lib/dps-engine.mjs'

// 只读引用线上共享数据构建测试夹具（与 src/lib/dps.ts calculatorFor 的入参同构）。
const DATA_ROOT = new URL('../../assets/data/', import.meta.url)
const readData = name => {
  const local = new URL('../data/' + name + '.json', import.meta.url)
  return JSON.parse(readFileSync(existsSync(local) ? local : new URL(name + '.json', DATA_ROOT), 'utf8'))
}
const data = {
  characters: readData('characters').characters,
  patterns: readData('patterns').patterns,
  presetTeams: readData('preset-teams').teams,
  charSkills: readData('character-skills'),
  charStats: readData('character-stats'),
  potentialLevels: readData('potential-levels'),
  discSkills: readData('disc-skills'),
  charBuilds: readData('char-builds'),
  emblems: readData('emblems'),
  charEmblems: readData('char-emblems'),
  dpsData: readData('dps-data'),
  potExtra: readData('pot-extra'),
  dpsScope: readData('dps-scope'),
  noteEffects: readData('note-effects'),
  talentScope: readData('talent-scope'),
  hitSchedule: readData('hit-schedule'),
}
const engine = createEngine(data)

test('训练木桩按实测记录复现小禾单发和累计伤害', () => {
  for (const [level, normal, crit, hits, crits, total] of [
    [31, 10167, 15811, 102, 9, 1087830],
    [5, 2110, 3194, 90, 2, 192068],
  ]) {
    const high = level === 31
    const atk = high ? 13927 * 2.165 : 8497 * 1.558
    const multiplier = data.hitSchedule.chars.xiaohe.skillHits.normalAtk.normal[6]
    const raw = atk * multiplier * (high ? 1.108 * 2.065 : 1.072 * 1.009)
      * engine.defenseFactor(500, 0) * engine.resistanceFactor(250, 0, 0)
    const shot = engine.normalHit(raw, high ? 1.5552 : 1.5138)
    assert.equal(shot.normal, normal)
    assert.equal(shot.crit, crit)
    assert.equal((hits - crits) * shot.normal + crits * shot.crit, total)
  }
})

test('木桩与配队共用养成输入，技能修改同步生效', () => {
  for (const team of data.presetTeams) {
    const state = engine.defaultsFor(team)
    const before = structuredClone(state)
    const result = engine.compute(team, state, true)
    assert.ok(Number.isFinite(result.dps) && result.dps > 0, team.name)
    assert.deepEqual(state, before)
    assert.ok(result.rows.every(row => !('shot' in row)))
  }
})

test('所有角色均有木桩动画周期，整套连招不重复乘段数', () => {
  for (const { id } of data.characters) {
    const c = engine.attackCycle(id, undefined, true)
    assert.equal(c.source, 'animation', id)
    assert.ok(Number.isInteger(c.ms) && c.ms > 0 && Number.isInteger(c.casts) && c.casts > 0, id)
  }
  assert.deepEqual(engine.attackCycle('feilengcui', undefined, true), { ms: 6033, casts: 1, source: 'animation' })
  assert.deepEqual(engine.attackCycle('hupo', undefined, true), { ms: 4417, casts: 12, source: 'animation' })
  assert.equal(engine.attackCycle('unknown', undefined, true).source, 'estimate')
})
// 合并版本地总览按新口径生成（Lv90、天赋默认 0 级）；线上共享 summary 不回写。
const { teams } = readData('team-dps-summary')

test('默认参数与总览一致，反向遍历重复计算不污染缓存', () => {
  const before = JSON.stringify(data)
  assert.equal(Object.keys(teams).length, data.presetTeams.length)
  for (const team of [...data.presetTeams, ...data.presetTeams.slice().reverse()]) {
    const result = engine.compute(team, engine.defaultsFor(team))
    const summary = teams[team.id]
    for (const key of ['dps', 'dmg60', 'dmg180']) {
      assert.ok(Math.abs(result[key] / summary[key] - 1) < 1e-10, `${team.id} ${key} 请重新生成总览`)
    }
    assert.equal(result.rows[0].calibration, summary.calibration)
    // 线上生成器只落盘四数值；成员明细由 React 运行时现场计算，不能因可选 members 缺失判整份总览无效。
    if (summary.members) assert.deepEqual(summary.members.map(m => m.id), team.chars)
    assert.equal(result.rows.length, team.chars.length)
    result.rows.forEach((row, i) => {
      assert.equal(row.char.id, team.chars[i])
      assert.ok(Math.abs(row.dps - Object.values(row.parts).reduce((s, n) => s + n, 0)) < 1e-5, `${team.id} ${row.char.id} parts sum`)
      if (summary.members) {
        const member = summary.members[i]
        assert.ok(Math.abs(row.dps - member.dps) < 1e-5)
        assert.equal(row.parts[member.type], Math.max(...Object.values(row.parts)))
      }
    })
  }
  assert.equal(JSON.stringify(data) === before, true)
})

test('旧版保存参数补齐新战斗条件，保留零防御与手动技能等级', () => {
  const team = data.presetTeams[0]
  const id = team.chars[0]
  const saved = { def: 0, chars: { [id]: { skills: { normal: 7 } } } }
  const state = engine.mergedState(team, saved)
  assert.equal(state.def, 0)
  assert.equal(state.res, 250)
  assert.equal(state.chars[id].skills.normal, 7)
  assert.equal(state.scenario.enemyTier, 'boss')
  assert.deepEqual(state.secLv, [[0, 0], [0, 0], [0, 0]])
  assert.ok(engine.compute(team, state).dps > 0)
})

test('角色普攻周期独立，手动值跨模式保存，非法值回退', () => {
  const team = data.presetTeams.find(t => t.chars[0] !== 'xiaohe')
  const id = team.chars[0]
  const state = engine.defaultsFor(team)
  const baseline = engine.attackCycle(id, undefined, true)
  const auto = createEngine({ ...data, hitSchedule: { chars: { [id]: { ...data.hitSchedule.chars[id], normalCycle: { ms: 2000, casts: 1 } } } } })
  assert.equal(auto.attackCycle(id, undefined, true).source, 'measured')
  assert.equal(auto.attackCycle(id, undefined, false).ms, 2000)
  const base = engine.compute(team, state, true).rows[0]
  const measured = auto.compute(team, state, true).rows[0]
  assert.ok(base.basicDps > 0 && Math.abs(measured.basicDps / base.basicDps - baseline.ms / (2000 * baseline.casts)) < 1e-8)
  assert.deepEqual(engine.attackCycle('xiaohe', undefined, true), { ms: 5200, casts: 6, source: 'animation' })
  assert.equal(engine.attackCycle('xiaohe', { ms: 4000, casts: 6 }, true).source, 'custom')
  assert.equal(engine.attackCycle(id, { ms: 0, casts: 2 }, true).source, 'animation')
  state.chars[id].cycle = { ms: 2000, casts: 3 }
  const saved = engine.mergedState(team, state)
  for (const mode of [true, false]) {
    const cycle = engine.attackCycle(id, saved.chars[id].cycle, mode)
    assert.equal(cycle.casts * 1000 / cycle.ms, 1.5)
    assert.equal(cycle.source, 'custom')
  }
})

test('木桩锁定属性，按动画和协奏等级计算，保留原配队', () => {
  const team = data.presetTeams.find(t => t.chars.join() === 'xiaohe,gerui,leafia')
  const patterns = data.noteEffects.patterns
  const p009 = { ...patterns.p009, h1: { ...patterns.p009.h1, reqs: [{}, {}], effects: [] } }
  const engine = createEngine({ ...data, noteEffects: { ...data.noteEffects, patterns: { ...patterns, p009 } } })
  const state = engine.defaultsFor(team)
  state.def = 0
  state.main = ['p009']
  state.secLv = [[2, 0]]
  state.chars.xiaohe.skills.normal = 7
  state.chars.xiaohe.emblemCfg = -1
  const before = structuredClone(state)
  const result = engine.compute(team, state, true)
  const row = result.rows[0]
  assert.equal(row.defFactor, 0.5)
  assert.equal(row.erAmend, 0.75)
  assert.equal(result.dmg60, result.dps * 60)
  assert.equal(result.dmg180, result.dps * 180)
  assert.ok(result.rows.every(r => r.calibration === 1))
  assert.ok(Math.abs(row.perTypeRate.normal - row.extra.normal - 0.393 * 6 / 5.2) < 1e-9)
  const auto = engine.compute(team, { ...state, secLv: [[1, 0]] }, true)
  assert.ok(Math.abs(row.mods.elementDmg - auto.rows[0].mods.elementDmg - 0.025) < 1e-9)
  assert.deepEqual(state, before)
  assert.equal(engine.compute(team, state).rows[0].defFactor, 1)
})

test('优叶观测点按十秒五次计，不重复计入三十秒变体', () => {
  const team = data.presetTeams.find(t => t.chars.join() === 'xiaohe,gerui,leafia')
  const state = engine.defaultsFor(team)
  state.chars.leafia.skills.support = 10
  const row = engine.compute(team, state, true).rows[2]
  assert.ok(Math.abs(row.perTypeRate.normal - row.extra.normal - (3.27 + 5 * 3.97) / row.cd.support) < 1e-8)
})

test('天赋按旅人独立选择 0–5 档：默认 0 档，每档完整点亮 1 项天赋并提高面板与 DPS', () => {
  const team = data.presetTeams.find(t => t.name === '花玲单c')
  const state = engine.defaultsFor(team)
  assert.equal(state.chars.hualing.talent, 0)
  const r0 = engine.compute(team, state)
  assert.equal(r0.rows[0].talent, 0)
  assert.ok(r0.rows[0].talentLedger.every(x => x.level === 0 && !x.enabled && !x.active))
  const dps = [r0.dps], atk = [r0.rows[0].panel.atk.final]
  for (const level of [1, 2, 3, 4, 5]) {
    const next = structuredClone(state); next.chars.hualing.talent = level
    const r = engine.compute(team, next)
    assert.ok(r.dps > dps.at(-1), 'talent ' + level + ' 应提高 DPS')
    assert.ok(r.rows[0].panel.atk.final > atk.at(-1), 'talent ' + level + ' 应提高面板攻击')
    assert.equal(r.rows[0].talent, level)
    assert.deepEqual(r.rows[0].talentLevels, Array.from({ length: 5 }, (_, i) => i < level ? 10 : 0))
    assert.equal(r.rows[0].talentLedger.filter(x => x.active).length, level)
    dps.push(r.dps); atk.push(r.rows[0].panel.atk.final)
  }
  const saved = engine.mergedState(team, { ...state, chars: { ...state.chars, hualing: { ...state.chars.hualing, talent: 3 } } })
  assert.equal(saved.chars.hualing.talent, 3)
  const legacy = engine.mergedState(team, { ...state, chars: { ...state.chars, hualing: { ...state.chars.hualing, talent: 37 } } })
  assert.equal(legacy.chars.hualing.talent, 4, '旧版 0–50 级存档迁移为等效档位')
  assert.equal(engine.mergedState(team, { ...state, chars: { ...state.chars, hualing: { ...state.chars.hualing, talent: 999 } } }).chars.hualing.talent, 5)
  assert.equal(engine.mergedState(team, {}).chars.hualing.talent, 0)
})

test('主位秘纹协奏默认全队共享并按文本限定对象；明确自身才只归持有者，手动等级不被自动 0 拦截', () => {
  const team = data.presetTeams.find(t => t.name === '花玲单c')
  const state = engine.defaultsFor(team)
  const base = engine.compute(team, state)
  assert.ok(base.harmony.every(h => h.autoLevel === 0 && !h.active))
  assert.ok(Math.abs(base.rows[0].dps - (base.rows[0].parts.normal + base.rows[0].parts.skill + base.rows[0].parts.ult + base.rows[0].parts.mark + base.rows[0].parts.minion)) < 1e-6)
  const force = (lv) => { const s = structuredClone(state); s.secLv = lv; return engine.compute(team, s) }
  const h1 = force([[1, 0], [0, 0], [0, 0]]), h5 = force([[5, 0], [0, 0], [0, 0]])
  assert.ok(h1.dps > base.dps && h5.dps > h1.dps)
  // p048 h1：暴伤只给文本限定的暗系均衡（乙叶）；易伤给全部暗系队友（含持有者与两位队友）。
  assert.deepEqual(h1.notes.filter(n => n.kind === 'harmony:p048:h1' && n.stat === 'critDmg').map(n => n.target), ['yiye'])
  const vulnTargets = new Set(h1.notes.filter(n => n.kind === 'harmony:p048:h1' && n.stat === 'vuln').map(n => n.target))
  assert.deepEqual([...vulnTargets].sort(), ['hualing', 'kesaite', 'yiye'])
  assert.ok(h1.rows.every((row, i) => row.dps > base.rows[i].dps), '三名暗系队友都应吃到实际增益')
  // p097 h2：文本没有排除队友，三项绝招增伤按作用域全队共享，三人的绝招伤害都提高。
  const h2 = force([[0, 0], [0, 0], [0, 1]])
  assert.ok(h2.dps > base.dps && h2.notes.some(n => n.kind === 'harmony:p097:h2' && n.stat === 'ultDmg'))
  assert.ok(h2.rows.every((row, i) => row.dps > base.rows[i].dps), '全队三人都应吃到主位3协奏')
  const ultTargets = new Set(h2.notes.filter(n => n.kind === 'harmony:p097:h2' && n.stat === 'ultDmg').map(n => n.target))
  assert.deepEqual([...ultTargets].sort(), ['hualing', 'kesaite', 'yiye'])
  // p048 h2 明确写「自身」：只作用于主位1对应的花铃，不因为默认全队而扩散。
  const selfOnly = force([[0, 1], [0, 0], [0, 0]])
  assert.deepEqual([...new Set(selfOnly.notes.filter(n => n.kind === 'harmony:p048:h2').map(n => n.target))], ['hualing'])
  assert.ok(selfOnly.rows[0].mods.byType.skill.critRate > base.rows[0].mods.byType.skill.critRate)
  assert.ok(Math.abs(selfOnly.rows[1].mods.byType.skill.critRate - base.rows[1].mods.byType.skill.critRate) < 1e-12)
  assert.ok(Math.abs(selfOnly.rows[2].mods.byType.skill.critRate - base.rows[2].mods.byType.skill.critRate) < 1e-12)
  assert.ok(h2.harmony.find(h => h.pid === 'p097' && h.hk === 'h2').level === 1)
  assert.equal(h2.harmony.find(h => h.pid === 'p097' && h.hk === 'h2').travelerId, 'kesaite')
})

test('小效果真实参与计算：天赋分桶技能暴击率、主位协奏技能暴击率/暴击伤害均提高对应旅人 DPS', () => {
  // 菈露（圣夜）第一天赋「胡桃夹子」通过 elements.fire 分桶提供技能暴击率 +10%
  const team = data.presetTeams.find(t => t.name === '菈露（圣夜）技能流')
  const state = engine.defaultsFor(team)
  const base = engine.compute(team, state)
  const one = structuredClone(state); one.chars.lalusy.talent = 1
  const boosted = engine.compute(team, one)
  const cr0 = base.rows[1].mods.byType.skill.critRate, cr1 = boosted.rows[1].mods.byType.skill.critRate
  assert.ok(Math.abs(cr1 - cr0 - 0.1) < 1e-9, `技能暴击率应 +10%，实际 ${cr0} -> ${cr1}`)
  assert.ok(boosted.rows[1].dps > base.rows[1].dps)
  assert.ok(boosted.rows[1].mods.byType.skill.critExpectation > base.rows[1].mods.byType.skill.critExpectation)

  // 花玲单c：把 p048 放到二号位，其 h2 自拐只作用于二号位乙叶（技能伤害占大头）
  const team2 = data.presetTeams.find(t => t.name === '花玲单c')
  const alt = engine.defaultsFor(team2); alt.main = ['p054', 'p048', 'p097']; alt.secLv = [[0, 0], [0, 0], [0, 0]]
  const before = engine.compute(team2, alt)
  const forced = structuredClone(alt); forced.secLv[1][1] = 1
  const after = engine.compute(team2, forced)
  const a = before.rows[1].mods.byType.skill, b = after.rows[1].mods.byType.skill
  assert.ok(Math.abs((b.critRate - a.critRate) - 0.075) < 1e-9, '技能暴击率 +7.5%')
  assert.ok(Math.abs((b.slotCritDmg - a.slotCritDmg) - 0.15) < 1e-9, '技能暴击伤害 +15%')
  assert.ok(b.critExpectation > a.critExpectation && after.rows[1].dps > before.rows[1].dps)
  assert.equal(after.rows[0].dps, before.rows[0].dps); assert.equal(after.rows[2].dps, before.rows[2].dps)
  assert.ok(after.notes.filter(n => n.kind.startsWith('harmony:')).every(n => n.target === 'yiye'))
})

test('主位协奏扩展数据覆盖 99 个 h1 / 73 个 h2，手动等级计入触发型词条', () => {
  const ne = data.noteEffects.patterns
  assert.equal(Object.values(ne).filter(p => p.h1).length, 99)
  assert.equal(Object.values(ne).filter(p => p.h2).length, 73)
  assert.ok(ne.p107.h2.effects.some(e => e.conditional && e.stat === 'skillDmg'))
  const team = data.presetTeams.find(t => t.name === '高配冬香技伤（刚需全员01）（站主自研）')
  const state = engine.defaultsFor(team)
  const base = engine.compute(team, state)
  const forced = structuredClone(state); forced.secLv[2][1] = 1 // 主位3 = p107 的 h2，全靠触发/层数型词条
  const boosted = engine.compute(team, forced)
  assert.ok(boosted.dps > base.dps, 'p107 h2 应提高 DPS')
  assert.ok(boosted.notes.some(n => n.kind === 'harmony:p107:h2'))
})


// ---------- 潜能易伤 / 增伤 / 受益对象 ----------
function withOnlyPotential(team, charId, pots) {
  const state = engine.defaultsFor(team)
  state.pots = team.chars.map(() => ({}))
  const i = team.chars.indexOf(charId)
  assert.ok(i >= 0, charId + ' not in ' + team.name)
  state.pots[i] = pots
  return { state, result: engine.compute(team, structuredClone(state)) }
}
function noPotentials(team) { const s = engine.defaultsFor(team); s.pots = team.chars.map(() => ({})); return engine.compute(team, structuredClone(s)) }

test('潜能敌方易伤全队共享：敌方受到技能伤害提高只进入双方技能乘区，不再错误扩散到其他伤害类型', () => {
  const team = data.presetTeams.find(t => t.name === '猫眼绝招流')
  const base = noPotentials(team)
  const { result } = withOnlyPotential(team, 'maoyan', { '致命裁定': 6 })
  assert.equal(result.rows.length, 3)
  let hitRows = 0
  result.rows.forEach((row, i) => {
    const bt = row.mods.byType, bb = base.rows[i].mods.byType
    assert.ok(bt.skill.slotDmgTaken > bb.skill.slotDmgTaken, '技能易伤应作用于全队 ' + row.char.id)
    assert.ok(Math.abs(bt.normal.slotDmgTaken - bb.normal.slotDmgTaken) < 1e-12)
    assert.ok(Math.abs(bt.ult.slotDmgTaken - bb.ult.slotDmgTaken) < 1e-12)
    assert.ok(Math.abs(bt.mark.slotDmgTaken - bb.mark.slotDmgTaken) < 1e-12)
    if (row.parts.skill > 0) { assert.ok(row.parts.skill > base.rows[i].parts.skill, '实际技能伤害提高 ' + row.char.id); hitRows++ }
  })
  assert.ok(hitRows >= 1)
  // 另一位角色（缇莉娅）的 skillDmgTaken 也应是技能易伤，而不是全伤害易伤
  const team2 = data.presetTeams.find(t => t.name === '尘沙菈露技伤（尘沙单C）')
  const b2 = noPotentials(team2)
  const r2 = withOnlyPotential(team2, 'tiliya', { '完美的回旋': 6 }).result
  r2.rows.forEach((row, i) => {
    assert.ok(row.mods.byType.skill.slotDmgTaken > b2.rows[i].mods.byType.skill.slotDmgTaken)
    assert.ok(Math.abs(row.mods.byType.ult.slotDmgTaken - b2.rows[i].mods.byType.ult.slotDmgTaken) < 1e-12)
  })
})

test('潜能敌方元素易伤：格芮的地伤易伤让全队土系伤害都吃到', () => {
  const team = data.presetTeams.find(t => t.name === '早期格芮主控对单')
  const base = noPotentials(team)
  const { result } = withOnlyPotential(team, 'gerui', { '轮转者宣告审判': 6 })
  let hit = 0
  result.rows.forEach((row, i) => {
    if (row.char.element === 'earth') {
      assert.ok(row.mods.elementDmgTaken > base.rows[i].mods.elementDmgTaken, row.char.id + ' earth taken')
      assert.ok(row.dps > base.rows[i].dps, row.char.id + ' DPS')
      hit++
    }
  })
  assert.ok(hit >= 2, '应有至少两名土系队友同时吃到敌方土易伤，实际 ' + hit)
})

test('我方增伤按文本对象分配：己方普攻增伤全队、光系技能增伤仅光系、无明确对象默认全体', () => {
  // 己方的普攻伤害提升：原先错误算成苍兰自拐
  const t1 = data.presetTeams.find(t => t.name === '苍兰单c（需要高练纹章）')
  const b1 = noPotentials(t1), r1 = withOnlyPotential(t1, 'canglan', { '冰雾屏障': 6 }).result
  r1.rows.forEach((row, i) => assert.ok(row.mods.slotDmg.normal > b1.rows[i].mods.slotDmg.normal, '己方普攻增伤 ' + row.char.id))
  // 光系角色技能伤害提升：菈露的「圣语祷告」只给光系，非光系替换队友不吃
  const tLight = data.presetTeams.find(t => t.name === '尘沙菈露技伤（尘沙单C）')
  const t2 = { ...tLight, chars: ['maoyan', 'lalu', 'kaede'] }
  const b2 = noPotentials(t2), r2 = withOnlyPotential(t2, 'lalu', { '圣语祷告': 6 }).result
  let lightHit = 0
  r2.rows.forEach((row, i) => {
    const d = row.mods.slotDmg.skill - b2.rows[i].mods.slotDmg.skill
    if (row.char.element === 'light') { assert.ok(d > 1e-9, row.char.name + ' 光系技能增伤'); lightHit++ }
    else assert.ok(Math.abs(d) < 1e-12, row.char.name + ' 非光系不应吃光系技能拐')
  })
  assert.ok(lightHit >= 1)
  // 未说明受益人的增伤：优势火力第二段「在弹匣用尽前普攻伤害提升」默认我方全体
  const t4 = data.presetTeams.find(t => t.chars.includes('hupo'))
  const b4 = noPotentials(t4), r4 = withOnlyPotential(t4, 'hupo', { '优势火力': 6 }).result
  r4.rows.forEach((row, i) => assert.ok(row.mods.slotDmg.normal > b4.rows[i].mods.slotDmg.normal, '未明确对象默认全体 ' + row.char.id + ' @' + t4.name))
})

test('复合文本对象：职业+元素、站位+元素、其他同系角色排除本人', () => {
  // 枫「姐姐的鼓励」：全队暴伤，但额外暴击率只给均衡/辅助职业
  const tk = data.presetTeams.find(t => t.name === '猫眼技伤高配队伍（站主自研）')
  const bk = noPotentials(tk), rk = withOnlyPotential(tk, 'kaede', { '姐姐的鼓励': 6 }).result
  let incRoles = 0, excRoles = 0
  rk.rows.forEach((row, i) => {
    assert.ok(row.mods.critDmg > bk.rows[i].mods.critDmg - 1e-12, '全队暴伤 ' + row.char.id)
    const delta = row.panel.critRate.final - bk.rows[i].panel.critRate.final
    if (['balanced', 'support'].includes(row.char.role)) { assert.ok(delta > 0, '均衡/辅助额外暴击率 ' + row.char.id); incRoles++ }
    else { assert.ok(Math.abs(delta) < 1e-12, '先锋不应吃额外暴击率 ' + row.char.id); excRoles++ }
  })
  assert.ok(incRoles > 0 && excRoles > 0, '应同时存在受益与非受益职业 ' + incRoles + '/' + excRoles)

  // 源初尘沙「流光浪影」：光系+均衡才得到技能暴伤；自身技能暴击率仍只属于自己的另一组件
  const tf = data.presetTeams.find(t => t.name === '尘沙璟麟技伤（尘沙单C）')
  const bf = noPotentials(tf), rf = withOnlyPotential(tf, 'firstlight-noya', { '流光浪影': 6 }).result
  let hitFiltered = 0
  rf.rows.forEach((row, i) => {
    const dmgDelta = row.mods.byType.skill.slotCritDmg - bf.rows[i].mods.byType.skill.slotCritDmg
    if (row.char.element === 'light' && row.char.role === 'balanced') { assert.ok(dmgDelta > 0, row.char.name + ' 应得光系均衡技能暴伤'); hitFiltered++ }
    else assert.ok(Math.abs(dmgDelta) < 1e-12, row.char.name + ' 不应得光系均衡技能暴伤')
  })
  assert.ok(hitFiltered >= 1)
  const owner = rf.rows.find(r => r.char.id === 'firstlight-noya'), ob = bf.rows.find(r => r.char.id === 'firstlight-noya')
  assert.ok(owner.mods.byType.skill.critRate > ob.mods.byType.skill.critRate, '自身技能暴击率仍应生效')

  // 圣夜小禾「雪风中的鼓舞」：其他风系角色加暴伤，排除小禾本人
  const ts = data.presetTeams.find(t => t.name === '小禾圣夜绝招')
  const bs = noPotentials(ts), rs = withOnlyPotential(ts, 'snowish-nazuna', { '雪风中的鼓舞': 6 }).result
  let othersWind = 0
  rs.rows.forEach((row, i) => {
    const d = row.mods.critDmg - bs.rows[i].mods.critDmg
    if (row.char.id === 'snowish-nazuna') assert.ok(Math.abs(d) < 1e-12, '本人不吃其他风系暴伤')
    else if (row.char.element === 'wind') { assert.ok(d > 0, row.char.name + ' 其他风系加成'); othersWind++ }
    else assert.ok(Math.abs(d) < 1e-12)
  })
  assert.ok(othersWind >= 1)

  // 埃莉诺「动力增压」：风系 + 先锋 + 主控同时满足才加技能暴伤，自身援护位不吃
  const r_ai = withOnlyPotential(ts, 'ailinuo', { '动力增压': 6 }).result
  let hitAi = 0
  r_ai.rows.forEach((row, i) => {
    const d = row.mods.byType.skill.slotCritDmg - bs.rows[i].mods.byType.skill.slotCritDmg
    const eligible = row.char.element === 'wind' && row.char.role === 'vanguard' && ts.chars.indexOf(row.char.id) === 0
    if (eligible) { assert.ok(d > 0, row.char.name + ' 应以风系先锋主控吃到技能暴伤'); hitAi++ }
    else assert.ok(Math.abs(d) < 1e-12, row.char.name + ' 不应吃风系先锋主控加成')
  })
  assert.ok(hitAi >= 1)
})

test('敌方防御降低是全队共享的防御乘区增益', () => {
  const team = data.presetTeams.find(t => t.name === '尘沙菈露技伤（尘沙单C）')
  const base = noPotentials(team)
  const { result } = withOnlyPotential(team, 'tiliya', { '神圣盾反': 6 })
  result.rows.forEach((row, i) => {
    assert.ok(row.defFactor > base.rows[i].defFactor, row.char.name + ' 应吃到敌方减防')
    assert.ok(row.dps > base.rows[i].dps)
  })
})

test('主旋律默认给全队：p048 的暗系元素增伤同时作用于三名暗系队友', () => {
  const team = data.presetTeams.find(t => t.name === '花玲单c')
  const state = engine.defaultsFor(team)
  const withMelody = engine.compute(team, state)
  const scope = withMelody.notes.filter(n => n.kind === 'main:p048')
  assert.deepEqual([...new Set(scope.map(n => n.target))].sort(), ['hualing', 'kesaite', 'yiye'])
  const patterns = structuredClone(data.noteEffects.patterns)
  patterns.p048.main = null
  const without = createEngine({ ...data, noteEffects: { ...data.noteEffects, patterns } }).compute(team, state)
  withMelody.rows.forEach((row, i) => {
    assert.ok(row.mods.elementDmg > without.rows[i].mods.elementDmg, row.char.name + ' 应吃到主旋律暗系增伤')
    assert.ok(row.dps > without.rows[i].dps, row.char.name + ' 主旋律应计入其 DPS')
  })
})

test('所有主位协奏的自动档固定 Lv.0、全部默认 Lv.0，不因初始音符自动激活', () => {
  let checked = 0
  for (const team of data.presetTeams) {
    const state = engine.defaultsFor(team)
    assert.deepEqual(state.secLv, [[0, 0], [0, 0], [0, 0]], team.name + ' 默认协奏必须全为 Lv.0')
    const r = engine.compute(team, state)
    for (const h of (r.harmony || [])) {
      assert.equal(h.autoLevel, 0, team.name + ' ' + h.pid + ' ' + h.hk + ' 自动档应为 Lv.0')
      assert.equal(h.manualLevel, 0)
      assert.equal(h.level, 0)
      assert.equal(h.active, false)
      checked++
    }
    assert.equal(r.notes.filter(n => String(n.kind).startsWith('harmony:')).length, 0, team.name + ' 默认不应计入任何协奏词条')
  }
  assert.ok(checked >= 300, '应覆盖所有队伍已解析的主位协奏状态，实际 ' + checked)
  // 初始音符再多也不自动升档；仅手动指定才会生效。
  const team = data.presetTeams.find(t => t.name === '花玲单c')
  const manual = engine.defaultsFor(team); manual.secLv[0][0] = 1
  const r = engine.compute(team, manual)
  assert.ok(r.harmony.every(h => h.autoLevel === 0))
  const active = r.harmony.find(h => h.mainIdx === 0 && h.hk === 'h1')
  assert.equal(active.autoLevel, 0); assert.equal(active.manualLevel, 1); assert.equal(active.level, 1); assert.equal(active.assumed, true)
  assert.ok(r.dps > engine.compute(team, engine.defaultsFor(team)).dps)
})

test('潜能等级：普通最高 9 档且实时影响 DPS；核心固定 1 档，技能成长核心由技能等级 1–13 驱动', () => {
  const team = data.presetTeams.find(t => t.name === '花玲单c')
  const base = engine.defaultsFor(team)
  assert.equal(base.pots[0]['猎群涡流'], 1, '核心潜能默认/固定 1 档')
  assert.equal(base.pots[0]['滔天巨浪'], 6, '普通潜能保留预设等级')
  const r0 = engine.compute(team, structuredClone(base))
  // 普通潜能 6→9：等级必须真正进入计算并提高 DPS
  const norm = structuredClone(base); norm.pots[0]['滔天巨浪'] = 9
  const rNorm = engine.compute(team, norm)
  assert.ok(rNorm.dps > r0.dps, '普通潜能滔天巨浪 6→9 应提高 DPS')
  // 核心潜能只有一个档位：即使旧输入/存档写 13，也不存在“核心潜能等级 13”，结果与固定 1 档相同
  const coreHigh = structuredClone(base); coreHigh.pots[0]['猎群涡流'] = 13
  assert.equal(engine.compute(team, coreHigh).dps, r0.dps, '直接写核心潜能等级不应改变结果')
  const saved = engine.mergedState(team, { ...base, pots: base.pots.map((p, i) => i === 0 ? { ...p, '猎群涡流': 13, '滔天巨浪': 13 } : p) })
  assert.equal(saved.pots[0]['猎群涡流'], 1, '旧存档核心潜能夹回固定 1 档')
  assert.equal(saved.pots[0]['滔天巨浪'], 9, '旧存档普通潜能 13 夹到 9 档')
  // 技能成长型核心：只带核心潜能时，主控技等级 1→13，核心贡献的绝招额外倍率应增加
  const only = lv => { const s = engine.defaultsFor(team); s.pots = team.chars.map(() => ({})); s.pots[0] = { '猎群涡流': 1 }; s.chars.hualing.skills.main = lv; return s }
  const low = engine.compute(team, only(1)), high = engine.compute(team, only(13))
  assert.ok(high.rows[0].extra.ult > low.rows[0].extra.ult, '主控核心潜能贡献应随主控技等级增长')
  assert.ok(high.dps > low.dps)
  // 援护位（二号位乙叶）的援护核心「暝色浮波」只读援护技等级：援护技 1→13 时其额外技能倍率增加；改主控技等级不应驱动这份援护核心。
  const onlySupportCore = (mainLv, supportLv) => { const s = engine.defaultsFor(team); s.pots = team.chars.map(() => ({})); s.pots[1] = { '暝色浮波': 1 }; s.chars.yiye.skills.main = mainLv; s.chars.yiye.skills.support = supportLv; return s }
  const sLow = engine.compute(team, onlySupportCore(1, 1)), sHigh = engine.compute(team, onlySupportCore(1, 13)), sMainHigh = engine.compute(team, onlySupportCore(13, 1))
  assert.ok(sHigh.rows[1].extra.skill > sLow.rows[1].extra.skill, '援护核心潜能贡献应随援护技等级增长')
  assert.ok(sHigh.dps > sLow.dps)
  assert.ok(Math.abs(sMainHigh.rows[1].extra.skill - sLow.rows[1].extra.skill) < 1e-12, '援护核心不应被主控技等级驱动')
  // 普通潜能数据不超过 9 档；核心技能成长表保留 13 档
  let normal = 0, core = 0
  for (const ch of Object.values(data.dpsScope.chars)) for (const p of Object.values(ch.potentials || {})) {
    const n = (p.levels || p.branches?.[0]?.levels || []).length
    assert.ok(n <= 13)
    if (n > 9) core++; else normal++
  }
  assert.ok(core >= 190, '应保留核心潜能的 13 档技能成长表，实际 ' + core)
  assert.ok(data.dpsScope.meta.localEnhancement.coreFixedTables >= 140)
  assert.ok(data.dpsScope.meta.localEnhancement.trimmedNormalLevelArrays >= 2)
})
