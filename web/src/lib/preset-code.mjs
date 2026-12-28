/**
 * 双预设码。
 * 无秘纹码：游戏原始 27 字节旅人/潜能位域，保持旧规则。
 * 有秘纹码：StellaDB potentialPack.js 的 packBuildData 官方布局：
 *   旧 27 字节 + 0xB7 + 六个大端 uint32 秘纹 SID（主1..3、辅1..3）
 *   + 音符目标条目数 u8 + N × (大端 uint32 官方音符物品 ID + u8 目标数量)。
 * 官方码不直接存协奏等级；等级由目标音符数量与主位秘纹的 requirements 比较得出。
 * 因此这里按管理员指定的六位目标等级求解一组最小音符目标数量，再编码成正常码。
 */
export const DEFAULT_HARMONY_LEVELS = Object.freeze([3, 3, 3, 2, 2, 2])
export const HARMONY_SLOTS = Object.freeze([
  Object.freeze({ mainIndex: 0, hk: 'h1' }), Object.freeze({ mainIndex: 1, hk: 'h1' }), Object.freeze({ mainIndex: 2, hk: 'h1' }),
  Object.freeze({ mainIndex: 0, hk: 'h2' }), Object.freeze({ mainIndex: 1, hk: 'h2' }), Object.freeze({ mainIndex: 2, hk: 'h2' }),
])
const MARK_PATTERN = 0xb7
/** 官方音符物品 ID（ss-data/EN/bin/SubNoteSkill.json）与站内简短键的映射。 */
const NOTE_KEYS = Object.freeze([
  [90011, 'power', 'Melody of Pummel'], [90012, 'luck', 'Melody of Luck'], [90013, 'burst', 'Melody of Burst'],
  [90014, 'stamina', 'Melody of Stamina'], [90015, 'focus', 'Melody of Focus'], [90016, 'technique', 'Melody of Skill'],
  [90017, 'ultimate', 'Melody of Ultimate'], [90018, 'water', 'Melody of Aqua'], [90019, 'fire', 'Melody of Ignis'],
  [90020, 'wind', 'Melody of Ventus'], [90021, 'earth', 'Melody of Terra'], [90022, 'light', 'Melody of Lux'], [90023, 'dark', 'Melody of Umbra'],
])
const NOTE_ID_BY_NAME = new Map()
for (const [id, ...names] of NOTE_KEYS) for (const name of names) NOTE_ID_BY_NAME.set(name, id)

export function normalizeHarmonyLevels(input) {
  const src = Array.isArray(input) ? input : []
  return HARMONY_SLOTS.map((_, i) => {
    const raw = src[i]
    if (raw === null || raw === undefined || raw === '') return DEFAULT_HARMONY_LEVELS[i]
    const n = Math.floor(Number(raw))
    return Number.isFinite(n) ? Math.max(1, Math.min(5, n)) : DEFAULT_HARMONY_LEVELS[i]
  })
}

function cleanBase64(code) {
  let s = String(code || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '')
  while (s.length % 4) s += '='
  return s
}
function bytesOf(code) {
  try { const raw = atob(cleanBase64(code)); return Uint8Array.from(raw, ch => ch.charCodeAt(0)) } catch { return null }
}
function base64Of(bytes, padded = false) {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  const encoded = btoa(s)
  return padded ? encoded : encoded.replace(/=+$/, '')
}
function writeU32BE(out, value) {
  const v = Number(value) >>> 0
  out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255)
}
function readU32BE(a, off) { return (((a[off] << 24) >>> 0) + (a[off + 1] << 16) + (a[off + 2] << 8) + a[off + 3]) >>> 0 }

/** 无秘纹码：只取游戏原始前 27 字节，既有字符串不变。 */
export function plainPresetCode(code) {
  const raw = bytesOf(code)
  if (!raw || raw.length < 27) return String(code || '').trim()
  return base64Of(raw.length === 27 ? raw : raw.slice(0, 27))
}

/** 把站内简写/官方名统一成官方音符 ID。 */
export function noteItemId(key) {
  if (typeof key === 'number') return Number.isFinite(key) ? key : null
  if (/^\d+$/.test(String(key))) return Number(key)
  return NOTE_ID_BY_NAME.get(key) ?? null
}

/** 与 StellaDB og/build/[...id].js 的 harmonySkillLevel / harmonyLevels 相同口径。 */
export function evaluateHarmonyLevels(mainPatterns, notes) {
  const targets = mainPatterns || []
  return [0, 1].flatMap(hidx => [0, 1, 2].map(mainIndex => {
    const levels = targets[mainIndex]?.harmony?.[hidx]?.levels
    if (!Array.isArray(levels) || !levels.length) return 0
    for (let i = levels.length - 1; i >= 0; i--) {
      const req = levels[i] || {}
      let reached = true
      for (const [key, count] of Object.entries(req)) {
        const id = noteItemId(key)
        if (id === null || (Number(notes?.[id]) || 0) < Number(count)) { reached = false; break }
      }
      if (reached) return i + 1
    }
    return 0
  }))
}

