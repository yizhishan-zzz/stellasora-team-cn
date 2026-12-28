import trekkerIcon from '../../assets/home/trekker.webp'
import discIcon from '../../assets/home/disc.webp'
import teamIcon from '../../assets/home/team.webp'
import newsIcon from '../../assets/home/news.webp'
import { Link } from 'react-router'
import { t } from '../../lib/i18n'
import type { Character, Pattern } from '../../lib/types'
import { ElIcon } from '../ui'
import './portal.css'

interface HeroProps {
  chars: Character[]
  patterns: Pattern[]
  teamCount: number
  updates: { title: string; date: string }[]
}

export function Hero({ chars, patterns, teamCount, updates }: HeroProps) {
  const featuredNames = ['薇洛(盛夏)', '菈露(圣夜)', '小禾(圣夜)', '小禾', '尘沙(源初)', '乙叶']
  const normName = (s: string) => String(s || '').replace(/[（(]/g, '(').replace(/[）)]/g, ')').replace(/\s+/g, '')
  const byName = new Map(chars.map(c => [normName(c.name), c]))
  const featured = featuredNames.map(n => byName.get(normName(n))).filter((c): c is Character => !!c && !!(c as Character).portrait)
  const newest = featured.length ? featured : chars.filter(c => c.portrait).sort((a, b) => b.sid - a.sid).slice(0, 6)
  const links = [
    { to: '/characters', title: '旅人图鉴', caption: 'TREKKERS', image: trekkerIcon },
    { to: '/patterns', title: '秘纹图鉴', caption: 'DISCS', image: discIcon },
    { to: '/teams', title: '配队方案', caption: 'TEAMS', image: teamIcon },
    { to: '/updates', title: '更新日志', caption: 'UPDATES', image: newsIcon },
  ]
  return (
    <div className="portal">
      <section className="portal-art">
        <h1>{t('星塔旅人配队一览')}</h1>
        <div className="portal-gallery">
          {newest.map((c, i) => (
            <Link key={c.id} to={'/character?id=' + c.id} title={t(c.name)}>
              <img className="portal-portrait" src={'/' + c.portrait} alt={t(c.name)} loading={i === 0 ? 'eager' : 'lazy'} decoding="async" fetchPriority={i === 0 ? 'high' : undefined} />
              <span className="portal-el-badge"><ElIcon el={c.element} size={24} /></span>
            </Link>
          ))}
        </div>
        <div className="portal-stats">
          <Link to="/characters">{t('旅人')} <b>{chars.length}</b></Link>
          <Link to="/patterns">{t('秘纹')} <b>{patterns.length}</b></Link>
          <Link to="/teams">{t('配队')} <b>{teamCount}</b></Link>
        </div>
      </section>
      <section className="portal-news">
        <div className="news-heading">
          <h2>{t('更新日志')}</h2>
          <Link to="/updates">{t('查看全部')}<span aria-hidden="true" className="portal-arrow" /></Link>
        </div>
        <div className="news-ribbon" aria-hidden="true">NEWS</div>
        {updates.map(({ title, date }, i) => (
          <Link className="news-line" key={i} to="/updates">
            <span title={title}>{title}</span><time>{date}</time>
          </Link>
        ))}
      </section>
      <div className="wiki-links">
        {links.map(({ to, title, caption, image }) => (
          <Link key={to} to={to}>
            <img src={image} alt="" loading="lazy" decoding="async" />
            <span>{t(title)}<small aria-hidden="true">{caption}</small></span>
          </Link>
        ))}
      </div>
    </div>
  )
}
