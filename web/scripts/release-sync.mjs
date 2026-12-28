/** 把 web 的构建产物发布到线上仓库根目录；不提交、不推送、不触碰 Cloudflare/D1。 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
const WEB = path.resolve(import.meta.dirname, '..')
const ROOT = path.resolve(WEB, '..')
const DIST = path.join(WEB, 'dist')
const required = ['index.html', 'static', '_headers', '_redirects', 'assets/i18n']
for (const name of required) if (!fs.existsSync(path.join(DIST, name))) throw new Error('构建产物缺少 ' + name + '，请先运行 npm run build')
if (fs.existsSync(path.join(DIST, 'assets/img')) || fs.existsSync(path.join(DIST, 'assets/fonts'))) throw new Error('构建不应复制根静态素材，请检查 vite.config.ts')
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
fs.rmSync(path.join(ROOT, 'static'), { recursive: true, force: true })
fs.cpSync(path.join(DIST, 'static'), path.join(ROOT, 'static'), { recursive: true })
fs.copyFileSync(path.join(DIST, 'index.html'), path.join(ROOT, 'index.html'))
for (const name of ['_headers', '_redirects', 'robots.txt', 'sitemap.xml']) {
  if (fs.existsSync(path.join(DIST, name))) fs.copyFileSync(path.join(DIST, name), path.join(ROOT, name))
}
if (fs.existsSync(path.join(DIST, 'thanks'))) {
  fs.rmSync(path.join(ROOT, 'thanks'), { recursive: true, force: true })
  fs.cpSync(path.join(DIST, 'thanks'), path.join(ROOT, 'thanks'), { recursive: true })
}
// Pages Functions 与迁移随源码发布到仓库根，不含旧原生站接口。
fs.rmSync(path.join(ROOT, 'functions'), { recursive: true, force: true })
fs.cpSync(path.join(WEB, 'functions'), path.join(ROOT, 'functions'), { recursive: true })
fs.rmSync(path.join(ROOT, 'migrations'), { recursive: true, force: true })
fs.cpSync(path.join(WEB, 'migrations'), path.join(ROOT, 'migrations'), { recursive: true })
const i18nTarget = path.join(ROOT, 'assets/i18n')
fs.mkdirSync(i18nTarget, { recursive: true })
const i18nFiles = []
for (const name of fs.readdirSync(path.join(DIST, 'assets/i18n'))) {
  fs.copyFileSync(path.join(DIST, 'assets/i18n', name), path.join(i18nTarget, name))
  i18nFiles.push(name)
}
// 本机已编辑好的截图/头像同时随站点只读发布：/api/image 在 D1 未就绪时回退到这里。
const uploadDir = path.join(ROOT, 'assets/uploads')
fs.rmSync(uploadDir, { recursive: true, force: true })
fs.mkdirSync(uploadDir, { recursive: true })
const seedUploads = path.join(WEB, 'seed/uploads')
if (fs.existsSync(seedUploads)) for (const name of fs.readdirSync(seedUploads)) fs.copyFileSync(path.join(seedUploads, name), path.join(uploadDir, name))
const manifest = {
  schema: 1,
  builtAt: new Date().toISOString(),
  entry: /src="(\/static\/[^"]+\.js)"/.exec(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'))?.[1] || '',
  staticFiles: fs.readdirSync(path.join(ROOT, 'static')).sort(),
  i18nFiles: i18nFiles.sort(),
  indexSha256: sha(path.join(ROOT, 'index.html')),
  dataPolicy: 'D1 live edits are never written into this manifest or repository on publish.',
}
fs.writeFileSync(path.join(ROOT, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log('Published build to repository root: ' + manifest.entry + ' · static ' + manifest.staticFiles.length + ' files · i18n ' + i18nFiles.length + ' files')
console.log('No git commit/push and no Cloudflare deployment was performed by release:sync.')
