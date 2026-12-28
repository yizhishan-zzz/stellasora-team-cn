import fs from 'node:fs'
import path from 'node:path'
const PROJECT = path.resolve(import.meta.dirname, '..')
const target = path.join(PROJECT, 'src/lib/messages.json')
const doc = JSON.parse(fs.readFileSync(target, 'utf8'))
// 清理旧字典里因编码损坏的 ???? 键。
let removed = 0
for (const key of Object.keys(doc.messages)) {
  const val = doc.messages[key]
  if (/^\?+$/.test(key) || !Array.isArray(val) || val.some(v => /^\?+$/.test(v))) { delete doc.messages[key]; removed++ }
}
const dir = path.join(import.meta.dirname, 'i18n-parts')
let added = 0, replaced = 0
for (const name of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const part = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
  for (const [key, value] of Object.entries(part)) {
    if (!Array.isArray(value) || value.length !== 2 || value.some(v => typeof v !== 'string' || !v.trim())) throw new Error('invalid translation: ' + key)
    if (!Object.hasOwn(doc.messages, key)) added++
    else replaced++
    doc.messages[key] = value
  }
}
fs.writeFileSync(target, JSON.stringify(doc, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ removedCorrupt: removed, added, replaced, total: Object.keys(doc.messages).length }))
