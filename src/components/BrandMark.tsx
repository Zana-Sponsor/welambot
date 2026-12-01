import { useState, type ReactNode } from 'react'
import { asset } from '../lib/base'

/**
 * Slots for the official marks of Welambot's partners (Facebook, Instagram, Meta, FastPay) and Telegram.
 * Welambot does not redraw other companies' logos: they are the companies' own files, saved as
 *   public/brand/facebook-logo.png        the blue mark (in place), for white buttons and chips
 *   public/brand/instagram-logo.png       the gradient glyph (the file the owner gave, made 128 px)
 *   public/brand/meta-logo.png            the blue infinity (the owner's file, its margins trimmed, 160 px wide)
 *   public/brand/fastpay-logo.png         the pink square mark (the owner's file, made 128 px)
 *   public/brand/telegram-logo.svg
 * Until a file is there, the slot shows `fallback` (e.g. a sign-in icon) or stays empty, and the text
 * next to it carries the meaning.
 */
export type Brand = 'facebook' | 'instagram' | 'meta' | 'fastpay' | 'telegram'

const FILES: Record<Brand, string> = {
  facebook: 'brand/facebook-logo.png',
  instagram: 'brand/instagram-logo.png',
  meta: 'brand/meta-logo.png',
  fastpay: 'brand/fastpay-logo.png',
  telegram: 'brand/telegram-logo.svg',
}

const missing = new Set<Brand>()

export function BrandMark({
  brand,
  size,
  height = size,
  className,
  fallback = null,
  lazy = false,
  fluid = false,
}: {
  brand: Brand
  /** Its width; a mark wider than tall (Meta's) is given a smaller `height`, and fits in without stretching. */
  size: number
  height?: number
  className?: string
  fallback?: ReactNode
  /** Below the fold: load only when scrolled near. */
  lazy?: boolean
  /** Sized by its `className` (a size per screen), `size` and `height` giving only its proportions. */
  fluid?: boolean
}) {
  const [failed, setFailed] = useState(() => missing.has(brand))
  if (failed) return <>{fallback}</>
  return (
    <img
      src={asset(FILES[brand])}
      alt=""
      width={size}
      height={height}
      decoding="async"
      loading={lazy ? 'lazy' : undefined}
      data-qa="brand-mark"
      onError={() => {
        missing.add(brand)
        setFailed(true)
      }}
      className={className}
      style={fluid ? { objectFit: 'contain' } : { width: size, height, objectFit: 'contain' }}
    />
  )
}
