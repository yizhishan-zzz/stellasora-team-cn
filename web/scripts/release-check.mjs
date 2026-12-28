/** 发布前静态验收：不需要网络、不会改任何文件。 */
import fs from 'node:fs'
import path from 'node:path'
const WEB = path.resolve(import.meta.dirname, '..')
const ROOT = path.resolve(WEB, '..')
const fail = msg => { throw new Error('[release-check] ' + msg) }
const read = p => fs.readFileSync(p, 'utf8')
const index = read(path.join(ROOT, 'index.html'))
for (const m of index.matchAll(/(?:src|href)="(\/static\/[^"]+)"/g)) if (!fs.existsSync(path.join(ROOT, m[1]))) fail('index references missing ' + m[1])
if (!/id="root"/.test(index) || !/class="app-boot"/.test(index)) fail('initial loading skeleton missing')
const manifest = JSON.parse(read(path.join(ROOT, 'release-manifest.json')))
if (!manifest.entry || !fs.existsSync(path.join(ROOT, manifest.entry))) fail('manifest entry missing')
const distStatic = fs.readdirSync(path.join(WEB, 'dist/static')).sort()
if (JSON.stringify(distStatic) !== JSON.stringify([...manifest.staticFiles].sort())) fail('root static differs from latest dist')
for (const f of fs.readdirSync(path.join(WEB, 'dist/static'))) {
  const a = fs.readFileSync(path.join(WEB, 'dist/static', f)), b = fs.readFileSync(path.join(ROOT, 'static', f))
  if (!a.equals(b)) fail('root static differs: ' + f)
}
const requiredData = ['characters','patterns','potential-cfg','preset-teams','dps-data','dps-scope','talent-scope','hit-schedule','pot-extra','note-effects','emblems','char-emblems','char-builds','char-meta','updates','thanks','team-dps-summary','auth']
for (const n of requiredData) if (!fs.existsSync(path.join(ROOT, 'assets/data', n + '.json'))) fail('missing assets/data/' + n + '.json')
for (const f of ['en.names.json','en.texts.json','ja.names.json','ja.texts.json']) if (!fs.existsSync(path.join(ROOT, 'assets/i18n', f))) fail('missing i18n ' + f)
for (const f of ['teams','data/[name]','image','stats','track']) if (!fs.existsSync(path.join(ROOT, 'functions/api', f + '.js'))) fail('missing Pages Function ' + f)
for (const f of ['functions/api/teams.js','functions/api/data/[name].js','functions/api/image.js']) {
  const src = read(path.join(ROOT, f))
  if (!src.includes('Boolean(env.ADMIN_API_TOKEN)')) fail('write API must fail closed: ' + f)
  if (/api\.github\.com|github\.com\/repos/.test(src)) fail('unexpected GitHub write path: ' + f)
}
const headers = read(path.join(ROOT, '_headers'))
if (!/static\/\*[\s\S]*max-age=31536000, immutable/.test(headers)) fail('immutable static cache header missing')
if (!/assets\/data\/\*(?![\s\S]*assets\/data\/\*)[\s\S]*stale-while-revalidate/.test(headers)) fail('SWR data cache header missing')
const redirects = read(path.join(ROOT, '_redirects'))
for (const route of ['characters','character','patterns','pattern','teams','team','updates','stats']) if (!redirects.includes('/' + route + ' /index.html 200')) fail('SPA route missing ' + route)
for (const obsolete of ['assets/js','assets/css','dist']) if (fs.existsSync(path.join(ROOT, obsolete))) fail('obsolete native artifact still present: ' + obsolete)
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' || e.name === 'dist' || e.name === 'data' || e.name === 'seed' ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])
for (const f of [...walk(path.join(WEB, 'src')), ...walk(path.join(WEB, 'scripts')), ...walk(path.join(WEB, 'functions')), ...walk(path.join(WEB, 'tests'))]) {
  if (path.basename(f) === 'release-check.mjs' || !/\.(mjs|cjs|js|ts|tsx|json)$/.test(f)) continue
  const s = read(f)
  if (s.includes('D:/deepseek_harness') || s.includes('D:\\deepseek_harness')) fail('hardcoded local path in ' + path.relative(ROOT, f))
}
const bootKB = (index.length / 1024).toFixed(1), entryKB = (fs.statSync(path.join(ROOT, manifest.entry)).size / 1024).toFixed(1), css = manifest.staticFiles.find(f => /\.css$/.test(f)), cssKB = css ? (fs.statSync(path.join(ROOT, 'static', css)).size / 1024).toFixed(1) : '?'
const data = n => JSON.parse(read(path.join(ROOT, 'assets/data', n + '.json')))
console.log('release-check PASS · entry ' + entryKB + ' KB · CSS ' + cssKB + ' KB · HTML skeleton ' + bootKB + ' KB · static files ' + manifest.staticFiles.length)
console.log('data · characters ' + data('characters').characters.length + ' · patterns ' + data('patterns').patterns.length + ' · teams(seed) ' + data('preset-teams').teams.length + ' · updates(seed) ' + data('updates').entries.length + ' · thanks(seed) ' + data('thanks').entries.length)
