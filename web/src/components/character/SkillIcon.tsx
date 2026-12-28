import { useId } from 'react'
import { lang } from '../../lib/i18n'
import type { ElementKey } from '../../lib/types'

export const SKILL_ORDER = ['normalAtk', 'skill', 'supportSkill', 'ultimate'] as const
type SkillKind = typeof SKILL_ORDER[number]

// 按游戏截图分别取样，底纹和底板的径向渐变共用中心。
const colors: Record<ElementKey, { base: string[]; pattern: string[] }> = {
  wind:  { base: ['#aedc65', '#85c158', '#62ad52'], pattern: ['#9ac956', '#6faf50'] },
  water: { base: ['#52d0df', '#4ba3cb', '#4a86bf'], pattern: ['#49b1d3', '#468dc3'] },
  fire:  { base: ['#f98261', '#e35a48', '#d5463e'], pattern: ['#db684f', '#cd4d44'] },
  earth: { base: ['#f9a564', '#e18456', '#d5714e'], pattern: ['#d38450', '#c57146'] },
  light: { base: ['#ffdb80', '#efb760', '#eda34e'], pattern: ['#e7bb6c', '#e1a352'] },
  dark:  { base: ['#d48ab5', '#b76ca4', '#9f5d97'], pattern: ['#bf6da1', '#a35b93'] },
}

const shapes = {
  normalAtk: 'M42 13Q50 5 58 13L87 42Q95 50 87 58L58 87Q50 95 42 87L13 58Q5 50 13 42Z',
  skill: 'M47 11Q50 5 53 11L66 34 89 47Q95 50 89 53L66 66 53 89Q50 95 47 89L34 66 11 53Q5 50 11 47L34 34Z',
  supportSkill: 'M14 19Q12 12 19 14L50 23 81 14Q88 12 86 19L77 50 86 81Q88 88 81 86L50 77 19 86Q12 88 14 81L23 50Z',
  ultimate: 'M43 11Q50 6 57 11L91 35Q97 40 90 45L83 50 90 55Q97 60 91 65L57 89Q50 94 43 89L9 65Q3 60 10 55L17 50 10 45Q3 40 9 35Z',
}

const marks = {
  normalAtk: { 'zh-CN': '攻', ja: '攻', en: 'A' },
  skill: { 'zh-CN': '主', ja: '主', en: 'M' },
  supportSkill: { 'zh-CN': '援', ja: '援', en: 'S' },
  ultimate: { 'zh-CN': '绝', ja: '奥', en: 'U' },
}

export function SkillIcon({ kind, icon, element, level }: {
  kind: SkillKind; icon: string; element: ElementKey; level: number
}) {
  const gradient = useId()
  const { base, pattern } = colors[element]
  const [fill, stroke] = kind === 'ultimate' ? ['#f56fab', '#cb51a1']
    : kind === 'normalAtk' ? ['#91aed9', '#455e87'] : ['#6684de', '#38559b']
  return (
    <div aria-hidden="true" className="relative size-14 shrink-0 rounded-lg border-[3px] border-[#eef2f6] shadow-sm outline outline-[#94a5b5] sm:size-16 lg:size-20"
      style={{ background: `radial-gradient(circle, ${base[0]}, ${base[1]} 52%, ${base[2]} 93%)` }}>
      <svg className="absolute inset-0 size-full" viewBox="0 0 100 100">
        <defs>
          <radialGradient id={gradient} gradientUnits="userSpaceOnUse" cx="50" cy="50" r="38">
            <stop stopColor={pattern[0]} />
            <stop offset="1" stopColor={pattern[1]} />
          </radialGradient>
        </defs>
        <path d={shapes[kind]} fill={`url(#${gradient})`} />
      </svg>
      <img src={`/assets/img/hd/charskill/${icon}.webp`} alt="" loading="lazy" decoding="async" className="relative size-full" />
      <span className="absolute -top-1 -left-0.5 text-xs leading-none font-bold text-[#233f75] [paint-order:stroke_fill] [-webkit-text-stroke:2.5px_white] lg:text-base">
        <span className="text-[0.65em]">LV</span>{level}
      </span>
      <svg viewBox="0 0 100 100" className="absolute -right-2 -bottom-2 size-6 drop-shadow-sm lg:size-8">
        <path d={shapes[kind]} fill={fill} stroke={stroke} strokeWidth="4" />
        <text x="50" y="68" textAnchor="middle" fontSize="46" fontWeight="bold" fill="white" stroke={stroke} strokeWidth="7" paintOrder="stroke fill" strokeLinejoin="round">{marks[kind][lang]}</text>
      </svg>
    </div>
  )
}
