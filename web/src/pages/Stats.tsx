import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useData } from '../lib/data'
import { useAdmin } from '../lib/useAdmin'
import { f, t } from '../lib/i18n'
import { PageHead, Section, Status, cx } from '../components/ui'

const STATS_KEY_LS = 'ss_stats_key'
const STATS_LOCAL = 'ss_stats_local'
const STATS_RANGE_LS = 'ss_stats_range'
const RANGES = [{ key: 'w4', label: '近 4 周', weeks: 4 }, { key: 'w13', label: '近 3 月', weeks: 13 }, { key: 'w26', label: '近半年', weeks: 26 }, { key: 'w52', label: '近一年', weeks: 52 }] as const
type RangeKey = typeof RANGES[number]['key']
interface Row { date: string; pv: number; clk: number }
interface StatsData { source: 'remote' | 'local'; series: Row[]; totals: { pv: number; clk: number; page: Record<string, number>; items: Record<string, number> }; today: string; remoteError?: string }

const PAGES: Record<string, { name: string; href?: string }> = {
  home: { name: '首页', href: '/' }, characters: { name: '旅人图鉴', href: '/characters' }, patterns: { name: '秘纹图鉴', href: '/patterns' },
  teams: { name: '配队方案', href: '/teams' }, updates: { name: '更新日志', href: '/updates' }, stats: { name: '数据统计', href: '/stats' },
  character: { name: '旅人详情' }, pattern: { name: '秘纹详情' }, team: { name: '配队详情' },
  'dps-report': { name: 'DPS 总览', href: '/dps-report' }, thanks: { name: '维护人员致谢', href: '/thanks' },
}
const CATS: Record<string, string> = { character: '旅人', pattern: '秘纹', team: '配队', section: '板块', nav: '导航', page: '页面' }
const beijingDay = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
function readLocal() {
  try {
    const raw = localStorage.getItem(STATS_LOCAL)
    const s = raw ? JSON.parse(raw) : null
    return s && typeof s === 'object' ? s : { days: {}, items: {}, page: {} }
  } catch { return { days: {}, items: {}, page: {} } }
}
function localStats(): StatsData {
  const local = readLocal()
  const series: Row[] = Object.keys(local.days || {}).sort().map(date => ({ date, pv: Number(local.days[date]?.pv) || 0, clk: Number(local.days[date]?.clk) || 0 }))
  return { source: 'local', series, totals: { pv: series.reduce((s, d) => s + d.pv, 0), clk: series.reduce((s, d) => s + d.clk, 0), page: local.page || {}, items: local.items || {} }, today: beijingDay() }
}

async function fetchStats(key: string): Promise<StatsData> {
  if (!key) return localStats()
  try {
    const r = await fetch('/api/stats?key=' + encodeURIComponent(key), { cache: 'no-store' })
    const j = await r.json()
    if (!r.ok || !j?.ok) throw new Error(j?.error || ('HTTP ' + r.status))
    return {
      source: 'remote', today: j.today || beijingDay(), series: Array.isArray(j.series) ? j.series.map((x: any) => ({ date: String(x.date), pv: Number(x.pv) || 0, clk: Number(x.clk) || 0 })) : [],
      totals: { pv: Number(j.totals?.pv) || 0, clk: Number(j.totals?.clk) || 0, page: j.totals?.page || {}, items: j.totals?.items || {} },
    }
  } catch (error) {
    const fallback = localStats()
    return { ...fallback, remoteError: error instanceof Error ? error.message : String(error) }
  }
}

