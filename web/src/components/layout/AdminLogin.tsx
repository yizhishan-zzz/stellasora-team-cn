import { useLocation } from 'react-router'
import { lazy, Suspense, useRef, useState, type FormEvent } from 'react'
import { t } from '../../lib/i18n'
import { isAdmin, setAdmin, verifyPassword } from '../../lib/auth'
import { cx } from '../ui'

const AdminPanel = lazy(() => import('../admin/AdminPanel'))
import type { AdminKind } from '../admin/AdminPanel'

const btn = 'h-11 shrink-0 rounded-sm border border-line bg-panel px-3 text-xs whitespace-nowrap hover:border-brand hover:text-accent sm:h-8 sm:px-2.5'

export function AdminLogin() {
  const { pathname, search } = useLocation()
  const teamId = pathname === '/team' ? new URLSearchParams(search).get('id') : null
  const charId = pathname === '/character' ? new URLSearchParams(search).get('id') : null
  const initialKind: AdminKind = pathname === '/updates' ? 'updates' : pathname === '/characters' || pathname === '/character' ? 'characters' : 'preset-teams'
  const [admin, setState] = useState(isAdmin)
  const [editing, edit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const form = e.currentTarget
    const result = await verifyPassword(String(new FormData(form).get('password') ?? ''))
    setBusy(false)
    if (!dialog.current?.open) return
    if (result !== 'ok') { setError(result === 'wrong' ? '密码错误' : '数据加载失败'); form.reset(); return }
    setAdmin(true)
    setState(true)
    dialog.current?.close()
  }

  if (admin) {
    return (
      <span className="flex items-center gap-1">
        <button type="button" className={cx(btn, 'text-accent')} onClick={() => edit(true)}>{t(teamId ? '编辑配队' : pathname === '/updates' ? '编辑日志' : '管理台')}</button>
        <button type="button" className={btn} onClick={() => { edit(false); setAdmin(false); setState(false) }}>{t('退出')}</button>
        {editing && <Suspense fallback={<span>{t('加载中')}</span>}><AdminPanel initialKind={initialKind} teamId={teamId} charId={charId} close={() => edit(false)} /></Suspense>}
      </span>
    )
  }
  return (
    <>
      <button type="button" className={cx(btn, 'max-sm:w-11 max-sm:px-0')} aria-label={t('管理员登录')} title={t('管理员登录')} disabled={busy} onClick={() => { setError(''); dialog.current?.showModal() }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mx-auto size-4 sm:hidden">
          <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
        <span className="max-sm:hidden">{t('管理员登录')}</span>
      </button>
      <dialog ref={dialog} className="m-auto w-[min(20rem,calc(100vw-2rem))] rounded-lg border border-line bg-panel p-4 text-ink backdrop:bg-black/40">
        <form onSubmit={submit}>
          <label className="block font-bold">
            {t('管理员登录')}
            <input type="password" name="password" required autoFocus autoComplete="current-password" placeholder={t('请输入管理员密码')}
              className="mt-3 block h-9 w-full rounded-sm border border-line bg-panel px-2.5 text-sm font-normal focus:border-brand focus:outline-none" />
          </label>
          <p role="alert" className="min-h-5 pt-1 text-xs text-[#d1435b]">{error && t(error)}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className={btn} onClick={() => dialog.current?.close()}>{t('取消')}</button>
            <button type="submit" disabled={busy} className={cx(btn, '!border-brand !bg-brand font-semibold !text-white')}>{t('登录')}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
