export type ElementKey = 'water' | 'fire' | 'wind' | 'earth' | 'light' | 'dark'
export type RoleKey = 'vanguard' | 'balanced' | 'support'

export interface Potential {
  potId: number; name: string; flow: string; type: string; desc: string
  icon?: string; rarity?: 'core' | 'rare' | 'common'; corner?: string | null
}
export interface Character {
  id: string; sid: number; name: string; element: ElementKey; role: RoleKey; rarity: number
  portrait?: string; attackType?: string; affiliation?: string; potentials: Potential[]
}
export interface Harmony { name?: string; tpl?: string; params?: string[]; skillImg?: string; levels?: Record<string, number>[]; buffs?: string[] }
export interface Pattern {
  id: string; sid?: number; name: string; portrait?: string; rarity: number; element?: string
  funcs?: string[]; notes?: string[]; maxLevel?: number; harmony?: Harmony[]
  melody?: { name?: string; tpl?: string; params?: string[]; skillImg?: string; dupe?: number[]; buffs?: string[] }
}
export interface Team {
  id: string; name?: string; presetCode?: string; patternPresetCode?: string; harmonyLevels?: number[]; description?: string; sourceUrl?: string; date?: string; updatedAt?: string | number; isRecommended?: boolean
  tags?: { element?: string; style?: string; power?: string; scene?: string[] }
  chars?: (string | null)[]; mainPatterns?: (string | null)[]; mainBackup?: (string | null)[]
  subPatterns?: (string | null)[]; subBackup?: (string | null)[]
  pots?: Record<string, number | string[]>[]
}
export interface PotentialCfg {
  chars: Record<string, { mainCore: number[]; mainNormal: number[]; assistCore: number[]; assistNormal: number[]; common: number[] }>
  pots: Record<string, string>
}
export interface Skill { label: string; name: string; desc: string; params?: string[][]; icon?: string; cd?: string }
export interface UpdateEntry { id: string; title?: string; date?: string; body?: string; updatedAt?: string; images?: { id?: string; src: string; caption?: string }[] }
export interface ThanksEntry { id: string; name: string; intro: string; avatar: string }
export type EmblemEntry = string | { id: string; tier?: number; lv?: number; pot?: string }
export interface EmblemAttr { id: string; cn: string; group?: string; scheme?: string; values?: string[]; brackets?: string[] }
export interface Build { name?: string; desc?: string; skills?: Record<string, number> }

export const DAMAGE_TYPES = ['normal', 'skill', 'ult', 'mark', 'minion'] as const
export type DamageType = typeof DAMAGE_TYPES[number]
export interface DpsSummary {
  dps: number
  dmg60: number
  dmg180: number
  calibration: number
  members?: { id: string; dps: number; type: DamageType; share: number }[]
}

export interface DataFiles {
  characters: { characters: Character[] }
  patterns: { patterns: Pattern[] }
  'preset-teams': { teams: Team[]; updatedAt?: string; source?: string; initialized?: boolean }
  'potential-cfg': PotentialCfg
  'potential-levels': Record<string, Record<string, { params: string[][] }>>
  'character-skills': Record<string, Record<string, Skill>>
  'character-stats': Record<string, [number, number, number, number][]>
  'disc-skills': Record<string, { stat?: (string | number)[][]; supportNote?: Record<string, number>[]; statKeys?: string[]; dupeAtk?: number[] }>
  'dps-data': { chars?: Record<string, any>; patterns?: Record<string, any> }
  'team-dps-summary': { teams: Record<string, DpsSummary> }
  'dps-scope': { chars: Record<string, unknown> }
  'talent-scope': { chars: Record<string, unknown> }
  'hit-schedule': { chars: Record<string, unknown> }
  'pot-extra': { chars: Record<string, unknown> }
  'note-effects': { patterns: Record<string, unknown> }
  dict: Record<string, string>
  'char-meta': { chars?: Record<string, { strengthened?: boolean }> }
  'char-builds': { builds?: Record<string, Build[]> }
  emblems: { attrs?: EmblemAttr[] }
  'char-emblems': { emblems?: Record<string, unknown> }
  updates: { entries?: UpdateEntry[] }
  thanks: { entries?: ThanksEntry[]; updatedAt?: string }
}
