import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { DpsReport } from '../components/dps/DpsReport'
import { useData } from '../lib/data'
import { f, t } from '../lib/i18n'
import { ELEMENTS, ELEMENT_KEYS, POWERS, SCENES, STYLES, elementKeyOf, normPower, patternPresetOf, presetOf, scenesOf, sortTeams, powerLabel } from '../lib/game'
import { TeamGrid } from '../components/team/TeamCard'
import { TeamSearch } from '../components/team/TeamSearch'
import { Empty, ElIcon, FilterBox, FilterRow, PageHead, Status } from '../components/ui'

export function Teams({ report = false }: { report?: boolean }) {
  const { data, error, retry } = useData(['characters', 'patterns', 'preset-teams', 'potential-cfg'])
  const [params, setParams] = useSearchParams()
  const index = useMemo(() => {
    if (!data) return null
    const chars = data.characters.characters
    const names = new Map(chars.map(c => [c.id, [c.name.toLowerCase(), t(c.name).toLowerCase()]]))
    const rows = sortTeams(data['preset-teams'].teams).map(team => ({
      team,
      code: presetOf(team, chars, data['potential-cfg']),
      patternCode: patternPresetOf(team, chars, data['potential-cfg'], data.patterns.patterns),
      element: elementKeyOf(team.tags?.element),
      power: normPower(team.tags?.power),
      scenes: scenesOf(team),
      terms: [(team.name ?? '').toLowerCase(), ...(team.chars ?? []).flatMap(id => id ? names.get(id) ?? [] : [])],
    }))
    return { names, rows }
  }, [data])
  if (!data || !index) return <Status error={error} onRetry={retry} />
  const get = (k: string) => params.get(k) ?? ''
  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const set = (k: string) => (v: string) => update({ [k]: v })

  const chars = data.characters.characters
  const all = data['preset-teams'].teams
  const q = get('q').trim()
  const lower = q.toLowerCase()
  const code = q.replace(/\s+/g, '')
  const el = get('el'), style = get('style'), power = get('power'), scene = get('scene')
  const matches = index.rows.filter(row => {
    if (el && row.element !== el) return false
    if (style && row.team.tags?.style !== style) return false
    if (power && row.power !== power) return false
    if (scene && !row.scenes.includes(scene)) return false
    return !q || row.terms.some(s => s.includes(lower)) || (code.length >= 12 && (row.code === code || row.patternCode === code))
  })

  // 输入完整旅人名时，元素筛选自动跳过去
  const search = (v: string) => {
    const term = v.trim().toLowerCase()
    const c = !report && chars.find(c => index.names.get(c.id)!.includes(term))
    update(c ? { q: v, el: c.element } : { q: v })
  }
  const filtered = ['q', 'el', 'style', 'power', 'scene'].some(get)

  return (
    <>
      <PageHead title={t(report ? 'DPS 总览' : '配队方案')} note={f('当前 {n} / {total}', { n: matches.length, total: all.length })}>
        {report && (
          <Link className="rounded border border-brand px-3 py-1 text-accent" to={{ pathname: '/teams', search: params.toString() }}>
            {t('配队方案')}
          </Link>
        )}
        <div className="flex w-full items-center gap-2 sm:w-96">
          <TeamSearch chars={chars} value={get('q')} onChange={search} />
          {filtered && <button type="button" onClick={() => setParams({}, { replace: true })} className="text-xs whitespace-nowrap text-dim underline hover:text-ink">{t('清除筛选')}</button>}
        </div>
      </PageHead>
      <FilterBox>
        <FilterRow label={t('元素')} value={get('el')} onChange={set('el')} options={ELEMENT_KEYS.map(k => ({ value: k, label: <><ElIcon el={k} size={14} />{t(ELEMENTS[k].name)}</> }))} />
        <FilterRow label={t('流派')} value={get('style')} onChange={set('style')} options={STYLES.map(v => ({ value: v, label: t(v) }))} />
        <FilterRow label={t('强度')} value={get('power')} onChange={set('power')} options={POWERS.map(v => ({ value: v, label: t(powerLabel(v)) }))} />
        <FilterRow label={t('适用场合')} value={get('scene')} onChange={set('scene')} options={SCENES.map(v => ({ value: v, label: t(v) }))} />
      </FilterBox>
      {!matches.length ? <Empty>{t('没有符合条件的结果')}</Empty> : report
        ? <DpsReport teams={matches.map(row => row.team)} chars={chars} />
        : <TeamGrid teams={matches} chars={chars} patterns={data.patterns.patterns} />}
    </>
  )
}
