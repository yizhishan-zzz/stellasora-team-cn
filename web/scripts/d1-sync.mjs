/**
 * 把线上 preset-teams.json 迁移到 D1。
 *   node scripts/d1-sync.mjs --local                 写入本地 SQLite mock（默认）
 *   node scripts/d1-sync.mjs --sql                   stdout 输出可直接喂给 wrangler d1 execute 的 SQL
 *   node scripts/d1-sync.mjs --api http://127.0.0.1:8080   POST 到 /api/teams（本地或线上 Pages Functions）
 * 可用 --file <path> 指定来源 JSON。
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const args = process.argv.slice(2)
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] ?? '' : undefined }
const PROJECT = path.resolve(import.meta.dirname, '..')
const SHARED = path.resolve(PROJECT, '..', 'assets/data/preset-teams.json')
const source = option('--file') || (fs.existsSync(path.join(PROJECT, 'data/preset-teams.json')) ? path.join(PROJECT, 'data/preset-teams.json') : SHARED)
const raw = JSON.parse(fs.readFileSync(source, 'utf8'))
const teams = (Array.isArray(raw) ? raw : raw.teams || []).filter(t => t && typeof t.id === 'string')
if (!teams.length) throw new Error('来源 JSON 没有 teams')
const stamp = new Date().toISOString()

function sqlString(value) { return "'" + String(value).replace(/'/g, "''") + "'" }
function insertSql(team, index) {
  return `INSERT INTO teams(id, name, payload, sort_order, created_at, updated_at) VALUES (${sqlString(team.id)}, ${sqlString(team.name || '')}, ${sqlString(JSON.stringify(team))}, ${index}, ${sqlString(stamp)}, ${sqlString(stamp)}) ON CONFLICT(id) DO UPDATE SET name=excluded.name, payload=excluded.payload, sort_order=excluded.sort_order, updated_at=excluded.updated_at;`
}

if (args.includes('--sql')) {
  const lines = ['PRAGMA foreign_keys=ON;', 'BEGIN TRANSACTION;']
  teams.forEach((t, i) => lines.push(insertSql(t, i)))
  lines.push("INSERT OR REPLACE INTO app_meta(key, value) VALUES ('teams_seeded', '1');", 'COMMIT;')
  process.stdout.write(lines.join('\n') + '\n')
} else if (option('--api')) {
  const base = option('--api').replace(/\/$/, '')
  const headers = { 'Content-Type': 'application/json' }
  if (process.env.ADMIN_API_TOKEN) headers['X-Admin-Token'] = process.env.ADMIN_API_TOKEN
  const r = await fetch(base + '/api/teams', { method: 'POST', headers, body: JSON.stringify({ teams }) })
  const j = await r.json()
  if (!r.ok || !j.ok) throw new Error('API 导入失败 HTTP ' + r.status + ' ' + JSON.stringify(j))
  console.log('已通过 API 导入 ' + (j.count ?? teams.length) + ' 支配队')
} else {
  // 默认：本地 SQLite mock
  const dataDir = process.env.SS_MERGED_DATA_DIR || path.join(PROJECT, 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  const db = new DatabaseSync(path.join(dataDir, 'local-d1.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
  db.exec(fs.readFileSync(path.join(PROJECT, 'migrations/0001_init.sql'), 'utf8'))
  const stmt = db.prepare('INSERT INTO teams(id, name, payload, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, payload=excluded.payload, sort_order=excluded.sort_order, updated_at=excluded.updated_at')
  db.exec('BEGIN')
  try {
    teams.forEach((t, i) => stmt.run(t.id, t.name || '', JSON.stringify(t), i, stamp, stamp))
    db.prepare("INSERT OR REPLACE INTO app_meta(key, value) VALUES ('teams_seeded', '1')").run()
    db.exec('COMMIT')
  } catch (error) { db.exec('ROLLBACK'); throw error }
  const count = db.prepare('SELECT COUNT(*) AS n FROM teams').get().n
  db.close()
  console.log('已迁移 ' + teams.length + ' 支配队到本地 D1 mock，共 ' + count + ' 支')
}
