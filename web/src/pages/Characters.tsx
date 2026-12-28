import { useSearchParams } from 'react-router'
import { useData } from '../lib/data'
import { f, t } from '../lib/i18n'
import { ELEMENTS, ELEMENT_KEYS, ROLES } from '../lib/game'
import { CharGrid } from '../components/character/CharGrid'
import { Empty, ElIcon, FilterBox, FilterRow, PageHead, Stars, Status } from '../components/ui'

export function Characters() {
  const { data, error } = useData(['characters'], ['char-meta'])
  const [params, setParams] = useSearchParams()
  if (!data) return <Status error={error} />
  const get = (k: string) => params.get(k) ?? ''
  const set = (k: string) => (v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v); else next.delete(k)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const all = data.characters.characters
  const meta = data['char-meta']
  const list = all
    .filter(c => (!get('el') || c.element === get('el')) && (!get('role') || (c.role || 'balanced') === get('role')) && (!get('star') || String(c.rarity) === get('star'))
      && (!get('buff') || String(!!meta.chars?.[c.id]?.strengthened) === get('buff')))
    .sort((a, b) => b.sid - a.sid)
  return (
    <>
      <PageHead title={t('旅人图鉴')} note={f('当前 {n} / {total}', { n: list.length, total: all.length })} />
      <FilterBox>
        <FilterRow label={t('属性')} value={get('el')} onChange={set('el')} options={ELEMENT_KEYS.map(k => ({ value: k, label: <><ElIcon el={k} size={14} />{t(ELEMENTS[k].name)}</> }))} />
        <FilterRow label={t('职业')} value={get('role')} onChange={set('role')} options={Object.entries(ROLES).map(([v, l]) => ({ value: v, label: t(l) }))} />
        <FilterRow label={t('星级')} value={get('star')} onChange={set('star')} options={[5, 4].map(n => ({ value: String(n), label: <Stars n={n} /> }))} />
        <FilterRow label={t('加强')} value={get('buff')} onChange={set('buff')} options={[{ value: 'true', label: t('已加强') }, { value: 'false', label: t('未加强') }]} />
      </FilterBox>
      {list.length ? <CharGrid chars={list} meta={meta} /> : <Empty>{t('没有符合条件的结果')}</Empty>}
    </>
  )
}
