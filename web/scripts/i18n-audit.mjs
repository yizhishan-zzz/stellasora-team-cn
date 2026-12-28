import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve(import.meta.dirname, '../src')
const files = []
function walk(dir) { for (const name of fs.readdirSync(dir)) { const p = path.join(dir, name); const st = fs.statSync(p); if (st.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(name)) files.push(p) } }
walk(root)
const cjk = /[\u3400-\u9fff]/
const found = new Map()
function add(raw, kind, file, line) {
  if (typeof raw !== 'string' || !cjk.test(raw)) return
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (!clean) return
  const arr = found.get(clean) || []
  arr.push(path.relative(root, file) + ':' + line + ' ' + kind)
  found.set(clean, arr)
}
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8')
  let i = 0, line = 1
  const addAt = (v, kind, atLine) => add(v, kind, file, atLine)
  function advance(s) { for (const ch of s) if (ch === '\n') line++ }
  function skipLineComment() { while (i < text.length && text[i] !== '\n') i++; advance('\n'); i++ }
  function skipBlockComment() { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) { if (text[i] === '\n') line++; i++ } i += 2 }
  function readQuoted(q, kind = 'String') {
    const startLine = line; i++; let buf = ''
    while (i < text.length && text[i] !== q) {
      if (text[i] === '\\') { const nxt = text[i + 1]; if (nxt === '\n') line++; else buf += nxt ?? ''; i += 2; continue }
      if (text[i] === '\n') { line++; if (q !== '`') break }
      buf += text[i++]
    }
    if (text[i] === q) i++
    addAt(buf, kind, startLine)
  }
  let normal = ''
  function flushNormal() { if (normal.trim()) { for (const part of normal.split(/\n/)) addAt(part.replace(/^\s+|\s+$/g, ''), 'Raw/JSX', line) } normal = '' }
  // 逐行记录 raw normal 起始行较复杂：在换行处先 flush，保证行号对应当前行
  while (i < text.length) {
    const ch = text[i]
    if (ch === '/' && text[i + 1] === '/') { flushNormal(); skipLineComment(); continue }
    if (ch === '/' && text[i + 1] === '*') { flushNormal(); skipBlockComment(); continue }
    if (ch === "'" || ch === '"') { flushNormal(); readQuoted(ch); continue }
    if (ch === '`') { flushNormal(); readTemplate(); continue }
    if (ch === '\n') { flushNormal(); line++; i++; continue }
    if (ch === '<' || ch === '>' || ch === '{' || ch === '}' || ch === ';' || ch === '=') { flushNormal(); i++; continue }
    normal += ch; i++
  }
  flushNormal()
  function readTemplate() {
    const startLine = line; i++; let buf = ''
    while (i < text.length) {
      const c = text[i]
      if (c === '\\') { buf += text[i + 1] ?? ''; if (text[i + 1] === '\n') line++; i += 2; continue }
      if (c === '`') { i++; addAt(buf, 'Template', startLine); return }
      if (c === '$' && text[i + 1] === '{') {
        addAt(buf, 'TemplateChunk', startLine); buf = ''
        i += 2; let depth = 1
        while (i < text.length && depth > 0) {
          const d = text[i]
          if (d === "'" || d === '"') { readQuoted(d, 'ExprString'); continue }
          if (d === '`') { readTemplate(); continue }
          if (d === '/' && text[i + 1] === '/') { skipLineComment(); continue }
          if (d === '/' && text[i + 1] === '*') { skipBlockComment(); continue }
          if (d === '{') depth++
          else if (d === '}') depth--
          else if (d === '\n') line++
          i++
        }
        continue
      }
      if (c === '\n') line++
      buf += c; i++
    }
  }
}
const messages = JSON.parse(fs.readFileSync(path.join(root, 'lib/messages.json'), 'utf8')).messages
const missing = [...found.keys()].filter(k => !Object.hasOwn(messages, k) && !/[\r\n]/.test(k))
// 故意不入词典：语言自称/缩写、技能角标字形、首页姓名查表键、图片标记与正则源码。
const intentional = new Set(['中','日','简体中文','日本語','主','援','绝','奥','[图:',').split(/\\[图:([^\\]]+)\\]/)','薇洛(盛夏)','菈露(圣夜)','小禾(圣夜)','小禾','尘沙(源初)','乙叶'])
const unresolved = missing.filter(k => !intentional.has(k))
console.log('files', files.length, 'cjk literals', found.size, 'existing messages', Object.keys(messages).length, 'intentionalNonCatalog', missing.length - unresolved.length, 'missing', unresolved.length)
for (const k of unresolved.sort()) console.log('MISSING ' + JSON.stringify(k) + ' @ ' + found.get(k).slice(0, 3).join(' | '))
