import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import { onRequest as teams } from '../functions/api/teams.js'
import { onRequest as docs } from '../functions/api/data/[name].js'
import { onRequest as image } from '../functions/api/image.js'

function d1() {
  const db = new DatabaseSync(':memory:')
  db.exec(fs.readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'))
  return { db, DB: { prepare(sql) { const stmt = db.prepare(sql); let args = []; return { bind(...a) { args = a; return this }, async first() { return stmt.get(...args) ?? null }, async all() { return { results: stmt.all(...args) } }, async run() { const r = stmt.run(...args); return { success: true, meta: { changes: Number(r.changes) } } } } } } }
}
const TOKEN = 'unit-test-write-token-not-production'
const env = () => ({ ...d1(), ADMIN_API_TOKEN: TOKEN })
const req = (path, method = 'GET', body, token) => new Request('https://example.test' + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { 'x-admin-token': token } : {}) }, body: body ? JSON.stringify(body) : undefined })

test('D1 teams: writes require token; seed/read/update are database-only and accept new preset fields', async () => {
  const e = env()
  let r = await teams({ request: req('/api/teams'), env: e })
  assert.deepEqual(await r.json(), { ok: true, source: 'd1', initialized: false, teams: [], updatedAt: '' })
  const seed = [{ id: 't_a', name: 'A', chars: ['a', 'b', 'c'], pots: [{}, {}, {}], harmonyLevels: [3, 3, 3, 2, 2, 2], patternPresetCode: 'official-code' }]
  r = await teams({ request: req('/api/teams', 'POST', { teams: seed }), env: { ...e, ADMIN_API_TOKEN: '' } })
  assert.equal(r.status, 401, 'missing server secret fails closed')
  r = await teams({ request: req('/api/teams', 'POST', { teams: seed }), env: e }); assert.equal(r.status, 401, 'missing client token rejected')
  r = await teams({ request: req('/api/teams', 'POST', { teams: seed }, TOKEN), env: e }); assert.equal(r.status, 200); assert.equal((await r.json()).count, 1)
  r = await teams({ request: req('/api/teams'), env: e }); let j = await r.json(); assert.equal(j.initialized, true); assert.equal(j.teams.length, 1); assert.deepEqual(j.teams[0].harmonyLevels, [3, 3, 3, 2, 2, 2])
  const changed = { ...j.teams[0], name: 'Edited only in DB', hom: 'updated' }
  r = await teams({ request: req('/api/teams?id=t_a', 'PUT', { team: changed }, TOKEN), env: e }); assert.equal(r.status, 200); assert.equal((await r.json()).team.name, 'Edited only in DB')
  r = await teams({ request: req('/api/teams?id=t_a', 'DELETE', undefined, TOKEN), env: e }); assert.equal(r.status, 200)
  r = await teams({ request: req('/api/teams?id=t_a'), env: e }); assert.equal(r.status, 404)
})

test('D1 documents: char data, updates and thanks are read publicly but only writable with secret', async () => {
  const e = env()
  let r = await docs({ request: req('/api/data/thanks'), env: e, params: { name: 'thanks' } }); assert.equal(r.status, 404, 'falls back to static JSON until first save')
  r = await docs({ request: req('/api/data/thanks', 'PUT', { entries: [] }), env: e, params: { name: 'thanks' } }); assert.equal(r.status, 401)
  r = await docs({ request: req('/api/data/thanks', 'PUT', { entries: [{ id: 'm1', name: 'Tester' }] }, TOKEN), env: e, params: { name: 'thanks' } }); assert.equal(r.status, 200)
  r = await docs({ request: req('/api/data/thanks'), env: e, params: { name: 'thanks' } }); assert.deepEqual((await r.json()).entries[0].name, 'Tester'); assert.equal(r.headers.get('cache-control'), 'no-store')
  r = await docs({ request: req('/api/data/char-meta', 'PUT', { chars: { hualing: { strengthened: true } } }, TOKEN), env: e, params: { name: 'char-meta' } }); assert.equal(r.status, 200)
  r = await docs({ request: req('/api/data/__bad', 'GET'), env: e, params: { name: '__bad' } }); assert.equal(r.status, 404)
})

test('D1 media: screenshots upload to database and are served with immutable cache', async () => {
  const e = env(); const bytes = Uint8Array.from([137, 80, 78, 71, 1, 2, 3])
  const body = { name: 'shot.png', dataUrl: 'data:image/png;base64,' + Buffer.from(bytes).toString('base64') }
  let r = await image({ request: req('/api/image', 'POST', body), env: e }); assert.equal(r.status, 401)
  r = await image({ request: req('/api/image', 'POST', body, TOKEN), env: e }); assert.equal(r.status, 201); const saved = await r.json(); assert.equal(saved.path, '/api/image?id=' + saved.id)
  r = await image({ request: req(saved.path), env: e }); assert.equal(r.status, 200); assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [...bytes]); assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable')
  assert.equal(e.db.prepare('SELECT COUNT(*) n FROM media').get().n, 1)
})

test('Existing local screenshots stay visible through static fallback when D1 is not bound', async () => {
  const e = { ADMIN_API_TOKEN: TOKEN }
  let r = await image({ request: req('/api/image?id=xtlr_20261228162128_aad53c.png'), env: e })
  assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/assets/uploads/xtlr_20261228162128_aad53c.png')
  r = await image({ request: req('/api/image', 'POST', { name: 'new.png', dataUrl: 'data:image/png;base64,AA==' }, TOKEN), env: e })
  assert.equal(r.status, 503, 'new uploads still require D1')
  const shipped = new URL('../seed/uploads/xtlr_20261228162128_aad53c.png', import.meta.url)
  assert.ok(fs.existsSync(shipped), 'fallback file is present in release seed')
})

test('Production backend has no GitHub write path and original KV analytics functions stay compatible', () => {
  for (const f of ['teams.js','data/[name].js','image.js']) { const s = fs.readFileSync(new URL('../functions/api/' + f, import.meta.url), 'utf8'); assert.ok(s.includes('Boolean(env.ADMIN_API_TOKEN)')); assert.ok(!/api\.github\.com|github\.com\/repos/.test(s)) }
  const stats = fs.readFileSync(new URL('../functions/api/stats.js', import.meta.url), 'utf8'), track = fs.readFileSync(new URL('../functions/api/track.js', import.meta.url), 'utf8')
  assert.ok(stats.includes("env.STATS.get('tot')") && stats.includes('STATS_KEY'))
  assert.ok(track.includes("const KEY = 'tot'") && track.includes("env.STATS.put(KEY"))
})
