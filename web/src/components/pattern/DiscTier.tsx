import { t } from '../../lib/i18n'

const finishes: Record<number, { edge: string; base: string; shine: string; hub: string; center: string; ink: string }> = {
  5: { edge: '#7947ad', base: '#956bff', shine: '#ec99fb', hub: '#e3dbdf', center: '#cdb5eb', ink: '#592080' },
  4: { edge: '#974d20', base: '#ff934c', shine: '#ffdc7b', hub: '#f7ebbf', center: '#f1d5a7', ink: '#7c350e' },
  3: { edge: '#24749c', base: '#75cbef', shine: '#a3f4ff', hub: '#dedde3', center: '#abcdf3', ink: '#094979' },
}

export function DiscTier({ rarity, tier }: { rarity: number; tier: number }) {
  const { edge, base, shine, hub, center, ink } = finishes[rarity]
  const label = `${t('秘纹阶数')} ${tier}`
  return (
    <span role="img" aria-label={label} title={label} className="relative block h-12 w-14 drop-shadow-[0_2px_1px_#14204a40]">
      <span className="absolute top-0.5 left-0.5 size-[42px] rounded-full border-2 shadow-[inset_0_0_0_2px_#ffffff40]"
        style={{
          borderColor: edge,
          background: `radial-gradient(circle, ${center} 11%, ${hub} 14% 33%, #fff4 36%, transparent 66%),
            repeating-conic-gradient(from 15deg, #ffffff1a 0deg 30deg, transparent 30deg 60deg),
            repeating-conic-gradient(${base}, ${base} 48deg, ${shine} 68deg 84deg, ${base} 180deg)`,
        }} />
      <svg aria-hidden="true" className="absolute inset-0 size-full" viewBox="0 0 56 48">
        <text x={tier === 1 ? 38 : 44} y="42" textAnchor="middle" fontFamily="Times New Roman, serif" fontSize="26" fontWeight="bold"
          textLength={[8, 14, 20, 20, 16, 20][tier - 1]} lengthAdjust="spacingAndGlyphs"
          fill="white" stroke={ink} strokeWidth="4" strokeLinejoin="round" paintOrder="stroke fill">
          {['I', 'II', 'III', 'IV', 'V', 'VI'][tier - 1]}
        </text>
      </svg>
    </span>
  )
}
