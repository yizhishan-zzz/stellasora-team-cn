/** 英语 / 日语运行时冒烟：node scripts/i18n-smoke.mjs en|ja（需先 build 并运行 5191） */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Window } from 'happy-dom'
const lang = process.argv[2] === 'ja' ? 'ja' : 'en'
const idx = lang === 'ja' ? 1 : 0
const PROJECT = path.resolve(import.meta.dirname, '..')
const BASE = process.env.SS_BASE_URL || 'http://127.0.0.1:8080'
const dictionary = JSON.parse(fs.readFileSync(path.join(PROJECT, 'src/lib/messages.json'), 'utf8'))
const L = key => dictionary.messages[key]?.[idx] ?? key
const WIN = new Window({ url: BASE + '/', width: 1440, height: 1000, settings: { disableJavaScriptFileLoading: true, disableCSSFileLoading: true, disableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true } })
const w = WIN
const nativeFetch = globalThis.fetch.bind(globalThis)
const fetchWrap = (input, init) => nativeFetch(typeof input === 'string' ? new URL(input, BASE).href : input?.url ? new URL(input.url, BASE).href : input, init)
w.fetch = fetchWrap
const globals = ['window','document','navigator','location','history','localStorage','sessionStorage','CustomEvent','Event','MouseEvent','KeyboardEvent','PointerEvent','FocusEvent','InputEvent','Node','Element','HTMLElement','HTMLInputElement','HTMLSelectElement','HTMLTextAreaElement','HTMLButtonElement','HTMLAnchorElement','HTMLDialogElement','HTMLImageElement','HTMLCanvasElement','File','FileList','FileReader','FormData','Image','getComputedStyle','requestAnimationFrame','cancelAnimationFrame','ResizeObserver','MutationObserver','DOMParser','CSS','SVGElement','DOMException','MediaQueryList']
Object.defineProperty(globalThis, 'window', { value: w, configurable: true }); Object.defineProperty(globalThis, 'self', { value: w, configurable: true })
for (const k of globals) { try { const v = typeof w[k] === 'function' && /^(getComputedStyle|requestAnimationFrame|cancelAnimationFrame|atob|btoa)$/.test(k) ? w[k].bind(w) : w[k]; Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }) } catch { /* ignore */ } }
globalThis.fetch = fetchWrap; w.matchMedia = w.matchMedia.bind(w); w.scrollTo = () => {}
if (process.env.SS_SMOKE_DEBUG) { w.console.error = (...a) => console.error('BROWSER_ERROR', ...a.map(String)); w.addEventListener('unhandledrejection', e => console.error('UNHANDLED', String(e.reason))) }
w.localStorage.setItem('ss_team_language', lang); w.localStorage.setItem('ss_stats_key', 'local-stats-key')
if (!w.ResizeObserver) w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
w.Element.prototype.animate = () => ({ finished: Promise.resolve(), cancel() {} })
const fakeCtx = canvas => new Proxy({ canvas, font: '', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, textAlign: 'left', textBaseline: 'alphabetic' }, { get(t, p) { if (p in t) return t[p]; if (p === 'measureText') return text => ({ width: String(text).length * 7 }); if (p === 'createLinearGradient' || p === 'createRadialGradient' || p === 'createPattern') return () => ({ addColorStop() {} }); if (p === 'getImageData' || p === 'createImageData') return (x, y, ww, hh) => ({ data: new Uint8ClampedArray(Math.max(1, ww * hh * 4)), width: ww, height: hh }); if (p === 'isPointInPath' || p === 'isPointInStroke') return () => false; if (p === 'getLineDash') return () => []; return () => {} }, set(t, p, v) { t[p] = v; return true } })
w.HTMLCanvasElement.prototype.getContext = function () { this.__ctx ??= fakeCtx(this); return this.__ctx }
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(label, fn, timeout = 15000) { const t0 = Date.now(); let last; while (Date.now() - t0 < timeout) { try { const v = await fn(); if (v) return v } catch (e) { last = e } await sleep(40) } throw new Error('waitFor ' + label + (last ? ': ' + last.message : '')) }
const q = sel => w.document.querySelector(sel), qa = sel => [...w.document.querySelectorAll(sel)]
const text = el => (el?.textContent || '').replace(/\s+/g, ' ').trim(), body = () => text(w.document.body)
function clickButton(label, scope = w.document) { const b = [...scope.querySelectorAll('button')].find(x => text(x).includes(label) || (x.getAttribute('aria-label') || '').includes(label)); if (!b) throw new Error('button not found: ' + label); b.click(); return b }
function setValue(el, value) { let proto = Object.getPrototypeOf(el), desc; while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, 'value'))) proto = Object.getPrototypeOf(proto); desc.set.call(el, value); el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })) }
async function openVia(href, pathname) {
  await waitFor('transition idle before ' + pathname, () => !q('main.vt-module-enter') && !q('header.station-head.vt-header-enter') && !q('main.vt-module-leave') && !q('.vt-leave'), 5000).catch(() => {})
  await sleep(70)
  const a = w.document.createElement('a'); a.href = href; a.style.display = 'none'; w.document.body.appendChild(a); a.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
  await waitFor('route ' + pathname, () => w.location.pathname === pathname); await sleep(100); a.remove()
  await waitFor('transition settle ' + pathname, () => !q('main.vt-module-enter') && !q('header.station-head.vt-header-enter') && !q('main.vt-module-leave'), 6000).catch(() => {})
  await sleep(80)
}
const results = []
function check(name, ok, detail = '') { results.push({ name, ok: !!ok }); if (!ok) throw new Error('CHECK FAILED: ' + name + (detail ? ' — ' + detail : '')) }
try {
  const root = w.document.createElement('div'); root.id = 'root'; w.document.body.appendChild(root)
  const dist = path.join(PROJECT, 'dist'), html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8'), entry = /src="(\/static\/index-[^"]+\.js)"/.exec(html)?.[1]
  await import(pathToFileURL(path.join(dist, entry.slice(1))).href)
  await waitFor('home', () => qa('.portal-gallery a').length === 6); await sleep(500)
  check('document lang=' + lang, w.document.documentElement.lang === lang)
  const nav = qa('nav a').map(a => text(a))
  check('首页导航完整翻译', ['首页','旅人','秘纹','配队','更新日志','维护人员致谢'].every(k => nav.includes(L(k))), nav.join(' | '))
  if (lang === 'ja') check('日文术语：角色使用「巡遊者」、队伍使用「編成」', nav.includes('巡遊者') && !nav.includes('旅人') && nav.includes('編成'), nav.join(' | '))
  check('首页标题翻译', text(q('.portal-art h1')) === L('星塔旅人配队一览'), text(q('.portal-art h1')))
  const firstTitle = q('.portal-gallery a')?.getAttribute('title') || ''
  check('首页旅人名字走共享翻译', /[\u3400-\u9fff]/.test(firstTitle) === (lang === 'ja'), firstTitle)
  check('首页属性徽标翻译', q('.portal-el-badge img')?.getAttribute('title') === L('水'), q('.portal-el-badge img')?.getAttribute('title'))

  await openVia('/character?id=hualing', '/character')
  await waitFor('character detail', () => body().includes(L('基础数值')) && q('input[type="range"]'))
  check('旅人基础数值标题与滑条说明翻译', body().includes(L('拖动等级条查看各等级数值；Lv.10、20…80 的突破加值已自动并入对应等级及之后的数值。')) && !body().includes('拖动等级条查看各等级数值'))
  check('静态星级 alt 翻译', q('img[src*="/assets/img/ui/star-5.png"]')?.getAttribute('alt') === L('{n}星').replace('{n}', '5'), q('img[src*="/assets/img/ui/star-5.png"]')?.getAttribute('alt'))
  const range = q('input[type="range"]'); setValue(range, '90'); await sleep(100)
  check('突破累计说明整句模板翻译', body().includes(L('截至当前等级已累计突破加值（共 {n} 次）：生命 +{hp} · 攻击 +{atk} · 防御 +{def}').replace('{n}','8').replace('{hp}','29973').replace('{atk}','4348').replace('{def}','0')))
  check('突破表头翻译', body().includes(L('突破等级')) && body().includes(L('查看每次突破的具体加值')))

  await openVia('/thanks', '/thanks'); await waitFor('thanks page', () => qa('[data-thanks-avatar]').length >= 1); await sleep(700)
  check('致谢独立页标题与提示翻译', text(q('h1')) === L('维护人员致谢') && body().includes(L('点击头像查看维护人员信息')) && !body().includes('点击头像查看维护人员信息'))
  q('[data-thanks-avatar]').click(); await waitFor('thanks detail', () => q('[data-testid="thanks-detail"]'))
  check('致谢详情关闭按钮无障碍文案翻译', q('[data-testid="thanks-detail"] button')?.getAttribute('aria-label') === L('关闭详情'))
  clickButton(L('关闭详情'))

  // 管理台译文
  clickButton(L('管理员登录')); await waitFor('login', () => q('dialog input[type="password"]'))
  setValue(q('dialog input[type="password"]'), process.env.SS_ADMIN_PASSWORD || ''); q('dialog form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }))
  await waitFor('admin', () => w.sessionStorage.getItem('ss_admin_session') === '1')
  clickButton(L('管理台')); await waitFor('admin panel', () => q('#admin-heading'))
  check('管理台标题/页签/令牌说明翻译', text(q('#admin-heading')) === L('站内编辑台') && body().includes(L('管理 API 令牌')) && body().includes(L('保存即写入数据源：配队走 D1，图鉴 / 日志走站内数据 API，公开页面即时更新。')))
  q('[data-admin-tab="characters"]').click(); await waitFor('char list', () => q('[data-testid="admin-character-list"]'))
  check('图鉴筛选与占位翻译', body().includes(L('全部旅人')) && body().includes(L('尚未配置')) && q('input[type="search"]')?.getAttribute('placeholder') === L('搜索旅人名称 / 属性 / ID'))
  q('[data-char-id="hualing"]').click(); await waitFor('skills editor', () => q('section[aria-label="' + L('技能加点编辑') + '"]'))
  check('编辑台加强状态开关翻译', q('[data-testid="admin-strengthened"]')?.textContent.trim() === L('未加强') && q('[data-testid="admin-strengthened"]')?.getAttribute('title') === L('点击切换加强状态，保存后公开图鉴与详情立即生效') && body().includes(L('加强状态')))
  check('技能加点编辑器翻译', body().includes(L('一键设置')) && body().includes(L('＋ 添加流派')) && body().includes(L('保存技能加点')))
  clickButton(L('纹章配置'), q('[role="tablist"]')); await waitFor('emblems editor', () => q('section[aria-label="' + L('纹章配置编辑') + '"]'))
  const optgroups = qa('select[aria-label*="' + L('词条') + '"] optgroup').map(o => o.getAttribute('label'))
  check('纹章属性分组/按钮翻译', ['基础','大基础','暴击','伤害','特殊'].every(g => optgroups.includes(L(g))) && body().includes(L('应用到其它等级')), optgroups.join(','))
  clickButton(L('关闭'), q('#admin-heading').closest('div.sticky'))

  // 统计页
  await waitFor('admin panel closed', () => !q('#admin-heading'))
  await openVia('/stats', '/stats')
  await waitFor('stats', () => w.location.pathname === '/stats' && q('[data-testid="stats-heatmap"]'), 15000); await sleep(150)
  check('统计页指标/图表/导出翻译', text(q('h1')) === L('数据统计') && body().includes(L('导出 CSV')) && body().includes(L('今日访问')) && body().includes(L('访问热力图')) && body().includes(L('旅人点击 Top 20')))
  const heatTitle = q('[data-testid="stats-heatmap"] [data-date="2026-12-28"]')?.getAttribute('title') || ''
  const expectedTitle = L('{date}：{n} 次访问').replace('{date}', '2026-12-28').replace('{n}', '0')
  check('统计热力图 title 模板翻译', (lang === 'en' ? /^2026-12-28: \d+ visits$/ : /^2026-12-28：\d+回訪問$/).test(heatTitle), heatTitle)
  check('统计页头/列表名称走翻译', body().includes(L('页面访问')) && !body().includes('今日访问'))

  // DPS 新界面
  await openVia('/team?id=t_mu104g5htvjx', '/team'); await waitFor('team', () => body().includes(L('DPS 估算（理论推测）')), 15000); await sleep(200)
  clickButton(L('调整参数与查看伤害明细')); await waitFor('dps calc', () => body().includes(L('主位秘纹 · 协奏效果加成')), 15000); await sleep(500)
  const dpsText = body()
  check('DPS 天赋/协奏/审计新条目翻译', ['天赋','主位秘纹 · 协奏效果加成','天赋按旅人独立选择 0–5 档，默认 0 档不计任何天赋效果。每提升 1 档，按顺序完整点亮 1 项天赋：立即获得该项的主动效果及 10 个被动节点（基础攻防血、攻击%、属性伤、技能/绝招伤害等）。','三个主位各有两套独立协奏，主旋律与主位协奏在没有特殊说明时都是给全队的效益，按文本描述作用于全队或指定的元素、职业、站位等对象；只有明确写「自身」的词条才仅归该主位对应的旅人。自动档固定为 Lv.0，所有主位协奏默认也是 Lv.0，不计任何协奏加成；需要计入时请手动指定 1 级到满级，全部已解析的协奏加成（含触发/叠层型词条）都会计入符合对象的面板与 DPS。','全队与音符','队友加成','仆从继承','额外倍率机制','天赋条件审计'].every(k => dpsText.includes(L(k))) && !dpsText.includes('主位秘纹 · 协奏效果加成'))
  check('天赋五档下拉完整翻译', qa('select[aria-label^="' + L('天赋') + ' · "]').length === 3 && [...q('select[aria-label^="' + L('天赋') + ' · "]').options].map(o => o.textContent).join('|') === [0,1,2,3,4,5].map(n => L('{n} 档').replace('{n}', n)).join('|'))
  check('DPS 主位协奏名称/状态本地化', dpsText.includes(L('已生效')) || dpsText.includes(L('未生效')) || dpsText.includes(L('自动')))
  check('DPS 脚本运行期无中文键泄漏', !dpsText.includes('尚未点亮') && !dpsText.includes('每秒倍率'))
  console.log('PASS ' + lang + ' ' + results.length + ' checks')
  for (const r of results) console.log('  ✓ ' + r.name)
} catch (e) { console.error('FAILED ' + lang + ' after ' + results.length + ' checks: ' + (e?.stack || e)); if (process.env.SS_SMOKE_DEBUG) console.error('BODY:', body().slice(-1800)); process.exitCode = 1 } finally { try { w.close() } catch { /* ignore */ } process.exit(process.exitCode || 0) }
