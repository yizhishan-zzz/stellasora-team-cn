import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEFAULT_HARMONY_LEVELS, HARMONY_SLOTS, evaluateHarmonyLevels, normalizeHarmonyLevels, packPatternPresetCode, plainPresetCode, solveHarmonyNotes, unpackPatternPresetCode } from '../src/lib/preset-code.mjs'

const shared = new URL('../../assets/data/', import.meta.url)
const read = name => JSON.parse(readFileSync(new URL(name + '.json', shared), 'utf8'))
const teams = read('preset-teams').teams
const patterns = read('patterns').patterns
const sample = teams.find(t => t.id === 't_mu104g5htvjx')
const rawOf = code => Buffer.from(code, 'base64')
const officialSample = 'AAAApgAAAIkAAAB7zbAjAAbDiAMMAKGGwAwAtwADRDgAA0P/AANEHgADRAgAA0Q5AAND9QQAAV+bLQABX5wtAAFfnS0AAV+kLcUIAAgAAA=='

test('正常官方样例（用户提供）可完整解码：79 字节、6 秘纹、4 条音符目标、心标段', () => {
  const decoded = unpackPatternPresetCode(officialSample)
  assert.deepEqual(decoded, {
    plainCode: 'AAAApgAAAIkAAAB7zbAjAAbDiAMMAKGGwAwA',
    mainIds: [214072, 214015, 214046], subIds: [214024, 214073, 214005],
    notes: { 90011: 45, 90012: 45, 90013: 45, 90020: 45 }, hasHeartSection: true, officialPatternSection: true,
  })
  assert.equal(rawOf(officialSample).length, 79)
  assert.ok(officialSample.endsWith('=='), '标准 Base64 保留填充')
  const main = decoded.mainIds.map(sid => patterns.find(p => p.sid === sid))
  assert.deepEqual(evaluateHarmonyLevels(main, decoded.notes), [3, 3, 0, 3, 3, 0], '官方按音符目标反算协奏等级，码里没有独立等级字节')
})

test('第一份样例：花玲单c 有秘纹码采用 StellaDB packBuildData 官方布局并能反算出 333222', () => {
  const plain = plainPresetCode(sample.presetCode)
  const full = packPatternPresetCode(sample.presetCode, sample.mainPatterns, sample.subPatterns, patterns)
  assert.equal(plain, 'AAAAnQAAAJEAAACOzDAbADAwBhsAAGxA2Aww')
  assert.equal(full, 'AAAAnQAAAJEAAACOzDAbADAwBhsAAGxA2AwwtwADRB0AA0QpAAND9gADQ/4AA0P5AANEAwUAAV+bKAABX5weAAFfoCgAAV+hKAABX6co')
  assert.equal(full.length % 4, 0, '正常标准 Base64 长度')
  assert.equal(full.length, 104)
  assert.equal(full.includes('MzMyMjI'), false, '不再伪造 ASCII 等级尾段')
  const raw = rawOf(full)
  assert.equal(raw.length, 78)
  assert.deepEqual([...raw.subarray(0, 27)], [...rawOf(plain)], '前27字节旧码原样保留')
  assert.equal(raw[27], 0xb7)
  assert.deepEqual([0, 1, 2].map(i => raw.readUInt32BE(28 + i * 4)), [214045, 214057, 214006])
  assert.deepEqual([0, 1, 2].map(i => raw.readUInt32BE(40 + i * 4)), [214014, 214009, 214019])
  assert.equal(raw[52], 5, '5 条目标音符')
  const entries = Array.from({ length: raw[52] }, (_, i) => [raw.readUInt32BE(53 + i * 5), raw[53 + i * 5 + 4]])
  assert.deepEqual(entries, [[90011, 40], [90012, 30], [90016, 40], [90017, 40], [90023, 40]])
  const decoded = unpackPatternPresetCode(full)
  assert.deepEqual(decoded.notes, { 90011: 40, 90012: 30, 90016: 40, 90017: 40, 90023: 40 })
  assert.equal(decoded.hasHeartSection, false)
  const main = decoded.mainIds.map(sid => patterns.find(p => p.sid === sid))
  assert.deepEqual(evaluateHarmonyLevels(main, decoded.notes), [3, 3, 3, 2, 2, 2])
})

