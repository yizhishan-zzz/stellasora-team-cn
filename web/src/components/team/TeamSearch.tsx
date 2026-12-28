import { useId, useState } from 'react'
import { t } from '../../lib/i18n'
import type { Character } from '../../lib/types'
import { ElIcon } from '../ui'

export function TeamSearch({ chars, value, onChange }: {
  chars: Character[]; value: string; onChange: (value: string) => void
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const query = value.trim().toLowerCase()
  const options = chars.filter(c => [c.name, t(c.name)].some(name => name.toLowerCase().includes(query)))
  const visible = open && options.length > 0
  const label = t('搜索旅人、队伍名或预设码')

  function toggle(show: boolean) {
    setOpen(show)
    setActive(-1)
  }

  function select(c: Character) {
    onChange(t(c.name))
    toggle(false)
  }

  return (
    <div className="relative min-w-0 flex-1">
      <input type="search" role="combobox" autoComplete="off" aria-label={label} placeholder={label}
        aria-autocomplete="list" aria-controls={visible ? id : undefined} aria-expanded={visible}
        aria-activedescendant={visible && options[active] ? `${id}-${active}` : undefined}
        className="h-9 w-full rounded-md border border-line bg-panel px-2.5 text-[13px] focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
        value={value} onFocus={() => toggle(true)} onClick={() => toggle(true)} onBlur={() => toggle(false)}
        onChange={e => { onChange(e.target.value); toggle(true) }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' && visible) {
            e.preventDefault()
            toggle(false)
          } else if (e.key === 'Enter') {
            if (visible && options[active]) select(options[active])
            else toggle(false)
          } else if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            const next = e.key === 'ArrowDown' ? (active + 1) % options.length : active <= 0 ? options.length - 1 : active - 1
            setOpen(true)
            setActive(next)
            requestAnimationFrame(() => document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' }))
          }
        }} />
      {visible && (
        <ul id={id} role="listbox" aria-label={t('搜索旅人')}
          className="absolute inset-x-0 top-full z-10 mt-1 max-h-[min(16rem,40dvh)] overflow-y-auto overscroll-contain rounded-md border border-line bg-panel p-1 shadow-lg">
          {options.map((c, i) => (
            <li key={c.id} id={`${id}-${i}`} role="option" aria-selected={active === i}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-[13px] hover:bg-sunk aria-selected:bg-sunk"
              onMouseDown={e => e.preventDefault()} onClick={() => select(c)}>
              <ElIcon el={c.element} size={18} />{t(c.name)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
