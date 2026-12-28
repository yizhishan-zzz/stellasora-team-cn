import type { Character, EmblemAttr, EmblemEntry } from './types'
import { ELEMENTS } from './game'
import { f, t } from './i18n'

export const EMB_LEVELS = ['lv70', 'lv80', 'lv90'] as const
type Level = (typeof EMB_LEVELS)[number]
export interface EmblemConfig { name: string; desc: string; levels: Record<Level, EmblemEntry[]> }
const blank = (name = '', desc = ''): EmblemConfig => ({ name, desc, levels: { lv70: [], lv80: [], lv90: [] } })

/** char-emblems.json 有三代格式，统一成 [{name, desc, levels}] */
export function emblemConfigs(raw: any): EmblemConfig[] {
  const byName = new Map<string, EmblemConfig>()
  const get = (name = '', desc = '') => {
    const key = name.trim()
    let c = byName.get(key)
    if (!c) byName.set(key, (c = blank(key, desc)))
    return c
  }
  if (Array.isArray(raw)) {
    if (raw.some(s => s?.levels)) {
      return raw.map(s => {
        const c = blank(s.name || '', s.desc || '')
        for (const l of EMB_LEVELS) c.levels[l] = Array.isArray(s.levels?.[l]) ? [...s.levels[l]] : []
        return c
      })
    }
    for (const s of raw) {
      const l = (s.level || 'lv70') as Level
      const c = get(s.name)
      if (EMB_LEVELS.includes(l)) c.levels[l] = [...(s.attrs ?? [])]
    }
  } else if (raw && typeof raw === 'object') {
    for (const l of EMB_LEVELS) {
      const item = raw[l]
      if (!item) continue
      const list = Array.isArray(item.emblems) ? item.emblems : Array.isArray(item.attrs) ? [{ attrs: item.attrs }] : []
      for (const e of list) get(e.name, item.desc).levels[l] = [...(e.attrs ?? [])]
    }
  }
  return [...byName.values()]
}

const SCHEMES: Record<string, string[]> = {
  'g-b-gold-pink': ['green', 'blue', 'gold', 'pink'],
  'green-blue-gold': ['green', 'blue', 'gold'],
  'gold-pink-pink': ['gold', 'pink', 'pink'],
}

export function describeEmblem(entry: EmblemEntry, attrs: EmblemAttr[], char: Character) {
  const e = typeof entry === 'string' ? { id: entry } : entry
  const a = attrs.find(x => x.id === e.id)
  if (!a) return null
  const el = ELEMENTS[char.element]?.name ? t(ELEMENTS[char.element].name) : ''
  const name = el && a.id === 'elemental-pen' ? f('{element}系穿透', { element: el }) : el && a.id === 'elemental-dmg' ? f('{element}系伤害', { element: el }) : t(a.cn)
  if (a.id === 'potential') {
    const tone = SCHEMES['gold-pink-pink'][(e.lv ?? 0) - 1]
    const pot = char.potentials.find(p => p.name === e.pot)
    const label = pot?.flow === '通用' ? '通用潜能' : pot?.flow === '前排特有' ? '主控潜能' : pot?.flow === '后排特有' ? '援护潜能' : '潜能'
    const preview = pot && e.lv ? { pot, bonus: e.lv } : undefined
    return { label: t(label), preview, potential: t(e.pot), name: e.pot ? t('等级') : name, value: `+${e.lv || '?'}`, tone }
  }
  const values = a.values ?? []
  const tier = Number(e.tier) >= 1 ? Number(e.tier) : 0
  const scheme = a.scheme || (values.length >= 4 ? 'g-b-gold-pink' : a.group === '特殊' ? 'gold-pink-pink' : 'green-blue-gold')
  const tone = tier ? (SCHEMES[scheme] ?? SCHEMES['g-b-gold-pink'])[tier - 1] : undefined
  const skill = ['main-skill', 'support-skill', 'auto-attack', 'ultimate'].includes(a.id)
  const value = values[tier - 1] ?? values.at(-1) ?? ''
  return { label: t(skill ? '技能等级' : '属性值'), name, value: skill && value ? `+${value}` : value, tone }
}
