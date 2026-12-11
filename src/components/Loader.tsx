import { useLayoutEffect, useRef } from 'react'
import { cx } from '../lib/cx'
import { MOTION } from '../lib/motion'

/*
 * The one loading sign, used everywhere something has to wait: a thin ring with a quarter of it drawn in the
 * brand blue, turning (index.css, .wb-ring). One flat colour and two circles, so it costs nothing to draw and is
 * crisp at every size (the ring's outer edge is the box's edge and its stroke a whole number of pixels); coloured
 * from the theme, and still (only breathing) when motion is reduced. index.html draws the same ring, 56 px, around
 * the Welambot mark while the app itself downloads (src/lib/boot.ts).
 */
export function LoaderMark({ size, inverse = false, className }: { size: number; inverse?: boolean; className?: string }) {
  // 2 px in buttons and small places, 3 px for the start-up sign.
  const w = size <= 28 ? 2 : 3
  const c = size / 2
  const r = c - w / 2
  const round = Math.round(2 * Math.PI * r * 1000) / 1000
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      data-qa="loader"
      className={cx('wb-ring shrink-0', inverse && 'wb-ring-inverse', className)}
    >
      <circle className="wb-ring-track" cx={c} cy={c} r={r} fill="none" strokeWidth={w} />
      <circle className="wb-ring-arc" cx={c} cy={c} r={r} fill="none" strokeWidth={w} strokeDasharray={`${Math.round(round * 0.28 * 1000) / 1000} ${round}`} />
    </svg>
  )
}

/**
 * A screen or a part of one that is loading. It appears only after a moment, so a quick load never flashes
 * it, and it tells screen readers what is happening. When what it waited for arrives it does not vanish: a
 * picture of it stays in its place over the new content for a moment and fades away (nothing at all if it had
 * not appeared yet, or with reduced motion).
 */
export function ScreenLoader({ label, className }: { label: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    return () => {
      const opacity = node?.isConnected ? Number.parseFloat(getComputedStyle(node).opacity) : 0
      if (!node || !(opacity > 0.05) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
      const box = node.getBoundingClientRect()
      const ghost = document.createElement('div')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.className = node.className.replace('wb-delayed', '')
      // The same drawing, with no test names.
      ghost.innerHTML = node.innerHTML.replace(/ data-qa="[^"]*"/g, '')
      Object.assign(ghost.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0', zIndex: '45', pointerEvents: 'none' })
      document.body.append(ghost)
      const remove = () => ghost.remove()
      ghost.animate([{ opacity }, { opacity: 0 }], { duration: MOTION.loaded.ms, easing: MOTION.loaded.easing, fill: 'forwards' }).finished.then(remove, remove)
    }
  }, [])
  return (
    <div ref={ref} role="status" data-qa="screen-loader" className={cx('wb-delayed flex flex-col items-center justify-center gap-2.5 py-14', className)}>
      <LoaderMark size={24} />
      <span className="text-caption text-fg-3">{label}</span>
    </div>
  )
}
