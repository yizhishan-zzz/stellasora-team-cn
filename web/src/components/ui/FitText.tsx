import { cx } from '.'

/**
 * 单行显示，放不下就缩小字号（纯 CSS：按容器宽度和字数推算）。
 * 中日文按 1 个字宽，其他字符按 0.58 估算。
 */
export function FitText({ text, max, className }: { text: string; max: number; className?: string }) {
  const units = [...text].reduce((n, c) => n + (/[\u2e80-\u9fff\uff00-\uffef]/.test(c) ? 1 : 0.58), 0)
  return (
    <span className={cx('block w-full min-w-0 [container-type:inline-size]', className)} title={text}>
      <span className="block truncate" style={{ fontSize: `clamp(8px, ${(98 / Math.max(units, 1)).toFixed(2)}cqw, ${max}px)` }}>{text}</span>
    </span>
  )
}
