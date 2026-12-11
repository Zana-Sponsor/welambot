import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { lastMove } from '../app/router'
import { MOTION, reducedMotion } from '../lib/motion'

/*
 * Moving between screens as the FastPay app does (its video): forward, the new screen slides in from the side the
 * reading goes to (the right in English, the left in Kurdish and Arabic) over the one before, which drifts a
 * quarter of the way the other way and darkens; back, the reverse: the screen that leaves slides away to that
 * side, and the one under it comes back from its drift, brightening. A screen replaced where it stands (the same
 * address, another page of the account) fades away over the new one instead. The bar on top and the sidebar stay.
 *
 * React has already swapped the screens when the move starts, so the one that leaves is a still copy of what was in
 * sight of it, on a page of its own (outside the app, at the end of <body>): no ids, no test names, no field names,
 * no taps, hidden from screen readers. A copy of a window too full to copy cheaply is skipped (the new screen still
 * slides in). The new screen takes taps from the first frame: nothing waits for a move to end. With reduced motion
 * nothing slides: the screen that leaves fades away over the new one, as a screen replaced where it stands does.
 *
 * Lengths, pace and distances: lib/motion.ts (MOTION.page, MOTION.fade).
 */

/** A move's length and pace: it leaves quickly and settles softly into place (ease-out). */
const MOVE_MS = MOTION.page.ms
const MOVE_EASING = MOTION.page.easing
/** How far the screen underneath drifts (a share of the page's width), and how dark it gets. */
const DRIFT = MOTION.page.drift
const DIM = MOTION.page.dim
/** A screen replaced where it stands (or any screen, with reduced motion) fades away over the new one this fast. */
const FADE_MS = MOTION.fade.ms
/** The layers never outlive their move by more than this, however busy the device is. */
const GRACE_MS = 80
/** A move counts for the screen that opens this long after it (its code may still have been coming). */
const MOVE_FRESH_MS = 10_000
/**
 * The most elements a copy may hold. Each one is styled, laid out and painted once more in the busiest frame of a
 * move (about a fifth of a millisecond each on a slow phone), so a fuller window is not copied.
 */
const MAX_COPIED = 400
/** A part that is only partly in the window is copied piece by piece when it is taller than this, this deep. */
const SPLIT_OVER = 240
const SPLIT_DEPTH = 6
/** Boxes that keep their place when given a width and a height (a run of text or a table's row would not). */
const SIZED = /^(block|flex|grid|flow-root|list-item|table)$/

/**
 * A copy of what can be seen of a screen. Most of a long screen is above or below the window, so a part that is
 * out of sight is copied as an empty box of its own size: what is in sight stays exactly where it was, and the
 * copy costs what the window holds, not what the screen holds.
 */
function copySeen(el: HTMLElement, view: number, depth: number): HTMLElement {
  const copy = el.cloneNode(false) as HTMLElement
  for (const child of el.childNodes) {
    if (!(child instanceof HTMLElement)) {
      copy.append(child.cloneNode(true))
      continue
    }
    const box = child.getBoundingClientRect()
    const unseen = box.height > 0 && (box.bottom <= 0 || box.top >= view)
    const cut = !unseen && (box.top < 0 || box.bottom > view)
    if (unseen && SIZED.test(getComputedStyle(child).display)) {
      const empty = child.cloneNode(false) as HTMLElement
      Object.assign(empty.style, { boxSizing: 'border-box', width: `${box.width}px`, height: `${box.height}px`, flex: 'none' })
      copy.append(empty)
    } else if (box.width === 0 && box.height === 0 && child.childElementCount > 0 && getComputedStyle(child).display === 'none') {
      // Not shown at all (the other layout's part): it keeps its place among its siblings, without what it holds.
      copy.append(child.cloneNode(false))
    } else if (cut && depth < SPLIT_DEPTH && box.height > SPLIT_OVER && child.childElementCount > 0 && !(child instanceof HTMLTableElement)) {
      copy.append(copySeen(child, view, depth + 1))
    } else {
      copy.append(child.cloneNode(true))
    }
  }
  return copy
}

