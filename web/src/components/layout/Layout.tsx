import stationMark from '../../station-logo.svg'
import { useEffect } from 'react'
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router'
import { t } from '../../lib/i18n'
import { trackView } from '../../lib/analytics'
import { useAdmin } from '../../lib/useAdmin'
import { useRouteTransitions } from '../../lib/vt'
import { AdminLogin } from './AdminLogin'
import { HeaderControls } from './HeaderControls'
import { cx } from '../ui'

const NAV = [['/', '首页'], ['/characters', '旅人'], ['/patterns', '秘纹'], ['/teams', '配队'], ['/updates', '更新日志'], ['/thanks', '维护人员致谢']]
const navBase = 'flex min-h-9 shrink-0 grow items-center justify-center border-b-2 px-2.5 whitespace-nowrap sm:min-h-9 sm:grow-0 sm:px-3'
const navIdle = 'border-transparent text-dim hover:text-ink'

export function Layout() {
  const { pathname } = useLocation()
  const admin = useAdmin()
  useRouteTransitions()
  useEffect(() => trackView(pathname), [pathname])
  return (
    <div className="flex min-h-screen flex-col">
      <header className="station-head sticky top-0 z-20 border-b-2 border-brand bg-panel">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 sm:gap-x-5 sm:px-4">
          <Link to="/" className="flex h-11 min-w-0 flex-1 items-center gap-2 text-base font-bold whitespace-nowrap sm:flex-none">
            <img src={stationMark} className="shrink-0" alt="" width={32} height={32} loading="eager" decoding="async" />
            <span className="truncate">{t('星塔旅人配队一览')}</span>
          </Link>
          <nav className="order-last flex w-full flex-wrap items-center [scrollbar-width:none] sm:order-none sm:w-auto sm:flex-1" aria-label={t('主导航')}>
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cx(navBase, 'font-bold', isActive ? 'border-brand text-accent' : navIdle)}>
                {t(label)}
              </NavLink>
            ))}
            {admin && (
              <NavLink to="/stats" className={({ isActive }) => cx(navBase, 'font-bold', isActive ? 'border-brand text-accent' : navIdle)}>
                {t('数据统计')}
              </NavLink>
            )}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            <HeaderControls />
            <AdminLogin />
          </div>
        </div>
      </header>
      <main className="station-main mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-5">
        <Outlet />
      </main>
      <footer className="border-t border-line py-5 text-center text-xs text-dim">
        <div className="mx-auto max-w-3xl space-y-1 px-4 leading-relaxed">
          <p>{t('本站为玩家自制的非官方资料整理工具，与游戏官方无任何关联。站内游戏素材（立绘、头像、图标等）版权归原发行商所有，仅用于资料展示，本站不以任何形式盈利，不提供素材下载。如有侵权或不当之处，请联系 3910443008@qq.com，我会立即删除或调整。')}</p>
          <p>{t('使用字体：MiSans，MiSansLatin')}</p>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  )
}
