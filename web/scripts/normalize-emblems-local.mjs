/**
 * 生成纹章本地覆盖层（不改线上共享资源）：
 * - 删除暴击伤害纹章的 24% 非法档位，仅保留 8% / 10% / 12%；
 * - 已有配置中写成 24% 的暴击伤害词条降级为下一档 12%。
 */
import fs from 'node:fs'
import path from 'node:path'
const PROJECT = path.resolve(import.meta.dirname, '..')
const ROOT = path.join(PROJECT, '..', 'assets/data')
const attrsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'emblems.json'), 'utf8'))
const emblemsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'char-emblems.json'), 'utf8'))
const origCrit = attrsDoc.attrs.find(a => a.id === 'crit-dmg')
if (!origCrit) throw new Error('crit-dmg attr missing')
const oldValues = [...origCrit.values]
const newValues = oldValues.filter(v => Math.abs(parseFloat(v) - 24) > 1e-9)
if (!newValues.length || !newValues.some(v => Math.abs(parseFloat(v) - 12) < 1e-9)) throw new Error('12% crit-dmg fallback tier missing')
const keepTier = newValues.findIndex(v => Math.abs(parseFloat(v) - 12) < 1e-9) + 1
if (keepTier <= 0) throw new Error('12% fallback tier missing')
origCrit.values = newValues
origCrit.max = newValues[newValues.length - 1]
origCrit.note = (origCrit.note || '').replace(/24%[x×]?/g, '').trim()
attrsDoc.updatedAt = new Date().toISOString()
let changed = 0
for (const cfgs of Object.values(emblemsDoc.emblems || {})) {
  if (!Array.isArray(cfgs)) continue
  for (const cfg of cfgs) for (const [lv, list] of Object.entries(cfg.levels || {})) {
    if (!Array.isArray(list)) continue
    for (const e of list) {
      if (!e || e.id !== 'crit-dmg') continue
      const oldTier = Number(e.tier) || 1
      const oldVal = parseFloat(oldValues[oldTier - 1] || '')
      if (Math.abs(oldVal - 24) < 1e-9 || oldTier > newValues.length) { e.tier = Math.min(oldTier, newValues.length, keepTier); changed++ }
    }
  }
}
emblemsDoc.updatedAt = new Date().toISOString()
fs.writeFileSync(path.join(ROOT, 'emblems.json'), JSON.stringify(attrsDoc, null, 2) + '\n', 'utf8')
fs.writeFileSync(path.join(ROOT, 'char-emblems.json'), JSON.stringify(emblemsDoc, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ critDmgValues: newValues, fallbackTier: keepTier, migratedEntries: changed }))