function csvEscape(v: unknown) {
  const s = String(v == null ? '' : v)
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export function buildStatsCsv(st: StatsData, resolveName?: (cat: string, id: string) => string) {
  const nameOf = (cat: string, id: string) => resolveName ? resolveName(cat, id) : (PAGES[id]?.name ? t(PAGES[id].name!) : id)
  const lines: unknown[][] = [[t('星塔旅人配队站 · 数据统计')], [t('导出时间'), new Date().toISOString()], [], [t('每日访问（日期为北京时间，格式 YYYY-MM-DD）')], [t('日期'), t('访问次数'), t('点击次数')]]
  const series = [...st.series].sort((a, b) => a.date.localeCompare(b.date))
  // 表格软件会把纯 YYYY-MM-DD 自动转成日期数值，默认列宽不足时显示 ######。
  // 写成 ="YYYY-MM-DD" 让 Excel / WPS 按文本显示，避免被日期格式挤压；仅对严格日期格式启用。
  for (const r of series) lines.push([/^\d{4}-\d{2}-\d{2}$/.test(r.date) ? '="' + r.date + '"' : r.date, r.pv, r.clk])
  lines.push([], [t('页面访问排行')], [t('类别'), 'ID', t('名称'), t('次数')])
  for (const [id, n] of Object.entries(st.totals.page).sort((a, b) => b[1] - a[1])) lines.push([t('页面访问'), id, nameOf('page', id), n])
  lines.push([], [t('点击排行')], [t('类别'), 'ID', t('名称'), t('次数')])
  for (const [key, n] of Object.entries(st.totals.items).sort((a, b) => b[1] - a[1])) {
    const i = key.indexOf(':'); const cat = i > 0 ? key.slice(0, i) : 'other'; const id = i > 0 ? key.slice(i + 1) : key
    lines.push([CATS[cat] ? t(CATS[cat]) : cat, id, nameOf(cat, id), n])
  }
  return lines.map(row => row.map(csvEscape).join(',')).join('\r\n') + '\r\n'
}

function daysBack(today: string, days: number) {
  const end = Date.parse(today + 'T00:00:00Z')
  return Array.from({ length: days }, (_, i) => new Date(end - (days - 1 - i) * 86400000).toISOString().slice(0, 10))
}
function heatLevel(n: number, max: number) { if (!n) return 0; const r = n / Math.max(max, 1); return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.25 ? 2 : 1 }
const HEAT = ['bg-sunk', 'bg-[#8fdce3] dark:bg-[#1b6170]', 'bg-[#42c2d0] dark:bg-[#198fa3]', 'bg-[#0d9eb4] dark:bg-[#35bcd1]', 'bg-[#056b83] dark:bg-[#6ce2ef]']

function RankTable({ title, rows, total }: { title: string; rows: { id: string; name: string; n: number; href?: string }[]; total: number }) {
  return <div className="min-w-0 rounded-xl border border-line bg-panel p-3 shadow-[0_4px_14px_#112f5808]">
    <h3 className="mb-2 border-l-4 border-brand pl-2 text-sm font-bold">{title}</h3>
    {!rows.length ? <p className="py-4 text-center text-xs text-dim">{t('还没有数据')}</p> : <div className="overflow-x-auto"><table className="w-full min-w-[260px] text-sm tabular-nums">
      <tbody>{rows.map(r => { const pct = total ? Math.round(r.n / total * 100) : 0; const label = r.href ? <Link to={r.href} className="text-accent hover:underline" title={t('打开详情')}>{r.name}<span className="ml-1 opacity-70">›</span></Link> : <span>{r.name}</span>; return <tr key={r.id} className="border-t border-line/70 first:border-0">
        <td className="max-w-[11rem] truncate py-1.5 pr-2 font-medium">{label}</td>
        <td className="w-1/3 py-1.5"><span className="block h-1.5 overflow-hidden rounded-full bg-sunk"><i className="block h-full rounded-full bg-brand" style={{ width: Math.min(100, pct) + '%' }} /></span></td>
        <td className="w-12 py-1.5 text-right text-dim">{r.n}</td>
      </tr> })}</tbody>
    </table></div>}
  </div>
}

function StatsPanel() {
  const admin = useAdmin()
  const { data } = useData(['characters', 'patterns'], ['preset-teams'])
  const [key, setKey] = useState(() => { try { return localStorage.getItem(STATS_KEY_LS) || (import.meta.env.DEV ? 'local-stats-key' : '') } catch { return import.meta.env.DEV ? 'local-stats-key' : '' } })
  const [keyInput, setKeyInput] = useState(key)
  const [state, setState] = useState<StatsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [range, setRange] = useState<RangeKey>(() => { try { const v = localStorage.getItem(STATS_RANGE_LS); return RANGES.some(r => r.key === v) ? v as RangeKey : 'w26' } catch { return 'w26' } })
  const load = useCallback(async (k: string) => { setLoading(true); const result = await fetchStats(k); setState(result); setLoading(false) }, [])
  useEffect(() => { if (admin) void load(key) }, [admin, key, load])

  const teamNames = useMemo(() => new Map((data?.['preset-teams']?.teams ?? []).map(x => [x.id, x.name || x.id])), [data])
  const chars = data?.characters.characters ?? [], patterns = data?.patterns.patterns ?? []
  function nameFor(cat: string, id: string) {
    if (cat === 'character') { const n = chars.find(c => c.id === id)?.name; return n ? t(n) : id }
    if (cat === 'pattern') { const n = patterns.find(p => p.id === id)?.name; return n ? t(n) : id }
    if (cat === 'team') return teamNames.get(id) || id
    return PAGES[id]?.name ? t(PAGES[id].name!) : id
  }
  function hrefFor(cat: string, id: string): string | undefined {
    if (cat === 'character') return '/character?id=' + encodeURIComponent(id)
    if (cat === 'pattern') return '/pattern?id=' + encodeURIComponent(id)
    if (cat === 'team') return '/team?id=' + encodeURIComponent(id)
    if (cat === 'page' || cat === 'nav') return PAGES[id]?.href
    return undefined
  }
  if (!admin) return <div className="py-20 text-center"><h1 className="text-xl font-bold">{t('数据统计')}</h1><p className="mt-3 text-sm text-dim">{t('仅管理员可见，请先登录管理员账号。')}</p></div>
  if (loading && !state) return <Status />
  const st = state ?? localStats()
  const todayRow = st.series.find(x => x.date === st.today) ?? { date: st.today, pv: 0, clk: 0 }
  const byCat: Record<string, { id: string; name: string; n: number; href?: string }[]> = {}
  for (const [raw, n] of Object.entries(st.totals.items)) {
    const i = raw.indexOf(':'); const cat = i > 0 ? raw.slice(0, i) : 'other'; const id = i > 0 ? raw.slice(i + 1) : raw
    ;(byCat[cat] ??= []).push({ id, n: Number(n) || 0, name: nameFor(cat, id), href: hrefFor(cat, id) })
  }
  for (const list of Object.values(byCat)) list.sort((a, b) => b.n - a.n)
  const sum = (a: { n: number }[]) => a.reduce((s, x) => s + x.n, 0)
  const pageRows = Object.entries(st.totals.page).map(([id, n]) => ({ id, n: Number(n) || 0, name: nameFor('page', id), href: hrefFor('page', id) })).sort((a, b) => b.n - a.n)
  const navRows = [...(byCat.section ?? []), ...(byCat.nav ?? [])].slice(0, 12)
  const weeks = RANGES.find(r => r.key === range)?.weeks ?? 26
  const heatDays = daysBack(st.today, weeks * 7)
  const pvMap = new Map(st.series.map(x => [x.date, x.pv]))
  const heatCells = heatDays.map(date => ({ date, n: pvMap.get(date) ?? 0 }))
  const max = heatCells.reduce((m, c) => Math.max(m, c.n), 0)

  function exportCsv() {
    // 与页面排行共用名称解析：旅人/秘纹用图鉴名，配队用当前阵容名，导航用页面名；ID 保留在独立列。
    const csv = '\ufeff' + buildStatsCsv(st, nameFor)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob); const a = document.createElement('a')
    const d = st.today.replaceAll('-', '')
    a.href = url; a.download = f('星塔旅人统计_{date}.csv', { date: d }); document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 3000)
  }

  return <>
    <PageHead title={t('数据统计')} note={<span>{t('数据源：')}{st.source === 'remote' ? t('全站统计（/api/stats）') : t('本机记录（未连接全站统计）')}{st.remoteError ? ` · ${t('全站读取失败：')}${st.remoteError}` : ''}</span>}>
      <button type="button" data-testid="stats-export" className="rounded-md border border-brand bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:brightness-105" onClick={exportCsv}>{t('导出 CSV')}</button>
    </PageHead>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
      {([['今日访问', todayRow.pv], ['今日点击', todayRow.clk], ['累计访问', st.totals.pv], ['累计点击', st.totals.clk]] as const).map(([label, value], i) => <div key={label} className={cx('rounded-xl border p-3 shadow-[0_4px_14px_#112f5808]', i === 0 ? 'border-brand bg-brand text-white' : 'border-line bg-panel')}><div className={cx('text-xs', i === 0 ? 'text-white/85' : 'text-dim')}>{t(label)}</div><div className="mt-0.5 text-2xl font-bold tabular-nums">{value}</div></div>)}
    </div>
    <Section title={t('访问热力图')} extra={<div className="flex flex-wrap gap-1">{RANGES.map(r => <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => { setRange(r.key); try { localStorage.setItem(STATS_RANGE_LS, r.key) } catch { /* ignore */ } }} className={cx('rounded-full border px-2.5 py-1 text-[11px]', range === r.key ? 'border-brand bg-brand text-white' : 'border-line bg-panel hover:border-brand')}>{t(r.label)}</button>)}</div>}>
      <div className="rounded-xl border border-line bg-panel p-3">
        <div className="overflow-x-auto pb-1">
          <div data-testid="stats-heatmap" className="grid w-max grid-flow-col grid-rows-7 gap-[3px]" aria-label={t('每日访问次数热力图')}>
            {heatCells.map(c => <i key={c.date} title={f('{date}：{n} 次访问', { date: c.date, n: c.n })} data-date={c.date} data-pv={c.n} className={cx('block size-3 rounded-[2px]', HEAT[heatLevel(c.n, max)])} />)}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-dim"><span>{heatDays[0]} — {heatDays[heatDays.length - 1]}{t('（北京时间）')}</span><span className="flex items-center gap-1">{t('少')}{HEAT.map((c, i) => <i key={i} className={cx('block size-3 rounded-[2px]', c)} />)}{t('多')} · {t('最高')} {max} {t('次/天')}</span></div>
      </div>
    </Section>
    <Section title={t('内容热度排行')} extra={<span>{t('点击排行随访问数据累计')}</span>}>
      <div className="grid gap-3 lg:grid-cols-2">
        <RankTable title={t('页面访问')} rows={pageRows} total={st.totals.pv} />
        <RankTable title={t('板块与导航点击')} rows={navRows} total={sum(navRows)} />
        <RankTable title={t('旅人点击 Top 20')} rows={(byCat.character ?? []).slice(0, 20)} total={sum(byCat.character ?? [])} />
        <RankTable title={t('秘纹点击 Top 20')} rows={(byCat.pattern ?? []).slice(0, 20)} total={sum(byCat.pattern ?? [])} />
        <RankTable title={t('配队点击 Top 20')} rows={(byCat.team ?? []).slice(0, 20)} total={sum(byCat.team ?? [])} />
      </div>
    </Section>
    <Section title={t('全站数据连接')}>
      <div className="max-w-2xl rounded-xl border border-line bg-panel p-3">
        <p className="mb-2 text-xs leading-relaxed text-dim">{t('填入 Cloudflare Pages 环境变量 STATS_KEY 才能读取全站 KV 汇总（只保存在本机浏览器）。本地 mock 默认密钥为 local-dev 的 local-stats-key。')}</p>
        <div className="flex flex-wrap gap-2"><input aria-label="STATS_KEY" className="h-9 min-w-0 flex-1 basis-48 rounded-md border border-line bg-panel px-2.5 font-mono text-xs" placeholder="STATS_KEY" value={keyInput} onChange={e => setKeyInput(e.target.value)} /><button type="button" className="rounded-md border border-line px-3 py-1.5 text-xs font-semibold hover:border-brand" onClick={() => { const v = keyInput.trim(); setKey(v); try { localStorage.setItem(STATS_KEY_LS, v) } catch { /* ignore */ } void load(v) }}>{t('保存并刷新')}</button></div>
      </div>
    </Section>
  </>
}

export function Stats() {
  return <StatsPanel />
}
