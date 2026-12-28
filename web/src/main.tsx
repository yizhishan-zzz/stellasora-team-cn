import { lazy, Suspense, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, redirect, RouterProvider } from 'react-router'
import { Layout } from './components/layout/Layout'
import { startAnalytics } from './lib/analytics'
import { t } from './lib/i18n'
// 首页是首个入口直接打包；其余页面按路由拆包，手机和桌面都先渲染导航与首页，不等待统计/图鉴/编辑器代码。
import { Home } from './pages/Home'
import { NotFound } from './pages/NotFound'
import './index.css'
import './vt.css'

const Characters = lazy(() => import('./pages/Characters').then(m => ({ default: m.Characters })))
const Character = lazy(() => import('./pages/Character').then(m => ({ default: m.Character })))
const Patterns = lazy(() => import('./pages/Patterns').then(m => ({ default: m.Patterns })))
const Pattern = lazy(() => import('./pages/Pattern').then(m => ({ default: m.Pattern })))
const Teams = lazy(() => import('./pages/Teams').then(m => ({ default: m.Teams })))
const Team = lazy(() => import('./pages/Team').then(m => ({ default: m.Team })))
const Updates = lazy(() => import('./pages/Updates').then(m => ({ default: m.Updates })))
const Stats = lazy(() => import('./pages/Stats').then(m => ({ default: m.Stats })))
const Thanks = lazy(() => import('./pages/Thanks').then(m => ({ default: m.Thanks })))

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div role="status" aria-live="polite" className="mx-auto max-w-3xl px-4 py-16 text-center text-sm text-dim"><span className="station-route-loading" aria-hidden="true" />{t('加载中')}</div>}>{children}</Suspense>
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/characters', element: <Page><Characters /></Page> },
      { path: '/character', element: <Page><Character /></Page> },
      { path: '/patterns', element: <Page><Patterns /></Page> },
      { path: '/pattern', element: <Page><Pattern /></Page> },
      { path: '/teams', element: <Page><Teams /></Page> },
      { path: '/dps-report', element: <Page><Teams report /></Page> },
      { path: '/team', element: <Page><Team /></Page> },
      { path: '/updates', element: <Page><Updates /></Page> },
      { path: '/stats', element: <Page><Stats /></Page> },
      { path: '/thanks', element: <Page><Thanks /></Page> },
      {
        // 旧链接 xxx.html?id= 继续可用
        path: '*',
        loader: ({ request }) => {
          const url = new URL(request.url)
          if (!url.pathname.endsWith('.html')) return null
          return redirect(url.pathname.replace(/(\/index)?\.html$/, '') + url.search || '/')
        },
        element: <NotFound />,
      },
    ],
  },
])

startAnalytics()
document.title = t('星塔旅人配队一览')
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />)