type Way = 'forward' | 'back' | 'fade'

/** Where the moves happen: the page beside the sidebar, from the top of the window to its foot. */
interface Area {
  left: number
  width: number
}

/** A move set up by the screen that leaves, for the one that opens (in the same commit) to start. */
interface Pending {
  way: Way
  main: HTMLElement
  area: Area
  ground: string
  stage: HTMLDivElement | null
  /** The page that leaves: the copy of its screen on its own ground. */
  old: HTMLDivElement | null
}

let pending: Pending | null = null
/** The move under way, so a tap in the middle of one ends it at once (its layers never pile up). */
let running: (() => void) | null = null

/** A sheet of the page's size, in its colour (or black, for the shade over a page underneath). */
function sheet(color: string): HTMLDivElement {
  const el = document.createElement('div')
  Object.assign(el.style, { position: 'absolute', inset: '0', backgroundColor: color })
  return el
}

/**
 * The layers of a move, in the page beside the sidebar and clipped to it (a page that slides away never widens the
 * window): under the bar on top (z 20) and the sidebar (z 30); over the screen that comes back (moving back), under
 * the one that comes in (moving forward).
 */
function makeStage(area: Area): HTMLDivElement {
  const stage = document.createElement('div')
  stage.className = 'wb-leaving'
  stage.setAttribute('aria-hidden', 'true')
  stage.inert = true
  Object.assign(stage.style, { position: 'fixed', left: `${area.left}px`, top: '0', width: `${area.width}px`, height: '100vh', margin: '0', overflow: 'hidden', zIndex: '2' })
  return stage
}

/** The move's last frame, or a new move: every layer goes, and the screen in place keeps no transform of its own. */
function settle() {
  running?.()
  running = null
}

