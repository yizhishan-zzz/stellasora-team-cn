import type { ReactNode } from 'react'

const num = (s: ReactNode, key: number) => <b key={key} className="font-semibold text-[#b85c00] dark:text-[#f0a44b]">{s}</b>

export function RichText({ text, value, series }: { text: string; value?: (n: number) => string | undefined; series?: (i: number) => string | undefined }) {
  let si = 0
  const re = /(&Param\d+&|\{\d+\}|@@[^@]+@@|[0-9.]+%(?:\/[0-9.]+%)+)/
  return (
    <>
      {text.split(re).map((seg, i) => {
        if (i % 2 === 0) return seg
        if (seg.startsWith('@@')) return <span key={i} className="font-medium text-[#0b7a8a] dark:text-[#5cc4d1]">{seg.slice(2, -2)}</span>
        if (/^(&|\{)/.test(seg)) return num(value?.(Number(seg.replace(/\D/g, ''))) ?? seg, i)
        return series ? num(series(si++) ?? seg, i) : seg
      })}
    </>
  )
}
