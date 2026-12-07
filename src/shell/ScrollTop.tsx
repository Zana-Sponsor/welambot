import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../app/settings'
import { ArrowUp } from '../components/icons'
import { cx } from '../lib/cx'
import { useReducedMotion } from '../lib/hooks'

/** Near the top again, the button goes. */
const NEAR_TOP = 240
/** A screen worth a way back to its top: one that scrolls a good part of a window (and at least 480px). */
const isLong = (extent: number) => extent >= Math.max(480, window.innerHeight * 0.6)
/** How far down, going back up, it is offered: half a window down, or halfway down a shorter screen. */
const deepEnough = (extent: number) => Math.max(NEAR_TOP + 120, Math.min(window.innerHeight * 0.5, extent * 0.5))
/** Moves smaller than this (a resting finger, a phone's address bar settling) say nothing about the way it goes. */
const JITTER = 6
/** The glide to the top ends by itself; a finger that stops it halfway frees the button after this at most. */
const GLIDE_MS = 1200

/**
 * The way back to the top of a long screen (Posts, Reels, Orders…): a small floating button near the end edge,
 * shown when the person, well down the screen, starts back up; it goes again as they go down, or near the top.
 * A short screen never shows it.
 * A tap glides the screen to its top (at once, with reduced motion) and puts the focus on the screen's title.
 * The window's scroll is read at most once a frame, from a passive listener, so it never slows a scroll down.
 * AppLayout gives it a new key with each screen, so a screen always opens without it.
 */
export function ScrollTop() {
  const { t } = useSettings()
  const reduced = useReducedMotion()
  const [shown, setShown] = useState(false)
  const showing = useRef(false)
  const gliding = useRef(0)

  useEffect(() => {
    let last = window.scrollY
    let frame = 0
    const show = (value: boolean) => {
      showing.current = value
      setShown(value)
    }
    const read = () => {
      frame = 0
      const y = window.scrollY
      if (gliding.current) {
        if (y <= NEAR_TOP || performance.now() > gliding.current) gliding.current = 0
        last = y
        return
      }
      if (y <= NEAR_TOP) {
        last = y
        if (showing.current) show(false)
        return
      }
      const moved = y - last
      if (Math.abs(moved) < JITTER) return
      last = y
      // Down: out of the way. Up, on a long screen: offered once well down it, and kept while the way up goes on.
      const extent = document.documentElement.scrollHeight - window.innerHeight
      const next = moved < 0 && isLong(extent) && (showing.current || y > deepEnough(extent))
      if (next !== showing.current) show(next)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  const toTop = () => {
    gliding.current = performance.now() + GLIDE_MS
    showing.current = false
    setShown(false)
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })
    document.getElementById('screen-title')?.focus({ preventScroll: true })
  }

  return (
    <button
      type="button"
      data-qa="scroll-top"
      data-state={shown ? 'shown' : 'hidden'}
      aria-label={t.common.toTop}
      inert={!shown}
      onClick={toTop}
      className={cx(
        // 44px, the sheets' 12px corners, on the white of a card with an overlay's shadow; 16px from the end edge and
        // the bottom on a phone (above its home bar), 32px from the end edge on a computer (the page's own margin).
        'fixed bottom-[max(16px,env(safe-area-inset-bottom))] end-4 z-[15] inline-flex size-11 items-center justify-center rounded-panel border border-line bg-surface shadow-overlay hover:bg-subtle active:bg-tint lg:bottom-8 lg:end-8',
        'transition-[opacity,translate,background-color] duration-200 ease-soft motion-reduce:transition-none',
        shown ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0',
      )}
    >
      <ArrowUp size={20} className="text-icon" />
    </button>
  )
}