/** Starts a move the leaving screen set up; `main` holds the screen that opens (or nothing opened in its place). */
function start(p: Pending, opened: boolean) {
  const { main, area, stage, old } = p
  const way = opened ? p.way : 'fade'
  const parts: Animation[] = []
  const timing: KeyframeAnimationOptions = { duration: MOVE_MS, easing: MOVE_EASING, fill: 'forwards' }
  // The side the reading goes to: +1 the right, -1 the left.
  const side = document.documentElement.dir === 'rtl' ? -1 : 1
  const width = area.width
  const lifted = way !== 'fade'

  if (way === 'fade') {
    if (old) parts.push(old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: MOTION.fade.easing, fill: 'forwards' }))
  } else if (way === 'forward') {
    // Underneath, the screen before drifts back and darkens; on top, the new page (its ground in the stage, its
    // screen in <main>, above the stage) slides in from the side the reading goes to, the two as one.
    if (old) {
      parts.push(old.animate([{ transform: 'none' }, { transform: `translateX(${-side * DRIFT * width}px)` }], timing))
      const shade = sheet('#000')
      shade.style.opacity = '0'
      old.append(shade)
      parts.push(shade.animate([{ opacity: 0 }, { opacity: DIM }], timing))
    }
    const ground = sheet(p.ground)
    stage?.append(ground)
    const from = `translateX(${side * width}px)`
    parts.push(ground.animate([{ transform: from }, { transform: 'none' }], timing))
    main.style.position = 'relative'
    main.style.zIndex = '3'
    parts.push(main.animate([{ transform: from }, { transform: 'none' }], { duration: MOVE_MS, easing: MOVE_EASING }))
  } else {
    // Underneath (in <main>, below the stage), the screen returned to comes back from its drift as its shade
    // lifts; on top, the screen that leaves slides away to the side the reading goes to.
    main.style.position = 'relative'
    main.style.zIndex = '1'
    parts.push(main.animate([{ transform: `translateX(${-side * DRIFT * width}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing: MOVE_EASING }))
    if (stage) {
      const shade = sheet('#000')
      stage.prepend(shade)
      parts.push(shade.animate([{ opacity: DIM }, { opacity: 0 }], timing))
    }
    if (old) parts.push(old.animate([{ transform: 'none' }, { transform: `translateX(${side * width}px)` }], timing))
  }

  let done = false
  const finish = () => {
    if (done) return
    done = true
    window.clearTimeout(timer)
    for (const part of parts) part.cancel()
    stage?.remove()
    if (lifted) {
      main.style.removeProperty('position')
      main.style.removeProperty('z-index')
    }
    if (running === finish) running = null
  }
  const timer = window.setTimeout(finish, (way === 'fade' ? FADE_MS : MOVE_MS) + GRACE_MS)
  void Promise.all(parts.map((part) => part.finished)).then(finish, finish)
  running = finish
}

/**
 * A screen's frame: it sets up the move when its screen leaves (a copy of it, on its own page) and starts the one
 * the screen before set up when its own screen opens. A screen that opens with no move before it (the first one)
 * fades in (`animate-screen-in`).
 */
export function ScreenFrame({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    const born = performance.now()
    const bornPath = window.location.pathname
    const set = pending
    pending = null
    if (node && set) {
      const opened = node.closest('main') === set.main
      // Its own fade-in is for a screen that opens with no move before it.
      if (opened) node.style.animation = 'none'
      start(set, opened)
    }
    return () => {
      if (!node || !node.isConnected) return
      // A screen gone as soon as it came (a redirect, or React's strict mode trying the effect in development)
      // leaves nothing behind.
      if (performance.now() - born < 100) return
      if (typeof node.animate !== 'function' || document.visibilityState !== 'visible') {
        settle()
        return
      }
      const main = node.closest('main')
      const page = main?.parentElement
      if (!main || !page) return
      const move = lastMove()
      const way: Way = !reducedMotion() && move && move.path !== bornPath && performance.now() - move.at < MOVE_FRESH_MS ? move.way : 'fade'
      // The page beside the sidebar (the layout's column, less the room it keeps for the sidebar) and its colour.
      const frame = page.getBoundingClientRect()
      const look = getComputedStyle(page)
      const area = { left: frame.left + parseFloat(look.paddingLeft), width: frame.width - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight) }
      const ground = look.backgroundColor

      // The copy, taken where the screen stands now (a screen still sliding in is copied where it is).
      const box = node.getBoundingClientRect()
      const view = window.innerHeight
      let copy: HTMLElement | null = null
      if (box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < view) {
        copy = copySeen(node, view, 0)
        // The same drawing with nothing to find or to play: no ids (an svg's own stay: its fills point at them),
        // no test names, no field names (a copied radio button must not join a live group), no sound or video.
        for (const el of copy.querySelectorAll('audio, video, iframe')) el.remove()
        for (const el of copy.querySelectorAll('[id], [data-qa], [name]')) {
          if (!el.closest('svg')) el.removeAttribute('id')
          el.removeAttribute('data-qa')
          el.removeAttribute('name')
        }
        if (copy.getElementsByTagName('*').length > MAX_COPIED) copy = null
      }
      // A move still under way ends now, before this one starts.
      settle()

      const stage = makeStage(area)
      let old: HTMLDivElement | null = null
      if (copy) {
        old = sheet(ground)
        copy.dataset.copy = ''
        copy.style.animation = 'none'
        Object.assign(copy.style, { position: 'absolute', left: `${box.left - area.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0' })
        old.append(copy)
        stage.append(old)
      }
      document.body.append(stage)
      const set: Pending = { way, main, area, ground, stage, old }
      pending = set
      // Nothing opened in its place in this commit (signed out, say): the copy just fades away.
      requestAnimationFrame(() => {
        if (pending !== set) return
        pending = null
        start(set, false)
      })
    }
  }, [])
  return (
    <div ref={ref} className="animate-screen-in">
      {children}
    </div>
  )
}
