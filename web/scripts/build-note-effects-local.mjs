/**
 * 本地覆盖层：扩展主位秘纹协奏数据。
 * 线上共享 tools/build-note-effects.js 会丢弃带触发/层数/条件的子句，导致 h2 仅 8 张、部分主位甚至完全缺失。
 * 本脚本只写 _merged_v1/data/note-effects.json（不修改线上 assets）：
 * - 保留原有无条件 effects；
 * - 额外保留结构化解析出的触发/层数型 effects，并标记 conditional:true + triggers；
 * - 自动协奏只用无条件项；玩家手动指定协奏等级时视为触发条件已满足，全部计入 DPS。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const PROJECT = path.resolve(import.meta.dirname, '..')
const REPO = path.resolve(PROJECT, '..')
const note = require(REPO + '/tools/dps-note-lib.js')
const DATA = REPO + '/assets/data', SS = REPO + '/tools/ss-data'
const patterns = JSON.parse(fs.readFileSync(DATA + '/patterns.json', 'utf8')).patterns || []
const discSkills = JSON.parse(fs.readFileSync(DATA + '/disc-skills.json', 'utf8'))
const discRaw = JSON.parse(fs.readFileSync(SS + '/disc.json', 'utf8'))
const out = { generatedAt: new Date().toISOString(), source: 'local merge: dps-note-lib with conditional clauses retained', patterns: {} }

function slimEffect(e, clause) {
  if (!e || !e.stat) return null
  const o = {
    stat: e.stat, element: e.element || e.damageElement || null,
    values: (e.values || []).map(v => Math.round((Number(v) || 0) * 1e6) / 1e6),
    scope: e.scope || null,
  }
  if (e.damageElement) o.damageElement = e.damageElement
  if (e.damageType) o.damageType = e.damageType
  if (e.vuln) o.vuln = true
  if (e.valuesRaw) o.valuesRaw = e.valuesRaw
  if (clause.conditional) { o.conditional = true; o.triggers = clause.triggers || [] }
  return o
}
function effectsOf(desc, keepConditional) {
  const res = []
  for (const c of desc?.clauses || []) {
    if (c.conditional && !keepConditional) continue
    for (const e of c.effects || []) {
      const s = slimEffect(e, c)
      if (s && s.values.some(v => v !== 0)) res.push(s)
    }
  }
  return res
}
let np = 0
const statCounts = new Map(), conditionalStats = new Map()
for (const p of patterns) {
  const raw = discRaw[String(p.sid)], ds = discSkills[p.id]
  if (!raw || !ds) continue
  let d = null
  try { d = note.describePatternNotes(raw, ds, SS) } catch { d = null }
  if (!d) continue
  const rec = {}
  try {
    const ms = note.describeMainSkill(raw.mainSkill, ds, SS)
    if (ms) {
      const pl = ms.paramsLevels || note.parseParamsToLevels(raw.mainSkill.params || (ds.main && ds.main.params) || '')
      const clauses = note.parseSecondaryClauses(ms.descRaw, pl, ms.maxLevel || pl.length || 1)
      const effects = effectsOf({ clauses }, false)
      if (effects.length) rec.main = { effects, maxLevel: ms.maxLevel || pl.length || 1, desc: ms.desc }
    }
  } catch { /* ignore */ }
  for (const hk of ['h1', 'h2']) {
    const sec = d[hk]; if (!sec) continue
    // 保留带条件子句，让手动协奏等级可以计入触发/层数型加成。
    const effects = effectsOf(sec, true)
    if (!effects.length) continue
    rec[hk] = { effects, reqs: (sec.levels || []).map(lv => lv.requirements || {}), maxLevel: (sec.levels || []).length || 5 }
    for (const e of effects) { const m = e.conditional ? conditionalStats : statCounts; m.set(e.stat, (m.get(e.stat) || 0) + 1) }
  }
  if (Object.keys(rec).length) { out.patterns[p.id] = rec; np++ }
}
const target = path.join(REPO, 'assets/data/note-effects.json')
fs.mkdirSync(path.dirname(target), { recursive: true })
fs.writeFileSync(target, JSON.stringify(out), 'utf8')
const cov = { main: 0, h1: 0, h2: 0 }
for (const rec of Object.values(out.patterns)) for (const k of Object.keys(cov)) if (rec[k]) cov[k]++
console.log('本地协奏数据已生成：patterns', np, '/', patterns.length, '覆盖', JSON.stringify(cov), 'bytes', fs.statSync(target).size)
console.log('无条件 stats', [...statCounts.entries()].sort((a, b) => b[1] - a[1]).map(x => x.join(':')).join(', '))
console.log('条件性 stats', [...conditionalStats.entries()].sort((a, b) => b[1] - a[1]).map(x => x.join(':')).join(', '))
