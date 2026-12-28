import { Link } from 'react-router'
import { ROLES } from '../../lib/game'
import { t } from '../../lib/i18n'
import type { Character, DataFiles, RoleKey } from '../../lib/types'
import { ElIcon, Stars } from '../ui'
import { FitText } from '../ui/FitText'

// 卡片上下色条：5 星紫青，4 星金
const STRIPE: Record<number, string> = {
  5: 'bg-[linear-gradient(90deg,#b77cf0,#8f9cf5_50%,#6fe0ea)]',
  4: 'bg-[linear-gradient(90deg,#f5d55c,#f5e362_20%,#f5f578_50%,#f3f5a3_75%,#eff5cf)]',
}

const ROLE_COLOR: Record<RoleKey, string> = {
  balanced: 'bg-[#7d80e9]',
  support: 'bg-[#28bda7]',
  vanguard: 'bg-[#e76089]',
}

function RoleBadge({ role, attackType }: Pick<Character, 'role' | 'attackType'>) {
  const key = role ?? 'balanced'
  const label = t(ROLES[key])
  return (
    <span className="absolute top-0 right-0 flex h-5 max-w-[calc(100%-1.5rem)] items-center text-white drop-shadow-[0_1px_2px_#17254766] sm:max-w-[calc(100%-2rem)]">
      <span className="flex size-full items-center bg-[#365ca7] [clip-path:polygon(0_0,100%_0,100%_100%,5px_100%)]">
        <span className={`${ROLE_COLOR[key]} flex h-full min-w-0 items-center px-1 text-center leading-none font-bold [clip-path:polygon(0_0,calc(100%-5px)_0,100%_100%,5px_100%)] sm:px-2 ${label.length === 2 ? 'w-12' : 'w-20'}`}>
          <FitText text={label} max={11} />
        </span>
        {(attackType === '远程' || attackType === '近战') && (
          <span className="grid w-4 shrink-0 place-items-center pr-0.5 sm:w-5" title={t(attackType)}>
            <svg role="img" aria-label={t(attackType)} viewBox="0 0 24 24" className="size-3.5 sm:size-4" fill="currentColor">
              {attackType === '远程' ? (
                <g stroke="currentColor" strokeLinecap="round" fill="none">
                  <path d="M4 21Q1 1 21 4" strokeWidth="2.4" />
                  <path d="M4 21 21 4M4 4l15 15" strokeWidth="1.6" />
                  <g fill="currentColor" stroke="none">
                    <circle cx="4" cy="21" r="2" />
                    <circle cx="21" cy="4" r="2" />
                    <path d="M0 0l7 1.5L1.5 7zM13 15l3-2 5 4-3 .5-.5 3z" />
                  </g>
                </g>
              ) : (
                <path fillRule="evenodd" d="M2 2l7 2 9 10 2-2 2 2-3 3 4 4-2 2-4-4-3 3-2-2 2-2L4 9zm4 4 1 3 8 7 1-1-7-8z" />
              )}
            </svg>
          </span>
        )}
      </span>
    </span>
  )
}

/** 仿游戏的旅人卡：属性在左上、职业色带在右上、星级和名字压在立绘底部 */
export function CharGrid({ chars, meta }: { chars: Character[]; meta: DataFiles['char-meta'] }) {
  return (
    <ul className="grid grid-cols-3 gap-1.5 min-[420px]:gap-2 md:grid-cols-5 lg:grid-cols-7 lg:gap-2.5">
      {chars.map(c => (
        <li key={c.id}>
          <Link to={`/character?id=${c.id}`} data-vt-card="" data-vt-kind="character" data-vt-id={c.id} className="group relative block">
            <span className="absolute -top-1.5 -left-1.5 z-10 drop-shadow-[0_2px_2px_rgb(0_0_0/0.35)] [&>img]:size-7.5 sm:[&>img]:size-9.5"><ElIcon el={c.element} size={38} /></span>
            <div className="overflow-hidden rounded-md border border-ink/35 bg-panel shadow-md group-hover:border-ink">
            <div className={`h-1 ${STRIPE[c.rarity] ?? STRIPE[4]}`} />
            <div className="relative aspect-[4/5] overflow-hidden bg-sunk">
              {/* 原图两侧各有最多 9px 透明边，居中放大后裁去。 */}
              {c.portrait && <img data-vt-media="" src={'/' + c.portrait} alt="" loading="lazy" decoding="async" className="size-full scale-[1.08] object-cover" />}
              <RoleBadge role={c.role} attackType={c.attackType} />
              {meta.chars?.[c.id]?.strengthened && (
                <span className="absolute top-6 right-0 bg-linear-to-r from-[#fff07a] to-[#ffbd32] pr-2 pl-3 text-[11px] leading-4 font-bold text-[#202749] [clip-path:polygon(0_0,100%_0,100%_100%,5px_100%)] sm:text-xs sm:leading-5">
                  {t('加强')}
                </span>
              )}
              <div data-vt-copy="" className="portrait-caption absolute inset-x-0 bottom-0 px-1.5 pt-5 pb-1 text-[#1c2650]">
                <Stars n={c.rarity} />
                <FitText text={t(c.name)} max={16} className="font-bold [paint-order:stroke_fill] [-webkit-text-stroke:2px_white]" />
              </div>
            </div>
            <div className={`h-2.5 ${STRIPE[c.rarity] ?? STRIPE[4]} ${c.rarity === 4 ? 'shadow-[inset_0_-2px_#67520c55]' : ''}`} />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}
