/*
 * Motion: every duration, curve, distance and press of the app, in this one file. The app moves with the
 * browser's own tools only: CSS transitions and keyframes (Tailwind classes and styles/index.css), which read these
 * values as CSS variables that applyMotion() sets on <html> before the app is drawn, and the Web Animations API
 * (a page's slide, a tab's fade, the loading sign's fade), which reads them here. Only transform and opacity move,
 * so the browser can run it all off the main thread, and nothing waits for a move to end before it answers a tap.
 *
 * One style everywhere: a page opens by sliding in from the side the reading goes to (back: the same in reverse),
 * a tab's content fades in, a sheet rises on a soft spring, and whatever is pressed gives way a little at once.
 * With the "reduce motion" setting, whatever slides fades instead.
 */

/** Curves. */
export const EASE = {
  /** A page sliding in or away: it leaves quickly and settles softly into place (ease-out). */
  page: 'cubic-bezier(0.2, 0, 0, 1)',
  /** Fades, presses and small moves: a gentle decelerate. */
  soft: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  /** A sheet or the side menu shutting, a switch's knob: it leaves its place briskly and eases long into the next. */
  sheet: 'cubic-bezier(0.32, 0.72, 0, 1)',
  /** Something leaving the screen: it speeds up as it goes (a toast fading away). */
  away: 'cubic-bezier(0.4, 0, 1, 1)',
} as const

/** Durations, in milliseconds: a few steps, shared. */
export const DURATION = {
  /** A press giving way under the finger: well within the 100 ms in which a tap feels answered. */
  press: 80,
  /** A quick fade: a tab's content, a dialog or a menu, a page replaced where it stands, any move with reduced motion. */
  quick: 150,
  /** Letting go of a press, a tab's line gliding to the next tab, a toast rising in. */
  short: 200,
  /** A page sliding in or away (200 to 250 ms), a switch's knob, the first screen settling in. */
  page: 240,
  /** A sheet or the side menu shutting. */
  sheetOut: 220,
  /** A sheet or the side menu rising on its spring (it has settled by then). */
  sheetIn: 420,
} as const

/**
 * A soft spring for a sheet rising: critically damped (no bounce, so its bottom edge never lifts off the screen's),
 * quick off the mark and settled within DURATION.sheetIn. Its pace, in radians a second.
 */
const SPRING_PACE = 22

export const MOTION = {
  /**
   * Pressed (lib/press.ts): a slight shrink over `ms` (its colour changes at once), eased back over `releaseMs`
   * when let go; a quick tap still shows the whole of it. Under a finger it waits `touchDelayMs` first, so a scroll
   * that starts on a card or a button does not make it jump.
   */
  press: { scale: 0.97, ms: DURATION.press, releaseMs: DURATION.short, touchDelayMs: 40 },
  /**
   * Opening a page: the new one slides in from the side the reading goes to over the one before, which drifts a
   * quarter of the way the other way and darkens a little; back, the same in reverse. Mirrored in Kurdish and
   * Arabic (components/ScreenFrame.tsx).
   */
  page: { ms: DURATION.page, easing: EASE.page, drift: 0.25, dim: 0.3 },
  /** A page replaced where it stands (another page of the account), and every page move with reduced motion. */
  fade: { ms: DURATION.quick, easing: EASE.soft },
  /** Another tab chosen: its content fades in (components/ui/tabs.tsx). */
  tab: { ms: DURATION.quick, easing: EASE.soft },
  /** A screen that opens with no move before it (the first one): it slides a short way in as it fades in. */
  screenIn: { ms: DURATION.page, delayMs: 40, shift: 12 },
  /** A bottom sheet or the side menu: up (or in) on a soft spring, down (or out) a little faster. */
  sheet: { inMs: DURATION.sheetIn, outMs: DURATION.sheetOut },
  /** A dialog or a menu under its button: a quick fade, with a hair of scale or rise. */
  dialog: { ms: DURATION.quick },
  /** The reel player across the whole window: it fades in as it grows a hair into place, and out the same way. */
  viewer: { inMs: DURATION.short, outMs: DURATION.quick },
  /** The full-screen form (a template, deleting the account): it rises a little (16px) as it fades in. */
  form: { inMs: 280, outMs: DURATION.short },
  /** A loading sign whose wait is over (the start-up sign, a screen's): it fades away over what came. */
  loaded: { ms: DURATION.short, easing: EASE.soft },
  /** A toast: it rises in, stays, and fades down just before it goes; one with an action (Undo) stays longer. */
  toast: { inMs: DURATION.short, outMs: 160, rise: 8, stayMs: 3200, stayLongMs: 6000 },
  /** A short pop when something turns on (a like, replies), and a bar filling from its start the first time. */
  pop: { ms: 320 },
  grow: { ms: 700 },
} as const

