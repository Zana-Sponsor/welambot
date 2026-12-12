import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mq = window.matchMedia(query)
      mq.addEventListener('change', onChange)
      return () => mq.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}

export const DESKTOP_QUERY = '(min-width: 1024px)'

export function useIsDesktop(): boolean {
  return useMediaQuery(DESKTOP_QUERY)
}

export function useReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)')
}

/** True once the page has scrolled past a few pixels. Reads scroll position at most once per frame. */
export function useScrolled(threshold = 4): boolean {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    let frame = 0
    const read = () => {
      frame = 0
      setScrolled(window.scrollY > threshold)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    read()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [threshold])
  return scrolled
}

/** How long a button that leaves for another site (Facebook's sign-in) stays busy if the browser never goes. */
const LEAVING_MS = 15_000

/**
 * A tap that leaves the app for another site (Facebook's or Instagram's sign-in): which of the screen's buttons set
 * it off, while the browser is on its way. That button shows its spinner and takes no second tap. Back on this page
 * as it was left (the browser's back, from its memory), or still here long after, it is ready again.
 */
export function useLeaving<T extends string>(): [T | null, (which: T) => void] {
  const [leaving, setLeaving] = useState<T | null>(null)
  useEffect(() => {
    if (leaving === null) return
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) setLeaving(null)
    }
    const timer = window.setTimeout(() => setLeaving(null), LEAVING_MS)
    window.addEventListener('pageshow', back)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pageshow', back)
    }
  }, [leaving])
  return [leaving, setLeaving]
}
