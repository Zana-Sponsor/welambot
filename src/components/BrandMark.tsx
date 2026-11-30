import { useState, type ReactNode } from 'react'
import { asset } from '../lib/base'

/**
 * Slots for the official Facebook, Instagram and Telegram marks. Welambot does not redraw other companies'
 * logos: they are the companies' own files, saved as
 *   public/brand/facebook-logo.png        the blue mark (in place), for white buttons and chips
 *   public/brand/instagram-logo.png       the gradient glyph (the file the owner gave, made 128 px)
 *   public/brand/telegram-logo.svg
 * Until a file is there, the slot shows `fallback` (e.g. a sign-in icon) or stays empty, and the text
 * next to it carries the meaning.
 */
export type Brand = 'facebook' | 'instagram' | 'telegram'

const FILES: Record<Brand, string> = {
  facebook: 'brand/facebook-logo.png',
  instagram: 'brand/instagram-logo.png',
  telegram: 'brand/telegram-logo.svg',
}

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
      src={asset(FILES[brand])}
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
