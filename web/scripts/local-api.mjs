/**
 * 本地 Vite 开发服务器使用的 Cloudflare Pages Functions 兼容层。
 * - /api/teams 使用真实 SQLite（node:sqlite）模拟 D1，首次启动自动导入 preset-teams.json 兜底数据。
 * - /api/data/:name、/api/image、/api/track、/api/stats 使用 data/ 覆盖层，绝不写线上主站共享资源。
 * 生产环境由 functions/api/* 接管（D1 / KV）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

const MAX_BODY = 24 * 1024 * 1024
export const MAX_IMAGE_BYTES = Math.round(1.5 * 1024 * 1024)
const DOCUMENTS = {
  'char-meta': { key: 'chars', type: 'object' },
  'char-builds': { key: 'builds', type: 'object' },
  'char-emblems': { key: 'emblems', type: 'object' },
  updates: { key: 'entries', type: 'array' },
  thanks: { key: 'entries', type: 'array' },
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', json: 'application/json; charset=utf-8' }
const now = () => new Date().toISOString()

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function normalizeTeam(team) {
  if (!team || typeof team !== 'object' || Array.isArray(team)) throw Object.assign(new Error('配队数据格式错误'), { status: 400 })
  if (typeof team.id !== 'string' || !/^[A-Za-z0-9_.:-]{1,100}$/.test(team.id)) throw Object.assign(new Error('配队缺少合法 id'), { status: 400 })
  if (team.pots && typeof team.pots === 'string') {
    try { team = { ...team, pots: JSON.parse(team.pots) } } catch { team = { ...team, pots: [{}, {}, {}] } }
  }
  if (team.pots && !Array.isArray(team.pots)) throw Object.assign(new Error('配队 pots 应为数组'), { status: 400 })
  return { ...team, id: team.id, name: String(team.name ?? '') }
}

function bjDay(ts = Date.now()) {
  const d = new Date(ts + 8 * 3600_000)
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0')
}

export function createLocalApi({ projectRoot, sharedRoot, dataDir = process.env.SS_MERGED_DATA_DIR || path.join(projectRoot, 'data') }) {
  const DATA_DIR = path.resolve(dataDir)
  const UPLOAD_DIR = path.join(DATA_DIR, 'uploads')
  const BACKUP_DIR = path.join(DATA_DIR, '_backup')
  const DB_FILE = path.join(DATA_DIR, 'local-d1.sqlite')
  const STATS_FILE = path.join(DATA_DIR, 'stats-local.json')
  const SHARED_DATA = path.join(sharedRoot, 'assets', 'data')
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })
  fs.mkdirSync(BACKUP_DIR, { recursive: true })

  const db = new DatabaseSync(DB_FILE)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.exec(fs.readFileSync(path.join(projectRoot, 'migrations', '0001_init.sql'), 'utf8'))

  // 本地 D1 首次启动自动从 preset-teams.json 导入；之后 SQLite 就是唯一数据源。
  const seeded = db.prepare("SELECT value FROM app_meta WHERE key = 'teams_seeded'").get()
  if (!seeded) {
    const seedFile = [path.join(DATA_DIR, 'preset-teams.json'), path.join(SHARED_DATA, 'preset-teams.json')].find(f => fs.existsSync(f))
    if (seedFile) {
      const teams = (readJson(seedFile).teams || []).map(normalizeTeam)
      const insert = db.prepare('INSERT OR IGNORE INTO teams(id, name, payload, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      const stamp = now()
      db.exec('BEGIN')
      try {
        teams.forEach((team, i) => insert.run(team.id, team.name, JSON.stringify(team), i, stamp, stamp))
        db.prepare("INSERT OR REPLACE INTO app_meta(key, value) VALUES ('teams_seeded', '1')").run()
        db.exec('COMMIT')
        console.log('[local-d1] 已从 preset-teams.json 导入 ' + teams.length + ' 支配队 → ' + path.relative(projectRoot, DB_FILE))
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }
  }

  function json(res, status, obj) {
    if (res.writableEnded) return
    res.writeHead(status, { 'Content-Type': MIME.json, 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(obj))
  }

  function rowToTeam(row) {
    const team = JSON.parse(row.payload)
    return { ...team, id: row.id, name: row.name || team.name || '', updatedAt: team.updatedAt ?? row.updated_at }
  }

  function listTeams() {
    const rows = db.prepare('SELECT id, name, payload, updated_at FROM teams ORDER BY sort_order ASC, id ASC').all()
    const initialized = db.prepare("SELECT value FROM app_meta WHERE key = 'teams_seeded'").get()?.value === '1'
    return { ok: true, source: 'd1-local', initialized, teams: rows.map(rowToTeam), updatedAt: rows.reduce((m, r) => r.updated_at > m ? r.updated_at : m, '') }
  }

  function insertTeam(raw, { upsert = false } = {}) {
    const team = normalizeTeam(raw)
    const stamp = now()
    const exists = db.prepare('SELECT 1 FROM teams WHERE id = ?').get(team.id)
    if (exists && !upsert) throw Object.assign(new Error('配队已存在：' + team.id), { status: 409 })
    const payload = JSON.stringify(team)
    if (exists) {
      db.prepare('UPDATE teams SET name = ?, payload = ?, updated_at = ? WHERE id = ?').run(team.name, payload, stamp, team.id)
    } else {
      const next = db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM teams').get().n
      db.prepare('INSERT INTO teams(id, name, payload, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(team.id, team.name, payload, next, stamp, stamp)
    }
    db.prepare("INSERT OR REPLACE INTO app_meta(key, value) VALUES ('teams_seeded', '1')").run()
    return { ...team, updatedAt: team.updatedAt ?? stamp }
  }

  async function handleTeams(req, res, url) {
    const method = req.method || 'GET'
    if (method === 'GET') {
      const id = url.searchParams.get('id')
      if (id) {
        const row = db.prepare('SELECT id, name, payload, updated_at FROM teams WHERE id = ?').get(id)
        if (!row) return json(res, 404, { ok: false, error: '配队不存在' })
        return json(res, 200, { ok: true, team: rowToTeam(row) })
      }
      return json(res, 200, listTeams())
    }
    if (method === 'POST') {
      let body
      try { body = JSON.parse(await readBody(req)) } catch (e) { return json(res, e.status || 400, { ok: false, error: e.message || 'JSON 格式错误' }) }
      if (Array.isArray(body.teams)) {
        db.exec('BEGIN')
        try {
          const saved = body.teams.map(t => insertTeam(t, { upsert: true }))
          db.exec('COMMIT')
          return json(res, 200, { ok: true, source: 'd1-local', count: saved.length, teams: saved, updatedAt: now() })
        } catch (e) {
          db.exec('ROLLBACK')
          return json(res, e.status || 400, { ok: false, error: e.message })
        }
      }
      try {
        const team = insertTeam(body.team ?? body)
        return json(res, 201, { ok: true, source: 'd1-local', team, updatedAt: now() })
      } catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }) }
    }
    if (method === 'PUT') {
      let body
      try { body = JSON.parse(await readBody(req)) } catch (e) { return json(res, e.status || 400, { ok: false, error: e.message || 'JSON 格式错误' }) }
      const raw = body.team ?? body
      const id = url.searchParams.get('id') || raw.id
      if (!id) return json(res, 400, { ok: false, error: '缺少配队 id' })
      const exists = db.prepare('SELECT 1 FROM teams WHERE id = ?').get(id)
      if (!exists) return json(res, 404, { ok: false, error: '配队不存在：' + id })
      try {
        const team = insertTeam({ ...raw, id }, { upsert: true })
        return json(res, 200, { ok: true, source: 'd1-local', team, updatedAt: now() })
      } catch (e) { return json(res, e.status || 400, { ok: false, error: e.message }) }
    }
    if (method === 'DELETE') {
      let id = url.searchParams.get('id')
      if (!id) { try { id = JSON.parse(await readBody(req)).id } catch { /* ignore */ } }
      if (!id) return json(res, 400, { ok: false, error: '缺少配队 id' })
      const result = db.prepare('DELETE FROM teams WHERE id = ?').run(id)
      if (!result.changes) return json(res, 404, { ok: false, error: '配队不存在：' + id })
      return json(res, 200, { ok: true, source: 'd1-local', deleted: id, updatedAt: now() })
    }
    return json(res, 405, { ok: false, error: '不支持的方法' })
  }

  function backupFile(name, file) {
    if (!fs.existsSync(file)) return
    const stamp = now().replace(/[:.]/g, '-')
    fs.copyFileSync(file, path.join(BACKUP_DIR, name + '.' + stamp + '.json'))
    const olds = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith(name + '.')).sort()
    for (const f of olds.slice(0, Math.max(0, olds.length - 20))) {
      try { fs.unlinkSync(path.join(BACKUP_DIR, f)) } catch { /* ignore */ }
    }
  }

  function documentFile(name) {
    return path.join(DATA_DIR, name + '.json')
  }

  async function handleDocument(req, res, name, url) {
    const spec = DOCUMENTS[name]
    if (!spec) return json(res, 404, { ok: false, error: '不支持的数据文件' })
    const local = documentFile(name)
    const shared = path.join(SHARED_DATA, name + '.json')
    if (req.method === 'GET') {
      const file = fs.existsSync(local) ? local : shared
      if (!fs.existsSync(file)) return json(res, 404, { ok: false, error: '数据文件不存在：' + name })
      res.writeHead(200, { 'Content-Type': MIME.json, 'Cache-Control': 'no-store' })
      return res.end(fs.readFileSync(file, 'utf8'))
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      let obj
      try { obj = JSON.parse(await readBody(req)) } catch (e) { return json(res, e.status || 400, { ok: false, error: e.message || 'JSON 格式错误' }) }
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return json(res, 400, { ok: false, error: '数据格式不对：需要 JSON 对象' })
      const got = obj[spec.key]
      if (spec.type === 'array' ? !Array.isArray(got) : (!got || typeof got !== 'object' || Array.isArray(got))) {
        return json(res, 400, { ok: false, error: '缺少字段 ' + spec.key + '（应为' + (spec.type === 'array' ? '数组' : '对象') + '）' })
      }
      obj.updatedAt = now()
      backupFile(name, local)
      fs.writeFileSync(local, JSON.stringify(obj, null, 2) + '\n', 'utf8')
      const count = spec.type === 'array' ? got.length : Object.keys(got).length
      return json(res, 200, { ok: true, source: 'local-file', count, file: path.relative(projectRoot, local).replace(/\\/g, '/'), updatedAt: obj.updatedAt })
    }
    return json(res, 405, { ok: false, error: '不支持的方法' })
  }

  async function handleImage(req, res, url) {
    if (req.method === 'GET') {
      const id = url.searchParams.get('id') || ''
      if (!/^[A-Za-z0-9_.-]{1,120}$/.test(id) || id.includes('..')) return json(res, 400, { ok: false, error: '图片 id 无效' })
      const localFile = path.join(UPLOAD_DIR, id)
      const seedFile = path.join(projectRoot, 'seed', 'uploads', id)
      const file = fs.existsSync(localFile) ? localFile : seedFile
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return json(res, 404, { ok: false, error: '图片不存在' })
      const ext = path.extname(id).slice(1).toLowerCase()
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' })
      return fs.createReadStream(file).pipe(res)
    }
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: '不支持的方法' })
    let body
    try { body = JSON.parse(await readBody(req, 16 * 1024 * 1024)) } catch (e) { return json(res, e.status || 400, { ok: false, error: e.message || 'JSON 格式错误' }) }
    const m = /^data:image\/(png|jpeg|jpg|webp);base64,([\s\S]+)$/i.exec(String(body.dataUrl || ''))
    if (!m) return json(res, 400, { ok: false, error: '图片格式不对（只支持 png/jpg/webp）' })
    const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase()
    const bytes = Buffer.from(m[2], 'base64')
    if (!bytes.length) return json(res, 400, { ok: false, error: '图片为空' })
    if (bytes.length > MAX_IMAGE_BYTES) return json(res, 413, { ok: false, error: '图片超过 1.5 MB（当前 ' + (bytes.length / 1024).toFixed(0) + ' KB），请压缩后再上传' })
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)
    const id = 'xtlr_' + stamp + '_' + randomBytes(3).toString('hex') + '.' + ext
    fs.writeFileSync(path.join(UPLOAD_DIR, id), bytes)
    const src = '/api/image?id=' + encodeURIComponent(id)
    return json(res, 201, { ok: true, id, path: src, src, size: bytes.length, name: id })
  }

  function readStats() {
    try {
      const o = readJson(STATS_FILE)
      if (o && typeof o === 'object') return { pv: o.pv || 0, clk: o.clk || 0, page: o.page || {}, items: o.items || {}, days: o.days || {} }
    } catch { /* first run */ }
    return { pv: 0, clk: 0, page: {}, items: {}, days: {} }
  }

  async function handleTrack(req, res) {
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: '请用 POST' })
    let body
    try { body = JSON.parse(await readBody(req)) } catch { return json(res, 400, { ok: false, error: 'bad json' }) }
    const o = readStats()
    let addedPv = 0, addedClk = 0
    const days = body && body.days && typeof body.days === 'object' && !Array.isArray(body.days) ? body.days : {}
    for (const day of Object.keys(days).slice(0, 14)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
      const src = days[day]
      if (!src || typeof src !== 'object') continue
      const pv = Math.max(0, Math.floor(Number(src.pv) || 0))
      const clk = Math.max(0, Math.floor(Number(src.clk) || 0))
      const d = o.days[day] || (o.days[day] = { pv: 0, clk: 0 })
      o.pv += pv; d.pv += pv; addedPv += pv
      o.clk += clk; d.clk += clk; addedClk += clk
      for (const k of Object.keys(src.page || {}).slice(0, 80)) {
        const n = Math.max(0, Math.floor(Number(src.page[k]) || 0)); if (n) o.page[String(k).slice(0, 80)] = (o.page[String(k).slice(0, 80)] || 0) + n
      }
      for (const k of Object.keys(src.items || {}).slice(0, 300)) {
        const n = Math.max(0, Math.floor(Number(src.items[k]) || 0)); if (n) o.items[String(k).slice(0, 110)] = (o.items[String(k).slice(0, 110)] || 0) + n
      }
    }
    fs.writeFileSync(STATS_FILE, JSON.stringify(o, null, 2) + '\n', 'utf8')
    return json(res, 200, { ok: true, mode: 'local-sqlite-mock', pv: addedPv, clk: addedClk, today: bjDay() })
  }

  function handleStats(req, res, url) {
    if (req.method !== 'GET') return json(res, 405, { ok: false, error: '请用 GET' })
    const expected = process.env.STATS_KEY || 'local-stats-key'
    if ((url.searchParams.get('key') || '') !== expected) return json(res, 401, { ok: false, error: '密钥不正确（本地 mock 默认 local-stats-key）' })
    const o = readStats()
    const series = Object.keys(o.days).sort().map(date => ({ date, pv: o.days[date].pv || 0, clk: o.days[date].clk || 0 }))
    return json(res, 200, { ok: true, mode: 'local', today: bjDay(), series, totals: { pv: o.pv || 0, clk: o.clk || 0, page: o.page || {}, items: o.items || {} } })
  }

  async function middleware(req, res, next) {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const pathname = decodeURIComponent(url.pathname)
    if (!pathname.startsWith('/api/')) return next()
    try {
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
      if (pathname === '/api/teams') return await handleTeams(req, res, url)
      if (pathname === '/api/image') return await handleImage(req, res, url)
      if (pathname === '/api/track') return await handleTrack(req, res)
      if (pathname === '/api/stats') return handleStats(req, res, url)
      if (pathname === '/api/migrate' || pathname === '/api/reset') return json(res, 404, { ok: false, error: '该接口已停用' })
      const m = /^\/api\/data\/([a-z-]+)$/.exec(pathname)
      if (m) return await handleDocument(req, res, m[1], url)
      return json(res, 404, { ok: false, error: '未知接口' })
    } catch (error) {
      console.error('[local-api]', error)
      return json(res, error.status || 500, { ok: false, error: error.message || '服务器错误' })
    }
  }

  return { middleware, db, dataDir: DATA_DIR, dbFile: DB_FILE }
}
