import type { Character, DamageType, DataFiles, Team } from './types'
import { emblemConfigs } from './emblem'
import { createEngine } from './dps-engine.mjs'

export const DPS_FILES = ['characters', 'patterns', 'character-skills', 'character-stats', 'potential-levels', 'disc-skills', 'char-builds', 'emblems', 'char-emblems', 'dps-data', 'dps-scope', 'talent-scope', 'hit-schedule', 'note-effects', 'pot-extra'] as const
export type DpsData = Pick<DataFiles, typeof DPS_FILES[number]>
export const SKILL_KEYS = ['normal', 'main', 'support', 'ult'] as const
export type SkillKey = typeof SKILL_KEYS[number]
export interface DpsState {
  def: number
  res: number
  brk: boolean
  secLv: number[][]
  scenario: {
    enemyTier: string
    enemyHpPct: number
    enemyShield: boolean
    teamHpPct: number
    teamShield: string
    assumeTeamStatuses: boolean
    assumeSelfStates: boolean
  }
  chars: Record<string, { level: number; talent?: number; skills: Record<SkillKey, number>; emblemCfg: number; emblemLv?: string; cycle?: { ms: number; casts: number } }>
  pots: Record<string, number>[]
  main: string[]
  sub: string[]
}
export interface DpsRow {
  basicDps: number
  char: Character
  atk: number
  panelAtk: number
  hp: number
  isHpScale: boolean
  critRate: number
  critDmg: number
  talent: number
  talentLevels: number[]
  dps: number
  calibration: number
  parts: Record<DamageType, number>
  effRes: number
  erAmend: number
  defFactor: number
  perTypeRate: Record<DamageType, number>
  mods: {
    PEN: number; VUL: number; elementDmg: number; dmgMultiplier: number; critDmg: number; elementDmgTaken: number
    slotDmg: Record<DamageType, number>; skillIntensity: Record<DamageType, number>; slotDmgTaken: Record<DamageType, number>; slotCritDmg: Record<DamageType, number>
    byType: Partial<Record<DamageType, { slotDmg: number; elementDmg: number; skillIntensity: number; dmgMultiplier: number; slotDmgTaken: number; elementDmgTaken: number; VUL: number; PEN: number; critDmg: number; slotCritDmg: number; critRate: number; critExpectation: number }>>
  }
  panel: Record<'atk' | 'hp' | 'critRate' | 'critDmg', { base: number; totalPct: number; allFriendly?: number; squad?: number; minionPct?: number; final: number }>
  extraBreakdown: { pid: string; name: string; type: DamageType; rawRate: number; appliedRate: number; capped?: boolean; capRate?: number | null; capBasis?: string | null; basis?: string | null; confidence?: string | null; conditional?: boolean }[]
  talentLedger: { index: number; name: string; level?: number; enabled?: boolean; active: boolean; condition?: unknown; confidence?: string; buckets?: Record<string, number> }[]
}
export interface DpsHarmonyStatus { pid: string; mainIdx: number; travelerId: string | null; hk: 'h1' | 'h2'; autoLevel: number; manualLevel: number; level: number; maxLevel: number; active: boolean }
export interface DpsResult { dps: number; dmg60: number; dmg180: number; rows: DpsRow[]; defFactor: number; notes?: { kind: string; stat: string; value: number; target: string }[]; harmony?: DpsHarmonyStatus[] }
export const emblemsOf = (data: DpsData, id: string) => emblemConfigs(data['char-emblems'].emblems?.[id])

export function calculatorFor(data: DpsData) {
  return createEngine({
    characters: data.characters.characters, patterns: data.patterns.patterns,
    charSkills: data['character-skills'], charStats: data['character-stats'], potentialLevels: data['potential-levels'],
    discSkills: data['disc-skills'], charBuilds: data['char-builds'], emblems: data.emblems,
    charEmblems: data['char-emblems'], dpsData: data['dps-data'], potExtra: data['pot-extra'],
    dpsScope: data['dps-scope'], noteEffects: data['note-effects'], talentScope: data['talent-scope'], hitSchedule: data['hit-schedule'],
  })
}

const LS_KEY = 'ss_dps_v1'
function readAll(): Record<string, DpsState> {
  const saved = JSON.parse(localStorage.getItem(LS_KEY) ?? '{}')
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('本机 DPS 配置格式错误')
  return saved
}

export function initialState(calc: ReturnType<typeof calculatorFor>, team: Team) {
  try {
    const saved = readAll()[team.id]
    if (saved && ![saved.main, saved.sub, saved.pots].every(Array.isArray)) throw new Error('本机配队参数格式错误')
    return calc.mergedState(team, saved)
  } catch (error) {
    console.warn('无法读取本机配队参数，改用默认方案', { teamId: team.id, error })
    return calc.defaultsFor(team)
  }
}

export function saveState(id: string, state?: DpsState) {
  const all = readAll()
  if (state) all[id] = state
  else delete all[id]
  localStorage.setItem(LS_KEY, JSON.stringify(all))
}
