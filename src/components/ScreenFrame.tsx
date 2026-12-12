import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { MOTION } from '../lib/motion'

/*
 * Moving between screens, forward or back, is a soft fade through, as modern apps do: the screen that leaves fades
 * out quickly, then the new one fades in as it grows a hair into place. Nothing slides sideways. A screen replaced
 * where it stands (the same address, another page of the account) goes the same way. The bar on top and the sidebar
 * stay. With reduced motion, the same two fades without the growth.
 *
 * React has already swapped the screens when the move starts, so the one that leaves is a still copy of what was in
 * sight of it, on a page of its own (outside the app, at the end of <body>): no ids, no test names, no field names,
 * no taps, hidden from screen readers. A copy of a window too full to copy cheaply is skipped (the new screen still
 * fades in). The new screen takes taps from the first frame: nothing waits for a move to end.
 *
 * All of it is CSS (styles/index.css): the copy fades out (wb-leaving), and the new screen's own fade-in
 * (animate-screen-in) waits for it (--screen-delay). Lengths, curves and the growth: lib/motion.ts (MOTION.page).
 */

/** The copy never outlives its fade by more than this, however busy the device is. */
const GRACE_MS = 80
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

/** Where the copy stands: the page beside the sidebar, from the top of the window to its foot. */
interface Area {
  left: number
  width: number
}

/** The <main> whose screen left in this commit, its copy fading out: the screen that opens there waits for it. */
let fading: HTMLElement | null = null
/** The copy fading now, so a tap in the middle of a move ends it at once (copies never pile up). */
let running: (() => void) | null = null

/** A sheet of the page's size, in its colour. */
function sheet(color: string): HTMLDivElement {
  const el = document.createElement('div')
  Object.assign(el.style, { position: 'absolute', inset: '0', backgroundColor: color })
  return el
}

/**
 * The copy's own page, beside the sidebar and clipped to it: under the bar on top (z 20) and the sidebar (z 30),
 * over the screen that opens (which waits, unseen, until the copy has gone).
 */
function makeStage(area: Area): HTMLDivElement {
  const stage = document.createElement('div')
  stage.className = 'wb-leaving'
  stage.setAttribute('aria-hidden', 'true')
  stage.inert = true
  Object.assign(stage.style, { position: 'fixed', left: `${area.left}px`, top: '0', width: `${area.width}px`, height: '100vh', margin: '0', overflow: 'hidden', zIndex: '2' })
  return stage
}

/** The move's last frame, or a new move: the copy goes. */
function settle() {
  running?.()
  running = null
}

/**
 * A screen's frame: when its screen leaves, it puts a copy of it on its own page to fade out; when its screen opens
 * while the one before fades out, it waits for it. A screen that opens with no copy fading (the first one) fades in
 * after a moment (`animate-screen-in`).
 */
export function ScreenFrame({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    const born = performance.now()
    // Opened in the commit in which the screen before left: its fade-in starts once that one has faded out.
    if (node && fading && node.closest('main') === fading) node.style.setProperty('--screen-delay', 'var(--motion-page-out)')
    fading = null
    // It grows from the middle of what is in sight, not from the middle of a long screen (which would lift what is
    // in sight with it): worked out once the screen stands where it will (its scroll put back), before it shows,
    // from its place as laid out (offsetTop, which the growth it is drawn with does not change).
    const origin = requestAnimationFrame(() => {
      if (!node) return
      let top = 0
      for (let el: HTMLElement | null = node; el; el = el.offsetParent instanceof HTMLElement ? el.offsetParent : null) top += el.offsetTop
      node.style.transformOrigin = `50% ${Math.round(window.scrollY + window.innerHeight / 2 - top)}px`
    })
    return () => {
      cancelAnimationFrame(origin)
      if (!node || !node.isConnected) return
      // A screen gone as soon as it came (a redirect, or React's strict mode trying the effect in development)
      // leaves nothing behind.
      if (performance.now() - born < 100) return
      if (document.visibilityState !== 'visible') {
        settle()
        return
      }
      const main = node.closest('main')
      const page = main?.parentElement
      if (!main || !page) return
      // The page beside the sidebar (the layout's column, less the room it keeps for the sidebar) and its colour.
      const frame = page.getBoundingClientRect()
      const look = getComputedStyle(page)
      const area = { left: frame.left + parseFloat(look.paddingLeft), width: frame.width - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight) }

      // The copy, taken where the screen stands now (a screen still fading in is copied as it is).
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
      // Nothing to fade out: the new screen simply fades in.
      if (!copy) return

      const stage = makeStage(area)
      const old = sheet(look.backgroundColor)
      copy.dataset.copy = ''
      copy.style.animation = 'none'
      Object.assign(copy.style, { position: 'absolute', left: `${box.left - area.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0' })
      old.append(copy)
      stage.append(old)
      document.body.append(stage)
      fading = main

      let done = false
      const finish = () => {
        if (done) return
        done = true
        window.clearTimeout(timer)
        stage.remove()
        if (running === finish) running = null
      }
      const timer = window.setTimeout(finish, MOTION.page.outMs + GRACE_MS)
      stage.addEventListener('animationend', (event) => event.target === stage && finish())
      running = finish
      // Nothing opened in its place in this commit (signed out, say): no screen waits for the copy.
      requestAnimationFrame(() => {
        if (fading === main) fading = null
      })
    }
  }, [])
  return (
    <div ref={ref} className="animate-screen-in">
      {children}
    </div>
  )
}
