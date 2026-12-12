import { EASE, MOTION, reducedMotion } from './motion'

/*
 * The press: everything that can be pressed takes its pressed colour the moment a finger lands (its active:
 * classes, which index.css makes match [data-pressed] as well as the browser's own :active), and what has a shape
 * of its own (a button, an icon button, a chip, a card pressed as a whole, a switch: PRESS in
 * components/ui/button.tsx) also gives way a little under the finger and eases back as it is let go
 * (MOTION.press). A row of a list, a tab or a card's own action bar is part of a larger surface: it answers with
 * its colour only, so it never pulls away from the rows and lines around it.
 *
 * Why not :active alone: a phone's browser marks what is under a finger as :active only after about a tenth of a
 * second (it waits to see whether the finger scrolls), or only as the finger lifts after a quick tap. Here the
 * press shows a moment after the finger lands (MOTION.press.touchDelayMs, so a scroll that starts on a card or a
 * button does not make it jump); a finger that moves, or the browser taking the touch for a scroll, ends it. A
 * mouse presses at once; Space and Enter on a focused control too. A quick tap still shows the whole press
 * (MOTION.press.ms at least).
 *
 * Only transform and opacity move: the shrink is the Web Animations API on `scale`, run by the compositor, and the
 * colour changes at once. Nothing waits for it: the tap goes through as usual. With reduced motion nothing
 * shrinks; the colour still answers. Not pressed: what is disabled, busy (aria-busy) or out of reach (inert).
 */

/** What can be pressed (a label: a tick box's row). */
const PRESSABLE = 'button,a[href],summary,label,[role=button],[role=tab],[role=radio],[role=switch],[role=checkbox],[role=option]'
/** What has a shape of its own and gives way when pressed (PRESS in components/ui/button.tsx). */
const SHAPED = 'wb-press'
/**
 * A tick box's row that is the label of a card with a shape of its own (the template form's options: the card
 * holds the row and, ticked, what it opens) shows its press on the whole card. A tap on what the card opens (a
 * text box) presses nothing.
 */
const shapeOf = (el: HTMLElement): HTMLElement => (el.tagName === 'LABEL' && el.parentElement?.classList.contains(SHAPED) ? el.parentElement : el)
/** How far a finger may move before it is a scroll or a swipe, not a press (CSS pixels). */
const MOVE_PX = 10
/** The press of a key, told apart from a pointer's. */
const KEY = -1

interface Press {
  el: HTMLElement
  /** The pointer pressing it (KEY: a key). */
  id: number
  x: number
  y: number
  /** When it showed (0 while it waits for MOTION.press.touchDelayMs). */
  at: number
  /** Calls off the wait before it shows. */
  stop: () => void
  shrink?: Animation
}

let current: Press | null = null

/**
 * Runs `run` once `ms` have passed, checked at each frame: a phone's browser holds timers back for about a tenth of
 * a second after a finger lands (so a scroll can start first), but never the frames. Returns a way to call it off.
 */
function after(ms: number, run: () => void): () => void {
  const until = performance.now() + ms
  let frame = requestAnimationFrame(function tick(now) {
    if (now >= until) run()
    else frame = requestAnimationFrame(tick)
  })
  return () => cancelAnimationFrame(frame)
}

const usable = (el: HTMLElement) =>
  el.isConnected && !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true' && el.getAttribute('aria-busy') !== 'true' && !el.closest('[inert]')

/** Shows the press: the pressed colour at once, and the shrink. */
function show(press: Press): void {
  if (press.at || !usable(press.el)) return
  press.at = performance.now()
  press.el.setAttribute('data-pressed', '')
  if (press.el.classList.contains(SHAPED) && !reducedMotion() && typeof press.el.animate === 'function') {
    press.shrink = press.el.animate([{ scale: '1' }, { scale: String(MOTION.press.scale) }], { duration: MOTION.press.ms, easing: EASE.soft, fill: 'forwards' })
  }
}

/** Lets go: the colour comes back at once, and the shrink eases back from wherever it had got to. */
function letGo(press: Press): void {
  press.stop()
  if (current === press) current = null
  const { el, shrink } = press
  el.removeAttribute('data-pressed')
  if (!shrink) return
  const from = getComputedStyle(el).scale
  shrink.cancel()
  if (el.isConnected && from !== 'none' && from !== '1') el.animate([{ scale: from }, { scale: '1' }], { duration: MOTION.press.releaseMs, easing: EASE.soft })
}

/** Lifted (or the key came up): a press not seen yet shows now, and every press is seen at least MOTION.press.ms. */
function release(press: Press): void {
  press.stop()
  show(press)
  if (current === press) current = null
  const left = MOTION.press.ms - (performance.now() - press.at)
  if (press.at && left > 0) after(left, () => letGo(press))
  else letGo(press)
}

/** Ended without a tap: a finger that moved, the browser taking the touch for a scroll, the app out of view. */
function cancel(): void {
  if (current) letGo(current)
}

function start(el: HTMLElement, id: number, x: number, y: number, delay: number): void {
  cancel()
  const press: Press = { el, id, x, y, at: 0, stop: () => undefined }
  current = press
  if (delay > 0) press.stop = after(delay, () => show(press))
  else show(press)
}

function down(event: PointerEvent): void {
  const el = event.isPrimary && event.button === 0 && event.target instanceof Element ? event.target.closest<HTMLElement>(PRESSABLE) : null
  if (el && usable(el)) start(shapeOf(el), event.pointerId, event.clientX, event.clientY, event.pointerType === 'mouse' ? 0 : MOTION.press.touchDelayMs)
  else cancel()
}

function move(event: PointerEvent): void {
  if (current?.id === event.pointerId && (Math.abs(event.clientX - current.x) > MOVE_PX || Math.abs(event.clientY - current.y) > MOVE_PX)) cancel()
}

function up(event: PointerEvent): void {
  if (current?.id === event.pointerId) release(current)
}

/** Space and Enter on a focused control press it too (Enter acts as it goes down, so it is let go at once). */
function key(event: KeyboardEvent): void {
  if (event.key !== ' ' && event.key !== 'Enter') return
  if (event.type === 'keyup') {
    if (current?.id === KEY) release(current)
    return
  }
  const el = document.activeElement
  if (event.repeat || !(el instanceof HTMLElement) || !el.matches(PRESSABLE) || !usable(el)) return
  start(el, KEY, 0, 0, 0)
  if (event.key === 'Enter' && current) release(current)
}

/** Starts the press for the whole app (main.tsx, once). */
export function watchPresses(): void {
  const quiet = { capture: true, passive: true }
  document.addEventListener('pointerdown', down, quiet)
  document.addEventListener('pointermove', move, quiet)
  document.addEventListener('pointerup', up, quiet)
  document.addEventListener('pointercancel', cancel, quiet)
  document.addEventListener('contextmenu', cancel, quiet)
  document.addEventListener('keydown', key, true)
  document.addEventListener('keyup', key, true)
  window.addEventListener('blur', cancel)
  document.addEventListener('visibilitychange', cancel)
}
