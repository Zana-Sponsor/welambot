import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** How far a leaving screen slides, and for how long (the opening one's are in styles/index.css). */
const SHIFT = 12
const LEAVE_MS = 140
/** The copy never outlives its slide by more than this, however busy the device is. */
const LEAVE_GRACE_MS = 80
/**
 * The most elements a leaving copy may hold. Each one is styled, laid out and painted once more in the busiest
 * frame of a move (about a fifth of a millisecond each on a slow phone), so a fuller window leaves at once.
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

/**
 * A screen's frame. Opening, the screen fades in while it slides a short way into place (`animate-screen-in`).
 * Leaving, it does not vanish: a still copy of what was in sight stays where it was for a moment, sliding the
 * other way and fading, under the screen that is coming in. Forward the two move the way the reading goes; back,
 * the other way (the router marks each move on <html>). The copy stands outside the app (at the end of <body>,
 * under the app bar and the sidebar), so nothing that looks inside the app ever finds it; it has no ids, no test
 * names and no field names, takes no taps and is hidden from screen readers. No copy is made with reduced
 * motion, behind a sheet or a dialog (the page is darkened and mostly covered there), or of a window too full
 * to copy cheaply: the new screen still slides in.
 */
export function ScreenFrame({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    const born = performance.now()
    return () => {
      if (!node || !node.isConnected) return
      // A screen gone as soon as it came (a redirect, or React's strict mode trying the effect in development)
      // leaves no copy.
      if (performance.now() - born < 100) return
      if (typeof node.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
      if (document.visibilityState !== 'visible' || document.querySelector('[data-scrim]')) return
      const box = node.getBoundingClientRect()
      const view = window.innerHeight
      if (box.width === 0 || box.height === 0 || box.bottom <= 0 || box.top >= view) return

      const ghost = copySeen(node, view, 0)
      // The same drawing with nothing to find or to play: no ids (an svg's own stay: its fills point at them),
      // no test names, no field names (a copied radio button must not join a live group), no sound or video.
      for (const el of ghost.querySelectorAll('audio, video, iframe')) el.remove()
      for (const el of ghost.querySelectorAll('[id], [data-qa], [name]')) {
        if (!el.closest('svg')) el.removeAttribute('id')
        el.removeAttribute('data-qa')
        el.removeAttribute('name')
      }
      if (ghost.getElementsByTagName('*').length > MAX_COPIED) return
      ghost.className = 'wb-leaving'
      ghost.setAttribute('aria-hidden', 'true')
      ghost.inert = true
      // Fixed where the screen was; over the page's content, under the app bar (z 20) and the sidebar (z 30).
      Object.assign(ghost.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0', zIndex: '1' })
      document.body.append(ghost)

      const root = document.documentElement
      const forward = root.dataset.nav !== 'back'
      const towardsStart = root.dir === 'rtl' ? !forward : forward
      const remove = () => ghost.remove()
      const timer = window.setTimeout(remove, LEAVE_MS + LEAVE_GRACE_MS)
      ghost
        .animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${towardsStart ? -SHIFT : SHIFT}px)` }], { duration: LEAVE_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' })
        .finished.then(remove, remove)
        .finally(() => window.clearTimeout(timer))
    }
  }, [])
  return (
    <div ref={ref} className="animate-screen-in">
      {children}
    </div>
  )
}
