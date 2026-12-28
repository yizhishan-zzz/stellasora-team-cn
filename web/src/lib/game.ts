import { param, t } from './i18n'
import type { Character, ElementKey, Pattern, Potential, PotentialCfg, RoleKey, Team } from './types'
import { dailyPick } from './daily.mjs'
import { DEFAULT_HARMONY_LEVELS, HARMONY_SLOTS, evaluateHarmonyLevels, normalizeHarmonyLevels, packPatternPresetCode, plainPresetCode, solveHarmonyNotes, unpackPatternPresetCode } from './preset-code.mjs'
export { dailyPick, DEFAULT_HARMONY_LEVELS, HARMONY_SLOTS, evaluateHarmonyLevels, normalizeHarmonyLevels, packPatternPresetCode, plainPresetCode, solveHarmonyNotes, unpackPatternPresetCode }

export const ELEMENTS: Record<ElementKey, { name: string; color: string }> = {
  water: { name: '水', color: '#2b8ae6' }, fire: { name: '火', color: '#e5533a' }, wind: { name: '风', color: '#2f9e58' },
  earth: { name: '土', color: '#b0761f' }, light: { name: '光', color: '#c69a00' }, dark: { name: '暗', color: '#8a55d6' },
}
export const ELEMENT_KEYS = Object.keys(ELEMENTS) as ElementKey[]
export const elementKeyOf = (cn?: string) => ELEMENT_KEYS.find(k => ELEMENTS[k].name === cn)
export const ROLES: Record<RoleKey, string> = { vanguard: '先锋', balanced: '均衡', support: '辅助' }
export const NOTES: Record<string, string> = {
  focus: '专注之音', stamina: '体力之音', light: '光之音', earth: '地之音', luck: '幸运之音', power: '强攻之音',
  technique: '技巧之音', dark: '暗之音', burst: '暴发之音', water: '水之音', fire: '火之音', ultimate: '绝招之音', wind: '风之音',
}
const NOTE_BY_EN: Record<string, string> = {
  Focus: 'focus', Stamina: 'stamina', Lux: 'light', Terra: 'earth', Luck: 'luck', Pummel: 'power', Skill: 'technique',
  Umbra: 'dark', Burst: 'burst', Aqua: 'water', Ignis: 'fire', Ultimate: 'ultimate', Ventus: 'wind',
}
export const noteKey = (name: string) => NOTE_BY_EN[/^Melody of ([A-Za-z]+)$/.exec(name.trim())?.[1] ?? ''] ?? name

export const STYLES = ['普攻流', '技伤流', '绝招流', '印记流', '仆从流', '混伤流']
export const POWERS = ['力大砖飞，跨属执法', '环境优解，对策使用', '中规中矩，常规配队', '未来可期，静静等待', '数值过低，时代淘汰', '娱乐配队，仅供参考']

const powerLabels: Record<string, string> = {
  '力大砖飞，跨属执法': '跨属强队',
  '环境优解，对策使用': '环境优选',
  '中规中矩，常规配队': '常用',
  '未来可期，静静等待': '潜力',
  '数值过低，时代淘汰': '偏弱',
  '娱乐配队，仅供参考': '娱乐',
}

export function powerLabel(power: string) {
  return powerLabels[power] ?? power
}

export const SCENES = ['单体环境', '群体环境', '新手向']
const LEGACY_POWER: Record<string, number> = { T0: 0, 'T0.5': 0, T1: 1, 'T1.5': 1, T2: 2, 'T2.5': 2, T3: 4 }
export function normPower(v?: string) {
  const s = String(v ?? '').trim()
  return POWERS.includes(s) ? s : POWERS[LEGACY_POWER[s.toUpperCase()]] ?? ''
}
export const powerRank = (v?: string) => {
  const i = POWERS.indexOf(normPower(v))
  return i < 0 ? POWERS.length : i
}
export const scenesOf = (team: Team) => (team.tags?.scene ?? []).filter(s => SCENES.includes(s))

