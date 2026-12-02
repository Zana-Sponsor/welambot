import { useId, useLayoutEffect, useRef } from 'react'
import { cx } from '../lib/cx'

/*
 * The one loading sign, used everywhere something has to wait: the Welambot orbit. A soft ring in the brand
 * blue with a comet going round it: its tail rises from nothing and ends in a round head, so the eye follows
 * one bright point. Drawn per size in SVG (the ring's outer edge is the box's edge and its stroke a whole number
 * of pixels, so it is crisp at every size), turned by CSS on its own layer (index.css, .wb-orbit), coloured from
 * the theme, and still (only breathing) when motion is reduced. index.html draws the same orbit, 64 px, around
 * the Welambot mark while the app itself downloads (src/lib/boot.ts).
 *
 * The comet covers three quarters of the ring, in two halves of 135° (an arc under 180° runs one way along its
 * chord, so each fades evenly along it): the tail from 0° (the top) to 135°, from nothing to a quarter; the head
 * from 135° to 270°, from a quarter to full, ending in a round cap.
 */
export function LoaderMark({ size, inverse = false, className }: { size: number; inverse?: boolean; className?: string }) {
  const id = useId().replace(/[^\w-]/g, '')
  // 2 px in buttons and small places, 3 px for a screen and the start-up sign.
  const w = size <= 28 ? 2 : 3
  const c = size / 2
  const r = c - w / 2
  const d = Math.round(r * Math.SQRT1_2 * 1000) / 1000
  const [x0, y0, x1, y1, x2, y2] = [c, c - r, c + d, c + d, c - r, c]
  const arc = `A ${r} ${r} 0 0 1`
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      data-qa="loader"
      className={cx('wb-orbit shrink-0', inverse && 'wb-orbit-inverse', className)}
    >
      <defs>
        <linearGradient id={`${id}t`} gradientUnits="userSpaceOnUse" x1={x0} y1={y0} x2={x1} y2={y1}>
          <stop className="wb-orbit-stop wb-orbit-o0" />
          <stop offset="1" className="wb-orbit-stop wb-orbit-o1" />
        </linearGradient>
        <linearGradient id={`${id}h`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
          <stop className="wb-orbit-stop wb-orbit-o1" />
          <stop offset="1" className="wb-orbit-stop wb-orbit-o2" />
        </linearGradient>
      </defs>
      <circle className="wb-orbit-track" cx={c} cy={c} r={r} fill="none" strokeWidth={w} />
      <g className="wb-orbit-comet" fill="none" strokeWidth={w}>
        <path d={`M ${x0} ${y0} ${arc} ${x1} ${y1}`} stroke={`url(#${id}t)`} />
        <path d={`M ${x1} ${y1} ${arc} ${x2} ${y2}`} stroke={`url(#${id}h)`} />
        <circle className="wb-orbit-head" cx={x2} cy={y2} r={w / 2} />
      </g>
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
      // The same drawing (its gradients keep their names: the original is gone a moment later), with no test names.
      ghost.innerHTML = node.innerHTML.replace(/ data-qa="[^"]*"/g, '')
      Object.assign(ghost.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0', zIndex: '45', pointerEvents: 'none' })
      document.body.append(ghost)
      const remove = () => ghost.remove()
      ghost.animate([{ opacity }, { opacity: 0 }], { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' }).finished.then(remove, remove)
    }
  }, [])
  return (
    <div ref={ref} role="status" data-qa="screen-loader" className={cx('wb-delayed flex flex-col items-center justify-center gap-3 py-16', className)}>
      <LoaderMark size={40} />
      <span className="text-label text-fg-3">{label}</span>
    </div>
  )
}
