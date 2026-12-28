import type { DpsState, DpsResult } from './dps'
import type { Team, DataFiles } from './types'

export function createEngine(data: {
  characters: DataFiles['characters']['characters']
  patterns: DataFiles['patterns']['patterns']
  charSkills: DataFiles['character-skills']
  charStats: DataFiles['character-stats']
  potentialLevels: DataFiles['potential-levels']
  discSkills: DataFiles['disc-skills']
  charBuilds: DataFiles['char-builds']
  emblems: DataFiles['emblems']
  charEmblems: DataFiles['char-emblems']
  dpsData: DataFiles['dps-data']
  potExtra: DataFiles['pot-extra']
  dpsScope: DataFiles['dps-scope']
  noteEffects: DataFiles['note-effects']
  talentScope: DataFiles['talent-scope']
  hitSchedule: DataFiles['hit-schedule']
}): {
  defaultsFor(team: Team): DpsState
  attackCycle(id: string, custom: DpsState['chars'][string]['cycle'], training: boolean): { ms: number; casts: number; source: 'custom' | 'animation' | 'measured' | 'estimate' }
  mergedState(team: Team, saved?: DpsState): DpsState
  compute(team: Team, state: DpsState, training?: boolean): DpsResult
  defenseFactor(def: number, defPen: number): number
  resistanceFactor(res: number, pen: number, vul?: number): number
  normalHit(id: string, level?: number): number
}
