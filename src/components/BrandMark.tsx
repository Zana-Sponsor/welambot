import { useState, type ReactNode } from 'react'
import { asset } from '../lib/base'

/**
 * Slots for the official Facebook, Instagram and Telegram marks. Welambot does not redraw other
 * companies' logos: download them from each company's brand resources and save them as
 *   public/brand/facebook-logo.svg        the blue mark, for white backgrounds
 *   public/brand/facebook-logo-white.svg  the white mark, for the blue login button
 *   public/brand/instagram-logo.svg
 *   public/brand/telegram-logo.svg
 * Until a file is there, the slot shows `fallback` (e.g. a sign-in icon) or stays empty, and the text
 * next to it carries the meaning.
 */
export type Brand = 'facebook' | 'facebook-white' | 'instagram' | 'telegram'

const missing = new Set<Brand>()

export function BrandMark({
  brand,
  size,
  className,
  fallback = null,
  lazy = false,
}: {
  brand: Brand
  size: number
  className?: string
  fallback?: ReactNode
  /** Below the fold: load only when scrolled near. */
  lazy?: boolean
}) {
  const [failed, setFailed] = useState(() => missing.has(brand))
  if (failed) return <>{fallback}</>
  return (
    <img
      src={asset(`brand/${brand}-logo.svg`)}
      alt=""
      width={size}
      height={size}
      decoding="async"
      loading={lazy ? 'lazy' : undefined}
      data-qa="brand-mark"
      onError={() => {
        missing.add(brand)
        setFailed(true)
      }}
      className={className}
      style={{ width: size, height: size }}
    />
  )
}