/** How long a short vibration lasts, by what it confirms (where the browser can; iPhones cannot). */
const BUZZ = { save: 12, enable: 10, copy: 8 } as const
export type Buzz = keyof typeof BUZZ

/**
 * The spring as a CSS easing: its position sampled across DURATION.sheetIn (linear() draws a curve through the
 * points). Browsers without linear() take the sheet's own curve.
 */
function springEasing(): string {
  const steps = 32
  const points: string[] = []
  for (let index = 0; index <= steps; index++) {
    const t = (((index / steps) * DURATION.sheetIn) / 1000) * SPRING_PACE
    // A critically damped spring let go at rest: 1 − (1 + ωt)·e^(−ωt).
    const at = index === steps ? 1 : 1 - (1 + t) * Math.exp(-t)
    points.push(String(Math.round(at * 10000) / 10000))
  }
  const curve = `linear(${points.join(', ')})`
  return typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', curve) ? curve : EASE.sheet
}

let spring: string | null = null
/** The sheet's spring (worked out once). */
export function springCurve(): string {
  spring ??= springEasing()
  return spring
}

const ms = (value: number) => `${value}ms`

/** The values above as the CSS variables styles/index.css and the Tailwind classes read. */
export function motionVariables(): Record<string, string> {
  return {
    '--motion-ease-soft': EASE.soft,
    '--motion-ease-sheet': EASE.sheet,
    '--motion-ease-away': EASE.away,
    '--motion-ease-spring': springCurve(),
    '--motion-quick': ms(DURATION.quick),
    '--motion-short': ms(DURATION.short),
    '--motion-page': ms(DURATION.page),
    '--motion-screen-delay': ms(MOTION.screenIn.delayMs),
    '--motion-screen-shift': `${MOTION.screenIn.shift}px`,
    '--motion-toast-in': ms(MOTION.toast.inMs),
    '--motion-toast-out': ms(MOTION.toast.outMs),
    '--motion-toast-rise': `${MOTION.toast.rise}px`,
    '--motion-toast-leave': ms(MOTION.toast.stayMs - MOTION.toast.outMs),
    '--motion-toast-leave-long': ms(MOTION.toast.stayLongMs - MOTION.toast.outMs),
    '--motion-pop': ms(MOTION.pop.ms),
    '--motion-grow': ms(MOTION.grow.ms),
  }
}

/** Sets the motion's CSS variables on <html> (main.tsx, before the app is drawn). */
export function applyMotion(root: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(motionVariables())) root.style.setProperty(name, value)
}

/** Whether the person asked for less motion (then whatever slides fades instead). */
export function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/** Fades something in where it stands (a tab's content): a quick fade, with reduced motion too. */
export function fadeIn(element: HTMLElement, duration: number = MOTION.tab.ms): Animation | null {
  if (typeof element.animate !== 'function') return null
  return element.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: MOTION.tab.easing })
}

/**
 * A short vibration to confirm an important action (a save, turning something on, a copy), where the browser can
 * (most Android browsers; Safari on iPhones cannot, and nothing happens there). Browsers allow it only once the
 * person has tapped the page, so without that it is not asked for at all (no refusal in the console).
 */
export function buzz(kind: Buzz): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return
    navigator.vibrate(BUZZ[kind])
  } catch {
    // A browser that refuses it (a frame that may not): nothing to do.
  }
}
