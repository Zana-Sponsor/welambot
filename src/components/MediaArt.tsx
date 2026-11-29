import { useId } from 'react'
import { cx } from '../lib/cx'
import type { MediaType } from '../data/store'
import { Play } from './icons'

// Stand-in artwork for demo posts; real posts show their Facebook image here.
const PALETTES: readonly [string, string, string][] = [
  ['#dbe8fb', '#8db3ea', '#1f4f9e'],
  ['#f3e6d8', '#d8aa82', '#7a4b2a'],
  ['#e2efe6', '#97c4a7', '#2e6b4a'],
  ['#ece6f3', '#b9a1d3', '#4f3a73'],
  ['#f7ead9', '#e9b680', '#8c5a24'],
  ['#e4e8ee', '#aab6c6', '#3a475a'],
]

/**
 * `thumb`: a small square at every width (the reply panel), with a smaller play mark. `src`: the post's own
 * picture from Facebook, over the stand-in (which shows while it loads, and stays if it cannot).
 */
export function MediaArt({ seed, type, label, thumb = false, src }: { seed: number; type: MediaType; label: string; thumb?: boolean; src?: string | null }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const palette = PALETTES[seed % PALETTES.length] ?? PALETTES[0]!
  const [light, mid, dark] = palette
  const x = 30 + ((seed * 37) % 100)
  const y = 20 + ((seed * 23) % 60)
  return (
    <div
      role="img"
      aria-label={label}
      className={cx('relative w-full overflow-hidden bg-subtle', thumb ? 'aspect-square' : type === 'reel' ? 'aspect-[4/5] md:aspect-square' : 'aspect-square md:aspect-[16/10]')}
    >
      <svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="absolute inset-0 size-full">
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={light} />
            <stop offset="1" stopColor={mid} />
          </linearGradient>
        </defs>
        <rect width="160" height="100" fill={`url(#g${id})`} />
        <circle cx={x} cy={y} r="34" fill={dark} opacity="0.16" />
        <circle cx={160 - x / 2} cy={100 - y / 3} r="22" fill="#ffffff" opacity="0.35" />
        <rect x="0" y="72" width="160" height="28" fill={dark} opacity="0.12" />
      </svg>
      {src && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={(event) => event.currentTarget.remove()}
          className="absolute inset-0 size-full object-cover"
        />
      )}
      {type === 'reel' && (
        <span
          data-round=""
          className={cx('absolute inset-0 m-auto flex items-center justify-center rounded-full bg-[#10182899] text-white', thumb ? 'size-6' : 'size-8 md:size-12')}
        >
          <Play size={thumb ? 12 : 18} fill="currentColor" />
        </span>
      )}
    </div>
  )
}
