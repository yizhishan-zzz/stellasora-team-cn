import { Link } from 'react-router'
import { t } from '../lib/i18n'

export function NotFound() {
  return (
    <div className="py-24 text-center">
      <p className="text-dim">{t('没有找到这个页面')}</p>
      <Link to="/" className="mt-3 inline-block underline">{t('首页')}</Link>
    </div>
  )
}
