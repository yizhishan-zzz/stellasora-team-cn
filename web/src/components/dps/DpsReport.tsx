import { Link } from 'react-router'
import { useData } from '../../lib/data'
import { t } from '../../lib/i18n'
import type { Character, Team } from '../../lib/types'
import { amount, damageLabels } from './DpsPanel'
import { Status } from '../ui'

export function DpsReport({ teams, chars }: { teams: Team[]; chars: Character[] }) {
  const { data, error, retry } = useData(['team-dps-summary'])
  if (!data) return <Status error={error} onRetry={retry} />
  const summaries = data['team-dps-summary'].teams
  const ranked = teams.map(team => ({ team, result: summaries[team.id] }))
    .sort((a, b) => (b.result?.dps ?? 0) - (a.result?.dps ?? 0))
  const names = new Map(chars.map(c => [c.id, t(c.name)]))
  const max = ranked[0]?.result?.dps
  return (
    <>
      <p className="mb-3 text-xs leading-relaxed text-dim">{t('默认配队参数')} · {t('综合参考 DPS')} = {t('倍率推算 DPS')} × {t('社区校准')}。{t('社区校准是对部分队伍的近似修正，仅供比较，实际伤害以游戏为准。')}</p>
      <ol className="divide-y divide-line rounded border border-line bg-panel tabular-nums">
        {ranked.map(({ team, result: r }, i) => (
          <li key={team.id} className="grid items-center gap-3 p-3 lg:grid-cols-[1.1fr_1.6fr_1.1fr] lg:gap-6">
            <div className="min-w-0">
              <Link to={`/team?id=${team.id}`} className="font-bold hover:text-accent"><span className="mr-2 text-dim">#{i + 1}</span>{team.name}</Link>
              <p className="mt-1 text-xs text-dim">{t(team.tags?.element)} · {t(team.tags?.style)}</p>
              {r && <div className="mt-2 h-1 rounded bg-sunk"><div className="h-full rounded bg-brand" style={{ width: `${100 * r.dps / max}%` }} /></div>}
            </div>
            {r ? <>
              <div className="grid grid-cols-2 gap-2 text-xs text-dim">
                <div>{t('综合参考 DPS')}<strong className="block text-lg text-accent">{amount(r.dps)}</strong></div>
                <div>{t('倍率推算 DPS')}<span className="block text-sm text-ink">{amount(r.dps / r.calibration)} × {r.calibration.toFixed(2)}</span></div>
                <div>{t('1 分钟伤害期望')}<b className="block text-ink">{amount(r.dmg60)}</b></div>
                <div>{t('3 分钟伤害期望')}<b className="block text-ink">{amount(r.dmg180)}</b></div>
              </div>
              {r.members?.length ? <ul className="space-y-1 text-xs">
                {r.members.map(m => <li key={m.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">{names.get(m.id) ?? m.id}</span><b>{amount(m.dps)}</b>
                  <span className="text-dim">{t(damageLabels[m.type])} {Math.round(m.share * 100)}%</span>
                </li>)}
              </ul> : <p className="text-xs leading-relaxed text-dim">{t('总览仅保存队伍级结果；进入配队详情可现场计算各成员贡献。')}</p>}
            </> : <span>{t('暂无数据')}</span>}
          </li>
        ))}
      </ol>
    </>
  )
}
