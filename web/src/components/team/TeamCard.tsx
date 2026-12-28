import { memo, useMemo } from 'react'
import { Link } from 'react-router'
import { t } from '../../lib/i18n'
import { elementKeyOf, normPower, potTotal, scenesOf, powerLabel } from '../../lib/game'
import type { Character, Pattern, Team } from '../../lib/types'
import { CopyButton, ElIcon, cx } from '../ui'

interface TeamEntry { team: Team; code: string; patternCode?: string }

export function TeamGrid({ teams, chars, patterns }: { teams: TeamEntry[]; chars: Character[]; patterns: Pattern[] }) {
  const byId = useMemo(() => ({
    chars: new Map(chars.map(c => [c.id, c])),
    patterns: new Map(patterns.map(p => [p.id, p])),
  }), [chars, patterns])
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-4">
      {teams.map(({ team, code, patternCode }) => <TeamCard key={team.id} team={team} code={code} patternCode={patternCode} byId={byId} />)}
    </ul>
  )
}

const tagCls = 'rounded-sm bg-sunk px-1.5 py-0.5 text-[11px] text-dim'

const TeamCard = memo(function TeamCard({ team, code, patternCode, byId }: TeamEntry & {
  byId: { chars: Map<string, Character>; patterns: Map<string, Pattern> }
}) {
  const to = `/team?id=${team.id}`
  const tags = team.tags ?? {}
  const el = elementKeyOf(tags.element)
  const power = normPower(tags.power)
  const scenes = scenesOf(team)
  const picked = [0, 1, 2].map(i => byId.chars.get(team.chars?.[i] ?? ''))
  const firstMedia = picked.findIndex(c => !!c?.portrait)
  const discs = (label: string, ids: (string | null)[] | undefined, border: string, chip: string) => (
    <div>
      <div className={cx('mb-1 rounded-sm text-center text-[11px] leading-5 font-semibold', chip)}>{label}</div>
      <div className="grid grid-cols-3 gap-1">
        {[0, 1, 2].map(i => {
          const p = byId.patterns.get(ids?.[i] ?? '')
          return (
            <span key={i} className={cx('block aspect-square overflow-hidden rounded border-2 bg-sunk', border)}>
              {p?.portrait && <img src={'/' + p.portrait} alt={t(p.name)} title={t(p.name)} loading="lazy" decoding="async" className="size-full object-cover" />}
            </span>
          )
        })}
      </div>
    </div>
  )
  return (
    <li className="station-team flex flex-col overflow-hidden rounded-xl border border-line bg-panel">
      <Link to={to} data-vt-card="" data-vt-kind="team" data-vt-id={team.id} className="group block flex-1">
        <div data-vt-copy="" className="flex items-center gap-1.5 border-b border-line bg-sunk/50 px-3 py-3">
          {el && <ElIcon el={el} size={20} />}
          <span className="min-w-0 flex-1 truncate text-[15px] font-bold group-hover:text-accent">{team.name || t('队伍')}</span>
          <span className="shrink-0 text-xs text-dim">{t('潜能总等级')} <b className="text-sm text-accent tabular-nums">{potTotal(team)}</b></span>
        </div>
        <div className="space-y-2 p-3">
          <div className="grid grid-cols-3 gap-2">
            {picked.map((c, i) => (
              <span key={i} className="relative block aspect-square overflow-hidden rounded-md bg-sunk">
                {c?.portrait && <img data-vt-media={i === firstMedia ? '' : undefined} src={'/' + c.portrait} alt={t(c.name)} loading="lazy" decoding="async" className="size-full scale-110 object-cover" />}
                {c && <span className="absolute inset-x-0 bottom-0 truncate bg-[rgb(20_40_75/0.72)] px-1 text-center text-[11px] leading-5 font-semibold text-white">{t(c.name)}</span>}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {discs(t('主位秘纹'), team.mainPatterns, 'border-[#ff699d]/60', 'bg-[#ff699d]/15 text-[#b52d61] dark:text-[#ff9dbf]')}
            {discs(t('辅位秘纹'), team.subPatterns, 'border-[#4a9eff]/60', 'bg-[#4a9eff]/15 text-[#1d66b8] dark:text-[#93c5ff]')}
          </div>
          <div className="flex min-h-5 flex-wrap gap-1">
            {power && <span className={cx(tagCls, '!bg-[#ffc13d]/20 font-semibold !text-[#8a6400] dark:!text-[#ffd166]')}>{t(powerLabel(power))}</span>}
            {tags.style && <span className={tagCls}>{t(tags.style)}</span>}
            {scenes.map(x => <span key={x} className={tagCls}>{t(x)}</span>)}
          </div>
        </div>
      </Link>
      <div className="grid grid-cols-2 gap-2 px-3 pb-3">
        <Link to={to} className="col-span-2 flex h-9 items-center justify-center rounded-md border border-line text-[13px] hover:bg-sunk">{t('查看')}</Link>
        <CopyButton text={code} label="无秘纹预设码" />
        <CopyButton text={patternCode ?? ''} label="有秘纹预设码" />
      </div>
    </li>
  )
})
