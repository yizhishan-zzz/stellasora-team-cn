import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dailyPick } from '../src/lib/daily.mjs'
const chars = JSON.parse(readFileSync(new URL('../../assets/data/characters.json', import.meta.url), 'utf8')).characters

test('旅人速览每日随机 7 人、同一天固定、北京时间凌晨 3 点切日', () => {
  const beforeCutoff = Date.parse('2026-12-27T18:59:00Z') // 北京 12-28 02:59，仍属 12-27 批次
  const prevNoon = Date.parse('2026-12-27T04:00:00Z')     // 北京 12-27 12:00
  const afterCutoff = Date.parse('2026-12-27T19:00:00Z')  // 北京 12-28 03:00，切到 12-28 批次
  const lateNight = Date.parse('2026-12-28T15:59:59Z')    // 北京 12-28 23:59:59，仍属 12-28
  const a = dailyPick(chars, 7, beforeCutoff)
  assert.equal(a.length, 7)
  assert.equal(new Set(a.map(c => c.id)).size, 7)
  assert.deepEqual(a.map(c => c.id), dailyPick(chars, 7, prevNoon).map(c => c.id))
  assert.deepEqual(dailyPick(chars, 7, afterCutoff).map(c => c.id), dailyPick(chars, 7, lateNight).map(c => c.id))
  assert.notDeepEqual(a.map(c => c.id), dailyPick(chars, 7, afterCutoff).map(c => c.id))
})

test('旅人速览包含全部异格，二者可在同一天同时出现', () => {
  assert.ok(chars.some(c => c.id === 'xiaohe') && chars.some(c => c.id === 'snowish-nazuna'))
  assert.ok(chars.some(c => c.id === 'lalu') && chars.some(c => c.id === 'lalusy'))
  const base = Date.parse('2026-12-27T19:00:00Z')
  let foundXiaohe = null, foundLalu = null
  for (let day = 0; day < 3650 && (!foundXiaohe || !foundLalu); day++) {
    const ids = dailyPick(chars, 7, base + day * 86400000).map(c => c.id)
    if (!foundXiaohe && ids.includes('xiaohe') && ids.includes('snowish-nazuna')) foundXiaohe = ids
    if (!foundLalu && ids.includes('lalu') && ids.includes('lalusy')) foundLalu = ids
  }
  assert.ok(foundXiaohe, '小禾/小禾（圣夜）应在某日同时入选')
  assert.ok(foundLalu, '菈露/菈露（圣夜）应在某日同时入选')
})