export function teamDate(team: { date?: string }) {
  const m = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/.exec(String(team.date ?? '').trim())
  return m ? `${m[1]}/${m[2].padStart(2, '0')}/${m[3].padStart(2, '0')}` : '2026/09/25'
}
function timeOf(team: Team) {
  if (team.date) return Date.parse(teamDate(team)) || 0
  return typeof team.updatedAt === 'number' ? team.updatedAt : Date.parse(team.updatedAt ?? '') || 0
}
/** 配队列表默认排序：强度 → 日期（新的在前）→ 元素 */
export function sortTeams(list: Team[]) {
  const el = (x: Team) => {
    const k = elementKeyOf(x.tags?.element)
    return k ? ELEMENT_KEYS.indexOf(k) : 9
  }
  return [...list].sort((a, b) => powerRank(a.tags?.power) - powerRank(b.tags?.power) || timeOf(b) - timeOf(a) || el(a) - el(b))
}

export const isCore = (p?: Potential) => !!p && (p.type === '核心潜能' || !!p.flow?.includes('核心'))
export const potMax = (p: Potential) => (isCore(p) ? 13 : 9)
export const potRarity = (p?: Potential) => p?.rarity ?? (isCore(p) ? 'core' : p?.type === '彩潜能' ? 'rare' : 'common')

/** 队伍潜能有两种存法：{名称: 等级} 或旧的 {分组: [名称]} */
export function normPots(sel: Record<string, number | string[]> | undefined, char?: Character) {
  const out: Record<string, number> = {}
  if (!sel || !char) return out
  for (const [k, v] of Object.entries(sel)) {
    if (typeof v === 'number') out[k] = v
    else if (Array.isArray(v)) {
      for (const name of v) {
        const p = char.potentials.find(x => x.name === name)
        if (p) out[name] = p.flow?.includes('核心') ? 1 : 6
      }
    }
  }
  return out
}
export const potTotal = (team: Team) =>
  (team.pots ?? []).reduce((s, p) => s + Object.values(p ?? {}).reduce<number>((a, v) => a + (typeof v === 'number' ? v : 0), 0), 0)

// ===== 预设码：位布局必须与游戏一致（3×32 位旅人编号 + 核心 1 位 + 普通 3 位 + 通用 3 位） =====
export function packPreset(team: Team, chars: Character[], cfg: PotentialCfg) {
  const bits: number[] = []
  const write = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1) }
  const entries = [0, 1, 2].map(i => {
    const ch = chars.find(c => c.id === team.chars?.[i])
    const sel: Record<number, number> = {}
    for (const [name, lv] of Object.entries(team.pots?.[i] ?? {})) {
      const p = ch?.potentials.find(x => x.name === name)
      if (p) sel[p.potId] = lv as number
    }
    return { id: ch?.sid ?? 0, sel }
  })
  if (entries.every(e => !e.id)) return ''
  entries.forEach(e => write(e.id >>> 0, 32))
  entries.forEach((e, k) => {
    const c = cfg.chars[String(e.id)]
    if (!c) return
    for (const id of k === 0 ? c.mainCore : c.assistCore) write(e.sel[id] != null ? 1 : 0, 1)
    for (const id of [...(k === 0 ? c.mainNormal : c.assistNormal), ...c.common]) {
      write(e.sel[id] != null ? Math.min(7, Math.floor(e.sel[id]) || 1) : 0, 3)
    }
  })
  let s = ''
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] || 0)
    s += String.fromCharCode(b)
  }
  return btoa(s)
}

/** 与 packPreset 使用相同的位序，游戏附带的后续数据不参与编队。 */
export function unpackPreset(input: string, chars: Character[], cfg: PotentialCfg) {
  const code = input.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(code)) return null
  let raw: string
  try { raw = atob(code) } catch (error) {
    if (error instanceof DOMException && error.name === 'InvalidCharacterError') return null
    throw error
  }
  if (raw.length < 12) return null
  let offset = 0
  function read(width: number) {
    let value = 0
    for (let i = 0; i < width; i++, offset++) {
      value = value * 2 + ((raw.charCodeAt(offset >> 3) >> (7 - offset % 8)) & 1)
    }
    return value
  }
  const ids = [read(32), read(32), read(32)]
  if (new Set(ids).size !== 3) return null
  const members: Character[] = []
  const pots: Record<string, number>[] = []
  for (const [i, sid] of ids.entries()) {
    const member = chars.find(c => c.sid === sid)
    const spec = cfg.chars[sid]
    if (!member || !spec) return null
    const core = i ? spec.assistCore : spec.mainCore
    const normal = i ? spec.assistNormal : spec.mainNormal
    const levels: Record<string, number> = {}
    for (const id of [...core, ...normal, ...spec.common]) {
      const level = read(core.includes(id) ? 1 : 3)
      if (offset > raw.length * 8 || level > 6) return null
      if (!level) continue
      const pot = member.potentials.find(p => p.potId === id)
      if (!pot) return null
      levels[pot.name] = level
    }
    members.push(member)
    pots.push(levels)
  }
  return { chars: members.map(c => c.id), pots, element: ELEMENTS[members[0].element].name }
}