test('六个目标等级顺序固定，换算为最小官方音符目标并可逐位验证', () => {
  assert.deepEqual(HARMONY_SLOTS.map(s => s.mainIndex + ':' + s.hk), ['0:h1', '1:h1', '2:h1', '0:h2', '1:h2', '2:h2'])
  assert.deepEqual([...DEFAULT_HARMONY_LEVELS], [3, 3, 3, 2, 2, 2])
  const solved = solveHarmonyNotes(sample.mainPatterns, patterns, DEFAULT_HARMONY_LEVELS)
  assert.equal(solved.ok, true)
  assert.deepEqual(solved.notes, { 90011: 40, 90012: 30, 90016: 40, 90017: 40, 90023: 40 })
  assert.deepEqual(solved.actual, [3, 3, 3, 2, 2, 2])
  const target = [2, 2, 2, 1, 1, 1]
  const custom = solveHarmonyNotes(sample.mainPatterns, patterns, target)
  assert.equal(custom.ok, true)
  assert.deepEqual(custom.notes, { 90011: 25, 90012: 15, 90016: 25, 90017: 25, 90023: 25 })
  assert.deepEqual(custom.actual, target)
  const customCode = packPatternPresetCode(sample.presetCode, sample.mainPatterns, sample.subPatterns, patterns, target)
  assert.equal(customCode.length % 4, 0)
  assert.notEqual(customCode, packPatternPresetCode(sample.presetCode, sample.mainPatterns, sample.subPatterns, patterns))
  assert.deepEqual(normalizeHarmonyLevels([9, 0, null, '3', undefined, 2]), [5, 1, 3, 3, 2, 2], '越界夹到 1–5，缺失使用该位置默认位')
  assert.deepEqual(normalizeHarmonyLevels([]), [3, 3, 3, 2, 2, 2])
})

test('耦合冲突与缺协奏数据时不出码；全部65队旧码不变，56队可生成官方有秘纹码', () => {
  const impossible = solveHarmonyNotes(sample.mainPatterns, patterns, [1, 4, 2, 5, 3, 1])
  assert.equal(impossible.ok, false)
  assert.equal(impossible.reason, 'conflict')
  assert.notDeepEqual(impossible.actual, [1, 4, 2, 5, 3, 1])
  assert.equal(packPatternPresetCode(sample.presetCode, sample.mainPatterns, sample.subPatterns, patterns, [1, 4, 2, 5, 3, 1]), '', '不能悄悄生成实际等级不同的码')
  const threeStar = teams.find(t => t.name === '新手向-雾语科洛妮丝双c')
  assert.equal(solveHarmonyNotes(threeStar.mainPatterns, patterns).reason, 'missing-harmony-table', '三星秘纹没有协奏效果')
  let complete = 0
  const unavailable = []
  for (const team of teams) {
    const plain = plainPresetCode(team.presetCode)
    assert.equal(rawOf(plain).length, 27, team.name)
    assert.equal(plain, team.presetCode.replace(/\s+/g, ''), team.name + ' 旧无秘纹码不变')
    const full = packPatternPresetCode(plain, team.mainPatterns, team.subPatterns, patterns)
    if (!full) { unavailable.push(team.name); continue }
    complete++
    const raw = rawOf(full)
    assert.equal(full.length % 4, 0, '标准 Base64 长度应为 4 的倍数')
    assert.equal(raw.length, 53 + raw[52] * 5, '无心标时：53 + N×5 字节')
    assert.equal(full, raw.toString('base64'), '保留标准 Base64 填充（必须时）')
    assert.equal(raw[27], 0xb7)
    assert.deepEqual([...raw.subarray(0, 27)], [...rawOf(plain)])
    assert.ok(raw.readUInt32BE(28) > 0 && raw.readUInt32BE(48) > 0 && raw[52] > 0 && raw[52] <= 16)
    const decoded = unpackPatternPresetCode(full)
    assert.deepEqual(Object.entries(decoded.notes).map(([id, count]) => [+id, +count]), Array.from({ length: raw[52] }, (_, i) => [raw.readUInt32BE(53 + i * 5), raw[53 + i * 5 + 4]]).sort((a, b) => a[0] - b[0]))
    const main = decoded.mainIds.map(sid => patterns.find(p => p.sid === sid))
    assert.deepEqual(evaluateHarmonyLevels(main, decoded.notes), [3, 3, 3, 2, 2, 2], team.name)
  }
  assert.equal(complete, 56)
  assert.equal(unavailable.length, 9)
  for (const name of ['新手向-苍兰后台c', '新手向-琥珀技伤流', '新手向-花原技伤', '新手向-格芮主控群技伤', '新手向-密涅瓦主控砸砸砸', '新手向-雾语科洛妮丝双c', '优叶混伤（待开发）', '艾蕾无薇洛多娜印记（新手向）', '艾蕾无薇洛多娜技伤（新手向）']) assert.ok(unavailable.includes(name), name)
})
