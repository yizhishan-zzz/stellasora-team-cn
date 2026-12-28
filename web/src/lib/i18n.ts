/**
 * 数据与逻辑一律用中文（流派、潜能名同时是逻辑键），只在显示层翻译。
 * 固定词条在 messages.json（[英文, 日文]），游戏名词和描述在 assets/i18n/<语言>.json。
 */
import dictionary from './messages.json'

export const LANGUAGES = { 'zh-CN': '简体中文', en: 'English', ja: '日本語' } as const
export type Lang = keyof typeof LANGUAGES
const KEY = 'ss_team_language'
const valid = (v: unknown): v is Lang => typeof v === 'string' && Object.hasOwn(LANGUAGES, v)

function detect(): Lang {
  const q = new URLSearchParams(location.search).get('lang')
  let stored: string | null = null
  try {
    stored = localStorage.getItem(KEY)
    if (valid(q)) localStorage.setItem(KEY, q)
  } catch { /* 隐私模式 */ }
  return valid(q) ? q : valid(stored) ? stored : 'zh-CN'
}
export const lang = detect()
document.documentElement.lang = lang

const idx = lang === 'ja' ? 1 : 0
const messages = dictionary.messages as unknown as Record<string, [string, string]>
const statNames = dictionary.statNames as Record<string, string>
const statRe = new RegExp(Object.keys(statNames).sort((a, b) => b.length - a.length).join('|'), 'g')
let names: Record<string, string> = {}
let texts: Record<string, string> = {}

async function loadLanguage(part: 'names' | 'texts') {
  if (lang === 'zh-CN') return
  try {
    // 构建号随每次发布变化；文件名稳定但 URL 版本变化，可放心使用浏览器长效缓存。
    const r = await fetch(`/assets/i18n/${lang}.${part}.json?v=${__SS_BUILD__}`, { cache: 'force-cache' })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const entries = await r.json()
    if (!entries || typeof entries !== 'object' || Array.isArray(entries) || !Object.values(entries).every(v => typeof v === 'string')) {
      throw new Error('翻译词典格式错误')
    }
    if (part === 'names') names = entries
    else texts = entries
  } catch (error) {
    if (part === 'texts') textsReady = undefined
    console.warn('翻译加载失败，相关内容使用中文', { lang, part, error })
  }
}

const namesReady = loadLanguage('names')
let textsReady: Promise<void> | undefined
export function languageReady(withDescriptions: boolean) {
  if (!withDescriptions || lang === 'zh-CN') return namesReady
  textsReady ??= loadLanguage('texts')
  return Promise.all([namesReady, textsReady])
}

/** 界面词条 / 游戏名词；不认识就原样返回 */
export function t(source: string | undefined | null): string {
  const s = String(source ?? '')
  if (lang === 'zh-CN') return s
  return messages[s]?.[idx] ?? names[s] ?? s
}
/** 带占位符的整段游戏描述 */
export const tx = (s: string) => (lang !== 'zh-CN' && texts[s]) || s
/** 整句模板：f('共 {n} 个', { n: 3 }) */
export const f = (source: string, vars: Record<string, string | number>) =>
  t(source).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
/** 描述里填入的参数值：数据里是英文标签 */
export function param(v: string): string | null {
  if (lang === 'zh-CN') return null
  if (/[\u3400-\u9fff]/.test(v)) return t(v)
  if (lang === 'en') return v
  return /[A-Za-z]/.test(v) ? statNames[v] ?? v.replace(statRe, m => statNames[m]) : v
}

export function chooseLanguage(v: Lang) {
  if (v === lang) return
  const url = new URL(location.href)
  try {
    localStorage.setItem(KEY, v)
    url.searchParams.delete('lang')
  } catch {
    url.searchParams.set('lang', v)
  }
  location.replace(url)
}
