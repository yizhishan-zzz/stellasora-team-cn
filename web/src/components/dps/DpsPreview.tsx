import { useState } from 'react'
import { useData } from '../../lib/data'
import { DPS_FILES, calculatorFor, initialState, type DpsData } from '../../lib/dps'
import type { Team } from '../../lib/types'
import { DpsTotals } from './DpsPanel'
import { Status } from '../ui'

function LivePreview({ data, team }: { data: DpsData; team: Team }) {
  const [calc] = useState(() => calculatorFor(data))
  const [st] = useState(() => initialState(calc, team))
  // 与 FullCalculator 的展开初始状态完全是同一套输入；未做任何编辑时两边结果必然一致。
  const r = calc.compute(team, st, false)
  return <DpsTotals result={r} calibration={r.rows[0]?.calibration ?? 1} />
}

/**
 * 收起状态的实时 DPS 预览。
 * 与展开后的 FullCalculator 共用同一份 DPS_FILES、同一引擎和同一个本机保存状态（initialState），
 * 不再用另一份静态 summary 冒充“当前队伍 DPS”，因此点开前后（以及刷新后）数值保持一致。
 */
export default function DpsPreview({ team }: { team: Team }) {
  const { data, error, retry } = useData(DPS_FILES)
  return data ? <LivePreview data={data} team={team} /> : <Status error={error} onRetry={retry} />
}
