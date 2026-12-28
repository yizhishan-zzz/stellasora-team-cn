import { Link } from 'react-router'
import { t } from '../../lib/i18n'
import type { Pattern } from '../../lib/types'
import { FitText } from '../ui/FitText'
import { ElIcon, Stars, cx } from '../ui'

// 边框颜色按星级：5 星紫青、4 星金、3 星蓝
const FRAME: Record<number, string> = {
  5: 'bg-[linear-gradient(150deg,#c07cf0,#8f9cf5_50%,#6fe0ea)]',
  4: 'bg-[linear-gradient(150deg,#f4a93a,#ffd45c_50%,#ffe9a0)]',
  3: 'bg-[linear-gradient(150deg,#5a8fe0,#8fc4f5)]',
}

/** 仿游戏的秘纹卡：属性角标探出左上角，星级压在封面左下，名字在卡片下方 */
export function DiscCard({ p, max = 15 }: { p: Pattern; max?: number }) {
  return (
    <Link to={`/pattern?id=${p.id}`} data-vt-card="" data-vt-kind="pattern" data-vt-id={p.id} className="group relative block [container-type:inline-size]">
      {p.element && (
        <span className="absolute -top-[4%] -left-[4%] z-10 drop-shadow-[0_2px_2px_rgb(0_0_0/0.35)] [&>img]:size-[26cqw]">
          <ElIcon el={p.element} size={36} />
        </span>
      )}
      <div className={cx('rounded-lg p-[3px] shadow-sm transition-[filter] group-hover:brightness-110', FRAME[p.rarity] ?? FRAME[3])}>
        <div className="relative aspect-square overflow-hidden rounded-[5px] bg-sunk">
          {p.portrait && <img data-vt-media="" src={'/' + p.portrait} alt="" loading="lazy" decoding="async" className="size-full object-cover" />}
          <div className="absolute inset-x-0 bottom-0 bg-[linear-gradient(transparent,rgb(255_255_255/0.75))] px-[3%] pt-[12%] pb-[2%] leading-none">
            <Stars n={p.rarity} className="h-[11cqw] w-auto" />
          </div>
        </div>
      </div>
      <div data-vt-copy=""><FitText text={t(p.name)} max={max} className="mt-1 text-center font-bold" /></div>
    </Link>
  )
}
