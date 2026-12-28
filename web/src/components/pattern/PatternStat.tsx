import { elementLabel, translateTerm } from '../../lib/game'
import { f, t } from '../../lib/i18n'
import type { ElementKey } from '../../lib/types'

const elements: Record<string, ElementKey> = {
  Ignis: 'fire', Ventus: 'wind', Terra: 'earth', Aqua: 'water', Lux: 'light', Umbra: 'dark',
}

const sword = 'M2 21l4-4-3-3 1.5-1.5 7 7L10 21l-2.5-2.5-4 4zM7 13 17 3l5-1-1 5-10 10z'
const symbols: Record<string, string> = {
  ATK: sword,
  HP: 'M12 22 3 13C-4 4 7-1 12 6 17-1 28 4 21 13Z',
  wind: 'M5 4C15-1 25 6 22 14 20 19 9 20 6 13c0 5 6 8 12 7C8 25-2 17 2 10 5 5 15 5 19 11 17 6 11 4 5 4ZM15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
  fire: 'M8 2c8 3 5 10 9 5l1-2c6 8 4 15-4 17 4-4-2-7-1-11-4 2-2 7-5 5-1 2 0 4 2 6C1 19 1 11 5 8c1 5 6 0 3-6Z',
  earth: 'M1 21 7 7l2 4 4-10 8 20ZM17 4l6 15h-2L16 6Z',
  water: 'M12 1C10 7 4 11 4 15a8 8 0 0 0 16 0C20 11 14 7 12 1ZM8 12q-4 7 3 8 1-2-1-3-2-1-2-5Z',
  light: 'M12 0l2 5h-4ZM12 24l-2-5h4ZM0 12l5-2v4ZM24 12l-5 2v-4ZM3 3l5 2-3 3ZM21 3l-2 5-3-3ZM3 21l2-5 3 3ZM21 21l-5-2 3-3ZM18 12a6 6 0 1 0-12 0 6 6 0 1 0 12 0',
  dark: 'M14 2A10 10 0 1 0 22 14 8 8 0 1 1 14 2ZM17 4l2 4 4 2-4 2-2 4-2-4-4-2 4-2Z',
  'Auto Attack DMG': sword,
  'Skill DMG': 'M12 1l4 7 7 4-7 4-4 7-4-7-7-4 7-4Z',
  'Ultimate DMG': 'M12 1 23 9l-4 3 4 3-11 8L1 15l4-3-4-3Z',
}

export function PatternStat({ stat, value, dict }: {
  stat: string; value: string | number; dict: Record<string, string>
}) {
  const element = elements[stat.split(' ')[0]]
  const label = stat === 'ATK' ? t('基础攻击力')
    : element && stat.endsWith(' Skill DMG') ? f('{element}元素技能伤害', { element: elementLabel(element) })
    : translateTerm(stat, dict)
  return (
    <div className="flex items-center justify-between gap-1 overflow-hidden rounded-2xl border border-[#06babc] bg-white pr-3 text-sm leading-tight font-bold text-[#23427e] sm:text-base">
      <dt className="flex min-w-0 items-center gap-1.5">
        <span className="grid min-h-7 w-8 shrink-0 place-items-center self-stretch bg-[#06babc] pr-1 [clip-path:polygon(0_0,100%_0,calc(100%-5px)_100%,0_100%)] sm:min-h-8 sm:w-9">
          <svg aria-hidden="true" className="size-5 fill-white sm:size-6" viewBox="0 0 24 24">
            <path fillRule="evenodd" d={symbols[element ?? stat]} />
          </svg>
        </span>
        {label}
      </dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  )
}
