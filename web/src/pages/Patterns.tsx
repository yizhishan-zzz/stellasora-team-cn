import { useSearchParams } from 'react-router'
import { useData } from '../lib/data'
import { f, t } from '../lib/i18n'
import { ELEMENTS, ELEMENT_KEYS, NOTES } from '../lib/game'
import { DiscCard } from '../components/pattern/DiscCard'
import { Empty, ElIcon, FilterBox, FilterRow, PageHead, Stars, Status } from '../components/ui'

export function Patterns() {
  const { data, error } = useData(['patterns'])
  const [params, setParams] = useSearchParams()
  if (!data) return <Status error={error} />
  const get = (k: string) => params.get(k) ?? ''
  const set = (k: string) => (v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v); else next.delete(k)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const all = data.patterns.patterns
  const funcs = [...new Set(all.flatMap(p => p.funcs ?? []))]
  const list = all
    .filter(p => (!get('note') || p.notes?.includes(get('note'))) && (!get('star') || String(p.rarity) === get('star'))
      && (!get('el') || (p.element || 'none') === get('el')) && (!get('func') || p.funcs?.includes(get('func'))))
    .sort((a, b) => (b.sid ?? 0) - (a.sid ?? 0))
  return (
    <>
      <PageHead title={t('秘纹图鉴')} note={f('当前 {n} / {total}', { n: list.length, total: all.length })} />
      <FilterBox>
        <FilterRow label={t('音符')} value={get('note')} onChange={set('note')} options={Object.entries(NOTES).map(([v, l]) => ({ value: v, title: t(l), label: <img src={`/assets/img/ui/note-${v}.png`} alt={t(l)} loading="lazy" decoding="async" className="size-4" /> }))} />
        <FilterRow label={t('品质')} value={get('star')} onChange={set('star')} options={[5, 4, 3].map(n => ({ value: String(n), label: <Stars n={n} /> }))} />
        <FilterRow label={t('属性')} value={get('el')} onChange={set('el')} options={[...ELEMENT_KEYS.map(k => ({ value: k, label: <><ElIcon el={k} size={14} />{t(ELEMENTS[k].name)}</> })), { value: 'none', label: <><ElIcon el="none" size={14} />{t('无')}</> }]} />
        <FilterRow label={t('功能')} value={get('func')} onChange={set('func')} options={funcs.map(v => ({ value: v, label: t(v) }))} />
      </FilterBox>
      {list.length ? (
        <ul className="grid grid-cols-3 gap-x-1.5 gap-y-3 min-[420px]:gap-x-2.5 md:grid-cols-5 lg:grid-cols-7 lg:gap-x-3">
          {list.map(p => <li key={p.id}><DiscCard p={p} /></li>)}
        </ul>
      ) : <Empty>{t('没有符合条件的结果')}</Empty>}
    </>
  )
}
