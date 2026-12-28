/** 用当前 DPS 引擎（天赋默认 0 级、主位协奏自动判定）生成本地总览覆盖层，不修改线上共享 summary。 */
import fs from 'node:fs'
import path from 'node:path'
import { createEngine } from '../src/lib/dps-engine.mjs'
const PROJECT = path.resolve(import.meta.dirname, '..')
const ROOT = path.resolve(PROJECT, '..', 'assets/data')
// 本地覆盖层优先：确保总览使用规范化纹章、扩展协奏与增强后的潜能对象。
const read = name => JSON.parse(fs.readFileSync(path.join(ROOT, name + '.json'), 'utf8'))
const engine = createEngine({
  characters: read('characters').characters, patterns: read('patterns').patterns,
  charSkills: read('character-skills'), charStats: read('character-stats'), potentialLevels: read('potential-levels'),
  discSkills: read('disc-skills'), charBuilds: read('char-builds'), emblems: read('emblems'), charEmblems: read('char-emblems'),
  dpsData: read('dps-data'), potExtra: read('pot-extra'), dpsScope: read('dps-scope'), noteEffects: read('note-effects'),
  talentScope: read('talent-scope'), hitSchedule: read('hit-schedule'),
})
const teams = {}
for (const team of read('preset-teams').teams) {
  const r = engine.compute(team, engine.defaultsFor(team))
  teams[team.id] = { dps: r.dps, dmg60: r.dmg60, dmg180: r.dmg180, calibration: r.rows[0]?.calibration ?? 1 }
}
const out = { generatedAt: new Date().toISOString(), note: 'React 合并版本地总览：Lv90、天赋默认0档、命座0、整套纹章、主位协奏自动档固定Lv.0且默认全部Lv.0', teams }
const target = path.join(ROOT, 'team-dps-summary.json')
fs.mkdirSync(path.dirname(target), { recursive: true })
fs.writeFileSync(target, JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log('已生成 ' + Object.keys(teams).length + ' 支队伍的默认 DPS 总览 → ' + path.relative(PROJECT, target))