/**
 * 给定三张主位秘纹与六位目标等级（h1主1/2/3，h2主1/2/3），求最小音符目标。
 * 每项达到目标等级需满足其 requirements[t-1]；全部约束取逐音符最大值后，
 * 再按官方口径反算实际等级。若相互耦合导致某位超过目标，则判定这六位无法同时精确达到。
 */
export function solveHarmonyNotes(mainIds, patterns, harmonyLevels) {
  const byId = new Map((patterns || []).map(p => [p.id, p]))
  const resolved = [0, 1, 2].map(i => byId.get(mainIds?.[i] ?? ''))
  if (resolved.some(p => !p || p.sid == null)) return { ok: false, reason: 'incomplete-patterns' }
  const target = normalizeHarmonyLevels(harmonyLevels)
  const bounds = new Map()
  for (let slotIndex = 0; slotIndex < HARMONY_SLOTS.length; slotIndex++) {
    const slot = HARMONY_SLOTS[slotIndex]
    const skill = resolved[slot.mainIndex]?.harmony?.[slot.hk === 'h1' ? 0 : 1]
    const req = skill?.levels?.[target[slotIndex] - 1]
    if (!req || !Object.keys(req).length) return { ok: false, reason: 'missing-harmony-table', mainIndex: slot.mainIndex, hk: slot.hk }
    for (const [key, count] of Object.entries(req)) {
      const id = noteItemId(key)
      if (id === null) return { ok: false, reason: 'unknown-note', key }
      bounds.set(id, Math.max(bounds.get(id) ?? 0, Number(count)))
    }
  }
  const notes = {}
  for (const id of [...bounds.keys()].sort((a, b) => a - b)) notes[id] = bounds.get(id)
  const actual = evaluateHarmonyLevels(resolved, notes)
  const exact = actual.length === target.length && actual.every((lv, i) => lv === target[i])
  return exact ? { ok: true, notes, target, actual } : { ok: false, reason: 'conflict', notes, target, actual }
}

/**
 * 生成正常游戏格式的“有秘纹预设码”（标准 Base64，保留 = 填充）。
 * 音符目标段按官方打包器排序；不伪造等级字节。无法达到指定六位时返回空串。
 */
export function packPatternPresetCode(plainCode, mainIds, subIds, patterns, harmonyLevels) {
  const base = bytesOf(plainPresetCode(plainCode))
  if (!base || base.length !== 27) return ''
  const byId = new Map((patterns || []).map(p => [p.id, p]))
  const main = [0, 1, 2].map(i => byId.get(mainIds?.[i] ?? '')), sub = [0, 1, 2].map(i => byId.get(subIds?.[i] ?? ''))
  if ([...main, ...sub].some(p => !p || !Number.isFinite(Number(p.sid)) || Number(p.sid) <= 0)) return ''
  const solution = solveHarmonyNotes(mainIds, patterns, harmonyLevels)
  if (!solution.ok) return ''
  const out = Array.from(base)
  out.push(MARK_PATTERN)
  for (const p of main) writeU32BE(out, p.sid)
  for (const p of sub) writeU32BE(out, p.sid)
  const entries = Object.entries(solution.notes).map(([id, count]) => [Number(id), Math.max(1, Math.min(255, count | 0))]).sort((a, b) => a[0] - b[0])
  if (entries.length > 16) return ''
  out.push(entries.length)
  for (const [id, count] of entries) { writeU32BE(out, id); out.push(count) }
  return base64Of(out, true)
}

/** 解正常官方码：返回旧码、六张秘纹 SID、音符目标（以及可选的心标段存在性）。 */
export function unpackPatternPresetCode(code) {
  const raw = bytesOf(code)
  if (!raw || raw.length < 53) return null
  const plain = base64Of(raw.slice(0, 27))
  if (raw[27] !== MARK_PATTERN) return { plainCode: plain, mainIds: [], subIds: [], notes: {}, hasHeartSection: false, officialPatternSection: false }
  const mainIds = [0, 1, 2].map(i => readU32BE(raw, 28 + i * 4)), subIds = [0, 1, 2].map(i => readU32BE(raw, 40 + i * 4))
  const notes = {}
  const count = raw[52]
  let off = 53
  if (count <= 16 && off + count * 5 <= raw.length) {
    for (let i = 0; i < count; i++, off += 5) notes[readU32BE(raw, off)] = raw[off + 4]
  }
  return { plainCode: plain, mainIds, subIds, notes, hasHeartSection: raw.length > off && raw[off] === 0xc5, officialPatternSection: true }
}
