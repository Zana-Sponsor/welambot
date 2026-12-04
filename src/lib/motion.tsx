import { LazyMotion, MotionConfig } from 'motion/react'
import type { ReactNode } from 'react'

/*
 * Motion (motion/react) for what CSS cannot do well: things that glide from one place to another (the chosen
 * tab's pill) and things that leave (a message fading away), with the app's soft curve and 200 ms. Simple
 * arrivals stay in CSS (index.css). Motion's animation code is a download of its own (motionFeatures.ts),
 * fetched once the first visit has settled (3 s, then when the browser is idle), so it never competes with the
 * first screen; until it is here nothing waits for it: a tab's pill moves at once and a message simply appears
 * (motionReady). With reduced motion nothing slides or grows (opacity only).
 */

let ready = false
const settled = () =>
  new Promise<void>((resolve) => {
    // Safari has no requestIdleCallback: there it simply goes after the wait.
    const idle = typeof window.requestIdleCallback === 'function' ? (work: () => void) => window.requestIdleCallback(work, { timeout: 2000 }) : (work: () => void) => work()
    window.setTimeout(() => idle(resolve), 3000)
  })
const features = () =>
  settled()
    .then(() => import('./motionFeatures'))
    .then((module) => {
      ready = true
      return module.default
    })

/** Whether Motion's animation code is here: only then do arrivals start from their `initial` look. */
export const motionReady = (): boolean => ready

/** index.css --ease-soft. */
export const EASE_SOFT = [0.2, 0.8, 0.2, 1] as const

export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={features} strict>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.2, ease: EASE_SOFT }}>
        {children}
      </MotionConfig>
    </LazyMotion>
  )
}
