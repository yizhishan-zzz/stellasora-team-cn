/**
 * 生成只初始化空 D1 的幂等 SQL（INSERT OR IGNORE）：不会覆盖线上已经编辑过的配队或文档。
 * 输出到 web/.d1-seed.sql（被 git 忽略，由 tools/初始化线上D1.bat 远程执行）。
 * 配队与站点文档来自仓库根 assets/data；旧截图作为静态只读资源发布，不走 SQL 大 BLOB。
 * D1 media 表仍用于以后在线上新上传的图片。
 */
import fs from 'node:fs'
import path from 'node:path'
const WEB = path.resolve(import.meta.dirname, '..')
const ROOT = path.resolve(WEB, '..')
const DATA = path.join(ROOT, 'assets/data')
const OUT = path.join(WEB, '.d1-seed.sql')
const q = v => "'" + String(v).replace(/'/g, "''") + "'"
const json = n => JSON.parse(fs.readFileSync(path.join(DATA, n + '.json'), 'utf8'))
const stamp = new Date().toISOString()
const lines = ['-- Idempotent D1 seed: teams and documents only. Legacy images are static read-only assets.']
let teams = 0, docs = 0
json('preset-teams').teams.forEach((team, i) => {
  if (!team || typeof team.id !== 'string') return
  lines.push('INSERT OR IGNORE INTO teams(id,name,payload,sort_order,created_at,updated_at) VALUES (' + [q(team.id), q(team.name || ''), q(JSON.stringify(team)), i, q(stamp), q(stamp)].join(',') + ');')
  teams++
})
lines.push("INSERT OR IGNORE INTO app_meta(key,value) VALUES ('teams_seeded','1');")
for (const name of ['char-builds','char-emblems','char-meta','updates','thanks']) {
  const file = path.join(DATA, name + '.json')
  if (!fs.existsSync(file)) continue
  const payload = JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')))
  lines.push('INSERT OR IGNORE INTO site_documents(name,payload,updated_at) VALUES (' + [q(name), q(payload), q(stamp)].join(',') + ');')
  docs++
}
lines.push('')
fs.writeFileSync(OUT, lines.join('\n'), 'utf8')
const maxStatement = Math.max(...lines.map(x => Buffer.byteLength(x)))
console.log(JSON.stringify({ ok: true, output: OUT, bytes: fs.statSync(OUT).size, teams, documents: docs, legacyMedia: 'static fallback, no BLOB SQL', maxStatementBytes: maxStatement, mode: 'INSERT OR IGNORE (existing online edits are preserved)' }))
