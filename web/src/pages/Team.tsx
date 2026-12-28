import { Link, useSearchParams } from 'react-router'
import { useData } from '../lib/data'
import { t } from '../lib/i18n'
import { ROLES, elementKeyOf, normPots, normPower, patternPresetOf, presetOf, scenesOf, teamDate, powerLabel } from '../lib/game'
import type { Pattern } from '../lib/types'
import { DiscCard } from '../components/pattern/DiscCard'
import { PotCard } from '../components/character/Potential'
import { DpsPanel } from '../components/dps/DpsPanel'
import { BackLink, CopyButton, ElIcon, Section, Status } from '../components/ui'
import { NotFound } from './NotFound'

function Linkified({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s<>"'，。；）】]+)/).map((s, i) => (i % 2 ? <a key={i} href={s} target="_blank" rel="noopener noreferrer" className="break-all underline">{s}</a> : s))}</>
}

function Discs({ ids, patterns, small }: { ids?: (string | null)[]; patterns: Pattern[]; small?: boolean }) {
  const list = (ids ?? []).map(id => patterns.find(p => p.id === id)).filter((p): p is Pattern => !!p)
  if (!list.length) return <p className="text-xs text-dim">—</p>
  return (
    <ul className={small ? 'grid grid-cols-5 gap-1.5 sm:gap-2' : 'grid grid-cols-3 gap-2'}>
      {list.map(p => <li key={p.id}><DiscCard p={p} max={small ? 12 : 14} /></li>)}
    </ul>
  )
}

export function Team() {
  const id = useSearchParams()[0].get('id')
  const { data, error } = useData(['characters', 'patterns', 'preset-teams', 'potential-cfg'])
  if (!data) return <Status error={error} />
  const team = data['preset-teams'].teams.find(x => x.id === id)
  if (!team) return <NotFound />
  const chars = data.characters.characters
  const patterns = data.patterns.patterns
  const tags = team.tags ?? {}
  const el = elementKeyOf(tags.element)
  const code = presetOf(team, chars, data['potential-cfg'])
  const patternCode = patternPresetOf(team, chars, data['potential-cfg'], patterns)
  const firstPortrait = [0, 1, 2].find(i => !!chars.find(c => c.id === team.chars?.[i])?.portrait)
  const facts = [
    ['流派', tags.style && t(tags.style)],
    ['强度', normPower(tags.power) && t(powerLabel(normPower(tags.power)))],
    ['适用场合', scenesOf(team).map(s => t(s)).join(' / ')],
    ['更新日期', teamDate(team)],
  ].filter(x => x[1])

  return (
    <>
      <BackLink to="/teams" label="返回配队方案" />
      <div data-vt-detail-copy="team">
        <h1 className="mt-4 flex items-center gap-2 text-2xl font-bold">{el && <ElIcon el={el} size={24} />}{team.name || t('队伍')}</h1>
        <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
          {facts.map(([k, v]) => <div key={k} className="flex gap-1.5"><dt className="text-dim">{t(k!)}</dt><dd className="font-medium">{v}</dd></div>)}
        </dl>
      </div>

      <div className="mt-3 grid max-w-3xl gap-2">
        <div data-testid="plain-preset-code" className="flex w-full min-w-0 flex-wrap items-center gap-2 rounded-lg border border-line bg-panel p-1.5">
          <span className="flex min-h-9 items-center rounded-md bg-sunk px-3 text-xs font-semibold whitespace-nowrap text-dim">{t('无秘纹预设码')}</span>
          <code className="min-w-0 flex-1 basis-40 cursor-text px-1 font-mono text-[13px] leading-5 break-all select-all">{code || t('未设置预设码')}</code>
          <CopyButton text={code} label="复制无秘纹预设码" />
        </div>
        <div data-testid="pattern-preset-code" className="flex w-full min-w-0 flex-wrap items-center gap-2 rounded-lg border border-brand/35 bg-panel p-1.5">
          <span className="flex min-h-9 items-center rounded-md bg-brand/10 px-3 text-xs font-semibold whitespace-nowrap text-accent">{t('有秘纹预设码')}</span>
          <code className="min-w-0 flex-1 basis-40 cursor-text px-1 font-mono text-[13px] leading-5 break-all select-all">{patternCode || t('暂无可生成的有秘纹预设码')}</code>
          <CopyButton text={patternCode} label="复制有秘纹预设码" />
        </div>
      </div>

      {(team.description || team.sourceUrl) && (
        <Section title={t('队伍简介')}>
          {team.description && <p className="max-w-3xl leading-relaxed whitespace-pre-line"><Linkified text={team.description} /></p>}
          {/^https?:\/\//i.test(team.sourceUrl ?? '') && <a href={team.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block rounded-sm border border-line bg-panel px-3 py-1.5 text-xs hover:border-ink">{t('前往原攻略')} ↗</a>}
        </Section>
      )}

      <Section title={t('上场旅人与潜能')}>
        <div className="divide-y divide-line rounded border border-line bg-panel">
          {[0, 1, 2].map(i => {
            const c = chars.find(x => x.id === team.chars?.[i])
            if (!c) return null
            const pots = Object.entries(normPots(team.pots?.[i], c))
            return (
              <div key={i} className="flex flex-col gap-3 p-3 sm:flex-row">
                <Link to={`/character?id=${c.id}`} className="flex shrink-0 items-center gap-3 self-start sm:w-32 sm:flex-col sm:gap-1.5 sm:self-center sm:text-center">
                  {c.portrait && <img data-vt-detail-media={i === firstPortrait ? 'team' : undefined} src={'/' + c.portrait} alt={t(c.name)} loading={i === firstPortrait ? 'eager' : 'lazy'} decoding="async" className="size-20 rounded-lg border border-line object-cover sm:size-28" />}
                  <div>
                    <div className="text-[15px] font-semibold hover:underline">{t(c.name)}</div>
                    <div className="text-xs text-dim">{t(i === 0 ? '主控' : '援护')} · {t(ROLES[c.role || 'balanced'])}</div>
                  </div>
                </Link>
                <ul className="grid flex-1 grid-cols-3 min-[480px]:grid-cols-4 sm:grid-cols-[repeat(auto-fill,minmax(92px,104px))] content-center gap-2">
                  {pots.map(([name, lv]) => (
                    <li key={name} className="flex [&>div]:w-full">
                      <PotCard pot={c.potentials.find(p => p.name === name)} name={name} level={lv} />
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      </Section>

      <div className="grid gap-x-6 md:grid-cols-2">
        {([['主位秘纹', team.mainPatterns, team.mainBackup], ['辅位秘纹', team.subPatterns, team.subBackup]] as const).map(([title, ids, backup]) => (
          <Section key={title} title={t(title)}>
            <Discs ids={ids} patterns={patterns} />
            {backup?.some(Boolean) && <><h3 className="mt-3 mb-1.5 text-xs text-dim">{t('备选')}</h3><Discs ids={backup} patterns={patterns} small /></>}
          </Section>
        ))}
      </div>

      <DpsPanel key={team.id} team={team} />
    </>
  )
}
