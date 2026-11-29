import { useState } from 'react'
import { cx } from '../lib/cx'

/** The Welambot mark (PNG, the logo blue with transparency) that holds a picture's place. */
export const MARK_SRC = '/brand/placeholder-mark.png'

/** Pictures that have arrived once in this visit: next time they show at once (from the browser's cache), no fade. */
const arrived = new Set<string>()

type Status = 'loading' | 'ready' | 'failed'

/**
 * A picture from elsewhere (Facebook, our server) in a box whose size the caller fixes, so nothing moves when
 * it arrives. Until then the Welambot mark sits in its place, centred and quiet (30% of the box, 20 to
 * 56px); it stays if the picture cannot come (no connection, the server down, a broken link). A picture that
 * arrives fades in over 200 ms.
 */
export function Picture({
  src,
  alt = '',
  className,
  mark = 'w-[30%] min-w-5 max-w-14',
  lazy = true,
  fill = false,
}: {
  src?: string | null
  alt?: string
  className?: string
  /** Fill the nearest positioned box (a post's framed picture) instead of sizing by `className`. */
  fill?: boolean
  /** Size of the mark in the box: a quarter by default; avatars use more of their circle. */
  mark?: string
  lazy?: boolean
}) {
  const [settled, setSettled] = useState<{ src: string; status: Exclude<Status, 'loading'> } | null>(null)
  const status: Status = !src ? 'failed' : settled?.src === src ? settled.status : arrived.has(src) ? 'ready' : 'loading'
  // Fade only what is arriving now; a picture already seen in this visit is simply there.
  const fade = src && settled?.src === src
  return (
    <span data-qa="picture" data-state={status} className={cx(fill ? 'absolute inset-0' : 'relative', 'block overflow-hidden bg-subtle', className)}>
      <img
        src={MARK_SRC}
        alt=""
        aria-hidden="true"
        draggable={false}
        data-qa="picture-mark"
        className={cx('pointer-events-none absolute inset-0 m-auto aspect-square select-none opacity-[0.22] dark:opacity-[0.4]', mark)}
      />
      {src && status !== 'failed' && (
        <img
          key={src}
          src={src}
          alt={alt}
          loading={lazy ? 'lazy' : undefined}
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={() => {
            arrived.add(src)
            setSettled({ src, status: 'ready' })
          }}
          onError={() => setSettled({ src, status: 'failed' })}
          className={cx('absolute inset-0 size-full object-cover', status === 'ready' ? 'opacity-100' : 'opacity-0', fade && 'transition-opacity duration-200 ease-soft')}
        />
      )}
    </span>
  )
}