/** 只保留旅人 + 潜能部分（前 27 字节） */
export function trimPreset(code: string) {
  try {
    const s = code.replace(/\s+/g, '')
    let b64 = s.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '')
    while (b64.length % 4) b64 += '='
    const raw = atob(b64)
    return raw.length <= 27 ? s : btoa(raw.slice(0, 27))
  } catch {
    return code
  }
}
export const presetOf = (team: Team, chars: Character[], cfg?: PotentialCfg) => {
  const code = team.presetCode?.trim() || (cfg ? packPreset(team, chars, cfg) : '')
  return code ? trimPreset(code) : ''
}

/** 有秘纹预设码：旅人/潜能沿用无秘纹码，再附加六张秘纹 SID 和六位协奏等级（默认 333222）。 */
export const patternPresetOf = (team: Team, chars: Character[], cfg: PotentialCfg | undefined, patterns: Pattern[]) => {
  const plain = presetOf(team, chars, cfg)
  if (!plain) return ''
  return team.patternPresetCode?.trim() || packPatternPresetCode(plain, team.mainPatterns ?? [], team.subPatterns ?? [], patterns, team.harmonyLevels)
}
/** 管理员编辑时实时计算，不读取旧缓存字符串。 */
export const generatedPatternPreset = (team: Team, chars: Character[], cfg: PotentialCfg | undefined, patterns: Pattern[]) => {
  const plain = presetOf(team, chars, cfg)
  return plain ? packPatternPresetCode(plain, team.mainPatterns ?? [], team.subPatterns ?? [], patterns, team.harmonyLevels) : ''
}

let dictKeys: string[] | null = null
/** 数据里的英文标签 → 中文（词组优先，单词兜底） */
export function translateTerm(value: unknown, dict: Record<string, string>) {
  const text = String(value ?? '').trim()
  const local = text ? param(text) : null
  if (local != null) return local
  if (!text || dict[text]) return dict[text] ?? text
  if (!/[A-Za-z]/.test(text)) return text
  dictKeys ??= Object.keys(dict).sort((a, b) => b.length - a.length)
  let out = text
  for (const k of dictKeys) if (k.length >= 4 && out.includes(k)) out = out.split(k).join(dict[k])
  return out.replace(/[A-Za-z][A-Za-z']*/g, w => (Object.hasOwn(dict, w) ? dict[w] : w))
}

export const elementLabel = (k?: string) => (k && k in ELEMENTS ? t(ELEMENTS[k as ElementKey].name) : t('无'))

// ===== 旅人基础面板：character-stats.json 含 8 个突破快照（重复 Level 10..80）=====
export type StatRow = [number, number, number, number]
export interface AscensionGain { level: number; hp: number; atk: number; def: number }

/** 与线上 DPS 引擎同口径：取 Level <= 目标等级的最后一行（重复等级后者为突破后数值）。 */
export function characterStatsAt(rows: StatRow[] | undefined, level = 90): StatRow | undefined {
  let best: StatRow | undefined
  for (const row of rows ?? []) if (row && row[0] <= level) best = row
  return best ?? rows?.[rows.length - 1]
}

/** 8 次突破分别增加的 HP/ATK/DEF：相邻同 Level 行中「突破后 - 突破前」。 */
export function ascensionGains(rows: StatRow[] | undefined): AscensionGain[] {
  const list = rows ?? []
  const out: AscensionGain[] = []
  for (let i = 1; i < list.length; i++) {
    if (list[i][0] === list[i - 1][0]) out.push({ level: list[i][0], hp: list[i][1] - list[i - 1][1], atk: list[i][2] - list[i - 1][2], def: list[i][3] - list[i - 1][3] })
  }
  return out
}

export function sumAscensionGains(gains: AscensionGain[]) {
  return gains.reduce((sum, g) => ({ hp: sum.hp + g.hp, atk: sum.atk + g.atk, def: sum.def + g.def }), { hp: 0, atk: 0, def: 0 })
}
