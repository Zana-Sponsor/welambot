import { useState } from 'react'
import { asset } from '../lib/base'

/**
 * Slots for the official Facebook and Instagram marks. Welambot does not redraw other
 * companies' logos: download them from Meta's brand resources and save them as
 *   public/brand/facebook-logo.svg        the blue mark, for white backgrounds
 *   public/brand/facebook-logo-white.svg  the white mark, for the blue login button
 *   public/brand/instagram-logo.svg
 * Until a file is there, the slot stays empty and the text next to it carries the meaning.
 */
export type Brand = 'facebook' | 'facebook-white' | 'instagram'

const missing = new Set<Brand>()

export function BrandMark({ brand, size, className }: { brand: Brand; size: number; className?: string }) {
  const [failed, setFailed] = useState(() => missing.has(brand))
  if (failed) return null
  return (
    <img
      src={asset(`brand/${brand}-logo.svg`)}
      alt=""
      width={size}
      height={size}
      decoding="async"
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
