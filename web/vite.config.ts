import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'
import { createLocalApi } from './scripts/local-api.mjs'

// web/ 是 React 源码；项目根是线上静态站。开发服务器直接读取根的 assets/，
// 管理写入只落 web/data（SQLite + JSON 覆盖层），不会改线上静态数据。
const ROOT = path.resolve(import.meta.dirname, '..')
const I18N = path.join(ROOT, 'assets/i18n')
const LOCAL_DATA = path.join(import.meta.dirname, 'data')
const MIME: Record<string, string> = {
  '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
}
const PRIVATE = /(^|[\\/])(_backup|_original|_source)([\\/]|$)/
function translations(lang: string) {
  const source = JSON.parse(fs.readFileSync(path.join(I18N, lang + '.json'), 'utf8'))
  return (['names', 'texts'] as const).map(part => {
    const entries = source[part]
    if (!entries || typeof entries !== 'object' || Array.isArray(entries) || !Object.values(entries).every(v => typeof v === 'string')) throw new Error('翻译数据无效：' + lang + '.' + part)
    return { fileName: 'assets/i18n/' + lang + '.' + part + '.json', source: JSON.stringify(entries) }
  })
}
function productionPlugins(): Plugin {
  return {
    name: 'stellasora-production-assets',
    configureServer(server) {
      server.middlewares.use(createLocalApi({ projectRoot: import.meta.dirname, sharedRoot: ROOT }).middleware)
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url || '').split('?')[0])
        if (url === '/assets/data/auth.json') {
          const local = path.join(import.meta.dirname, '.admin-auth.local')
          if (fs.existsSync(local)) {
            res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', MIME['.json']); res.end(fs.readFileSync(local)); return
          }
        }
        const overlay = /^\/assets\/data\/([a-z0-9-]+)\.json$/.exec(url)
        if (overlay) {
          const file = path.join(LOCAL_DATA, overlay[1] + '.json')
          if (fs.existsSync(file)) { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', MIME['.json']); res.end(fs.readFileSync(file)); return }
        }
        const match = /^\/assets\/i18n\/(en|ja)\.(names|texts)\.json$/.exec(url)
        if (match) { const part = translations(match[1]).find(x => '/' + x.fileName === url)!; res.setHeader('Content-Type', MIME['.json']); res.end(part.source); return }
        const file = path.join(ROOT, url)
        if (PRIVATE.test(url) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next()
        res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream')
        fs.createReadStream(file).pipe(res)
      })
    },
    generateBundle() {
      // 只产出运行时需要的翻译分片；图片、字体、数据与线上根 assets 共用一份，不重复打包。
      for (const lang of ['en', 'ja']) for (const file of translations(lang)) this.emitFile({ type: 'asset', fileName: file.fileName, source: file.source })
    },
  }
}
export default defineConfig({
  plugins: [react(), tailwindcss(), productionPlugins()],
  // 每次构建生成独立缓存版本；只用于静态语言包的 URL，不参与业务逻辑。
  define: { __SS_BUILD__: JSON.stringify(Date.now().toString(36)) },
  build: { assetsDir: 'static', outDir: 'dist', emptyOutDir: true, cssCodeSplit: false, modulePreload: { polyfill: false } },
})
