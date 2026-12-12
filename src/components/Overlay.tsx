import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { useSettings } from '../app/settings'
import { cx } from '../lib/cx'
import { useMediaQuery } from '../lib/hooks'
import { MOTION } from '../lib/motion'
import { X } from './icons'

/**
 * Sheet (phones), Dialog (wider screens), Drawer (phone menu) and Popover (desktop menus).
 * All are modal: focus stays inside, Escape and the backdrop close them, the page behind is
 * inert, and focus returns to the control that opened them.
 *
 * Motion (lib/motion.ts): a sheet rises on a soft spring and shuts a little faster. A dialog, the side menu, the
 * reel player and the full-screen form come in softly where they stand (a fade with a hair of growth or rise) and
 * close with a page's quick fade; nothing slides sideways. A menu under its button fades in and out quickly. Only
 * transform and opacity move. A panel takes taps as soon as it opens, and one that is shutting lets taps through to
 * the page. With reduced motion nothing slides or grows: every panel simply fades (the moves are motion-safe:
 * classes, and wb-fades keeps the fades in index.css's reduced-motion rule).
 */

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])'
/** A sheet opens on its spring in this long and shuts a little faster. */
const SHEET_IN_MS = MOTION.sheet.inMs
const SHEET_OUT_MS = MOTION.sheet.outMs
const POPOVER_MS = MOTION.popover.ms
const DIALOG_IN_MS = MOTION.dialog.inMs
const DIALOG_OUT_MS = MOTION.dialog.outMs
/** A second tap this soon after the one that opened a panel is a double tap: it does not close it again. */
const DOUBLE_TAP_MS = 300
/** A sheet dragged down this far, or flicked this fast (px a millisecond) past a short way, shuts. */
const DRAG_CLOSE_PX = 96
const FLICK_PX = 24
const FLICK_SPEED = 0.6
/** A drag starts once the finger has moved this far down (a tap on a button in the header stays a tap). */
const DRAG_SLOP_PX = 6

function focusableIn(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
    if (el instanceof HTMLInputElement && el.type === 'radio' && !el.checked) return false
    if (el instanceof HTMLInputElement && el.type === 'file') return false
    return el.getClientRects().length > 0 || el.matches('input[type="radio"]')
  })
}

/**
 * Keeps a panel mounted while it animates out. A panel open when the page loads shows at once, unless
 * `animateOnMount` (a sheet that opens with its own screen still animates in).
 */
function usePresence(open: boolean, duration: number, animateOnMount = false) {
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(open && !animateOnMount)
  // Mount in the same render that opens the panel, so Escape and focus handling are live
  // before the next key press. Mounting from an effect left a gap in which Escape was lost.
  if (open && !mounted) setMounted(true)

  useEffect(() => {
    if (open) {
      // Two frames: the closed position is painted first, so the transition always runs.
      let inner = 0
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setVisible(true))
      })
      return () => {
        cancelAnimationFrame(outer)
        cancelAnimationFrame(inner)
      }
    }
    setVisible(false)
    const timer = window.setTimeout(() => setMounted(false), duration)
    return () => window.clearTimeout(timer)
  }, [open, duration])

  return { mounted, visible }
}

function useModal(active: boolean, panelRef: RefObject<HTMLElement | null>, onClose: () => void, initialFocus?: RefObject<HTMLElement | null>) {
  const onCloseRef = useRef(onClose)
  useLayoutEffect(() => {
    onCloseRef.current = onClose
  })

  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!active || !panel) return
    const root = document.getElementById('root')
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null

    root?.setAttribute('inert', '')
    document.documentElement.classList.add('overlay-open')
    const first = initialFocus?.current ?? focusableIn(panel)[0] ?? panel
    first.focus({ preventScroll: true })
    // Some browsers drop focus that lands in the same frame the page behind turns inert.
    const retry = requestAnimationFrame(() => {
      if (!panel.contains(document.activeElement)) first.focus({ preventScroll: true })
    })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusableIn(panel)
      const start = items[0]
      const end = items[items.length - 1]
      if (!start || !end) {
        event.preventDefault()
        return
      }
      const current = document.activeElement
      if (event.shiftKey && (current === start || !panel.contains(current))) {
        event.preventDefault()
        end.focus()
      } else if (!event.shiftKey && (current === end || !panel.contains(current))) {
        event.preventDefault()
        start.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)

    return () => {
      cancelAnimationFrame(retry)
      document.removeEventListener('keydown', onKeyDown)
      root?.removeAttribute('inert')
      document.documentElement.classList.remove('overlay-open')
      // Return focus only if nothing else has taken it (a new screen focuses its own title).
      const current = document.activeElement
      if (trigger?.isConnected && (!current || current === document.body || panel.contains(current))) {
        trigger.focus({ preventScroll: true })
      }
    }
  }, [active, panelRef, initialFocus])
}

interface BaseProps {
  open: boolean
  onClose: () => void
  labelledBy: string
  children: ReactNode
  initialFocus?: RefObject<HTMLElement | null>
  qa?: string
}

function Backdrop({ visible, onClose, duration, tinted = true }: { visible: boolean; onClose: () => void; duration: number; tinted?: boolean }) {
  // A fast double tap on the button that opened the panel must not close it again.
  const [openedAt] = useState(() => performance.now())
  const onClick = () => {
    if (performance.now() - openedAt > Math.min(duration, DOUBLE_TAP_MS)) onClose()
  }
  return (
    <div
      aria-hidden="true"
      data-qa="backdrop"
      onClick={onClick}
      style={{ transitionDuration: `${duration}ms` }}
      className={cx('wb-fades absolute inset-0 transition-opacity ease-soft', tinted && 'bg-scrim', visible ? 'opacity-100' : 'opacity-0')}
    />
  )
}

function panelProps(open: boolean, visible: boolean, labelledBy: string, qa: string | undefined, duration: number) {
  return {
    role: 'dialog' as const,
    'aria-modal': true as const,
    'aria-labelledby': labelledBy,
    tabIndex: -1,
    inert: !open,
    'data-qa': qa,
    'data-state': visible ? 'open' : 'closed',
    style: { transitionDuration: `${duration}ms` },
  }
}

/**
 * Bottom sheet for phones. It rises on a soft spring and shuts a little faster. Swiped down by its handle or its
 * header (anything marked data-grip, as PanelHeader is) it follows the finger: let go far enough down, or with a
 * flick, it shuts; otherwise it springs back into place. Tapping the darkened page around it shuts it too.
 */
export function Sheet({ open, onClose, labelledBy, children, initialFocus, qa }: BaseProps) {
  const { mounted, visible } = usePresence(open, SHEET_OUT_MS)
  const panelRef = useRef<HTMLDivElement>(null)
  useModal(open && mounted, panelRef, onClose, initialFocus)

  // A sheet swiped shut keeps its last place and pace inline; reopening must start from the classes again.
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!open || !panel) return
    panel.style.translate = ''
    panel.style.transitionTimingFunction = ''
  }, [open])

  const onGripDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const panel = panelRef.current
    if (!panel || !open || event.button !== 0 || !event.isPrimary) return
    const grip = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-grip]') : null
    if (!grip || !panel.contains(grip)) return
    const pointer = event.pointerId
    const startX = event.clientX
    const startY = event.clientY
    let startTime = 0
    let distance = 0
    let dragging = false
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return
      const down = e.clientY - startY
      if (!dragging) {
        // Up or sideways first: not a swipe down (a scroll of the header's own row, a slip of the finger).
        if (down < DRAG_SLOP_PX) {
          if (Math.abs(e.clientX - startX) > DRAG_SLOP_PX || down < -DRAG_SLOP_PX) stop()
          return
        }
        dragging = true
        startTime = performance.now()
        // Held by the grip, so the finger lifting elsewhere is not a tap there.
        try {
          grip.setPointerCapture(pointer)
        } catch {
          // The pointer is gone already: its pointerup or pointercancel ends the drag.
        }
        panel.style.transitionProperty = 'none'
      }
      distance = Math.max(0, down)
      panel.style.translate = `0 ${distance}px`
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return
      stop()
      if (!dragging) return
      panel.style.transitionProperty = ''
      const speed = distance / Math.max(1, performance.now() - startTime)
      if (e.type === 'pointerup' && (distance > DRAG_CLOSE_PX || (distance > FLICK_PX && speed > FLICK_SPEED))) {
        // Away at the pace of a sheet shutting.
        panel.style.transitionDuration = `${SHEET_OUT_MS}ms`
        panel.style.transitionTimingFunction = 'var(--ease-sheet)'
        panel.style.translate = '0 100%'
        onClose()
      } else {
        // Back into place on the spring.
        panel.style.translate = ''
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  if (!mounted) return null
  const duration = visible ? SHEET_IN_MS : SHEET_OUT_MS
  return createPortal(
    <div className={cx('fixed inset-0 z-50', !open && 'pointer-events-none')}>
      <Backdrop visible={visible} onClose={onClose} duration={duration} />
      <div
        ref={panelRef}
        {...panelProps(open, visible, labelledBy, qa, duration)}
        onPointerDown={onGripDown}
        className={cx(
          'wb-sheet wb-fades absolute inset-x-0 bottom-0 mx-auto flex max-h-[90dvh] w-full max-w-[640px] flex-col overflow-hidden rounded-t-panel bg-surface shadow-overlay outline-none',
          'transition-[translate,opacity] will-change-transform motion-reduce:ease-soft',
          visible ? 'ease-spring' : 'ease-sheet motion-safe:translate-y-full motion-reduce:opacity-0',
        )}
      >
        <div data-grip="" className="flex h-5 shrink-0 cursor-grab touch-none items-center justify-center">
          <span className="h-1 w-9 rounded-pill bg-line-strong" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

/** Centred dialog for tablets and desktop: it fades in as it grows a hair into place, and closes with a quick fade. */
export function Dialog({ open, onClose, labelledBy, children, initialFocus, qa }: BaseProps) {
  const { mounted, visible } = usePresence(open, DIALOG_OUT_MS)
  const panelRef = useRef<HTMLDivElement>(null)
  useModal(open && mounted, panelRef, onClose, initialFocus)
  if (!mounted) return null
  const duration = visible ? DIALOG_IN_MS : DIALOG_OUT_MS
  return createPortal(
    <div className={cx('fixed inset-0 z-50 flex items-center justify-center p-6', !open && 'pointer-events-none')}>
      <Backdrop visible={visible} onClose={onClose} duration={duration} />
      <div
        ref={panelRef}
        {...panelProps(open, visible, labelledBy, qa, duration)}
        className={cx(
          'wb-fades relative flex max-h-[85dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-panel bg-surface shadow-overlay outline-none',
          'transition-[opacity,scale]',
          visible ? 'opacity-100 ease-soft' : open ? 'opacity-0 ease-soft motion-safe:scale-[0.98]' : 'opacity-0 ease-away',
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** Sheet on phones, dialog from 640px up. */
export function Modal(props: BaseProps) {
  const wide = useMediaQuery('(min-width: 640px)')
  return wide ? <Dialog {...props} /> : <Sheet {...props} />
}

/**
 * Title row with a close button, shared by every panel. `lg`: a full-screen sheet's, its title a screen's size.
 * In a bottom sheet it is a grip too: swiped down, it takes the sheet with it (Sheet).
 */
export function PanelHeader({ id, title, onClose, closeLabel, start, size = 'md' }: { id: string; title: string; onClose: () => void; closeLabel: string; start?: ReactNode; size?: 'md' | 'lg' }) {
  return (
    <div data-grip="" className={cx('flex shrink-0 items-center gap-2 border-b border-line pe-1.5 ps-4', size === 'lg' ? 'min-h-14 sm:pe-3.5 sm:ps-6' : 'min-h-13')}>
      {start}
      <h2 id={id} className={cx('min-w-0 flex-1 truncate text-fg', size === 'lg' ? 'text-title' : 'text-body')}>
        {title}
      </h2>
      <button type="button" aria-label={closeLabel} onClick={onClose} data-qa="panel-close" className="wb-press inline-flex size-control items-center justify-center rounded-control hover:bg-subtle active:bg-tint">
        <X size={size === 'lg' ? 22 : 20} className="text-icon" />
      </button>
    </div>
  )
}

const FORM_SHEET_IN_MS = MOTION.form.inMs
const FORM_SHEET_OUT_MS = MOTION.form.outMs
const stay = () => undefined

/**
 * A form that takes the whole screen on a phone; on a wider screen, a tall sheet standing on the bottom edge
 * under a strip of the darkened page, as wide as a form reads well (600px), centred. It rises a little as it
 * fades in, so it reads as coming up from the bottom without sweeping across the whole screen. Modal like every
 * panel, but the darkened page around it does not close it: a long form is not lost to a stray tap. Its close
 * button, Back and Escape do, with a quick fade where it stands. `wide`: room for a second column (the live
 * preview) beside the form on a large screen.
 */
export function FormSheet({ open, onClose, labelledBy, children, initialFocus, qa, wide = false }: BaseProps & { wide?: boolean }) {
  const { mounted, visible } = usePresence(open, FORM_SHEET_OUT_MS, true)
  const panelRef = useRef<HTMLDivElement>(null)
  useModal(open && mounted, panelRef, onClose, initialFocus)
  if (!mounted) return null
  const duration = visible ? FORM_SHEET_IN_MS : FORM_SHEET_OUT_MS
  return createPortal(
    <div className={cx('fixed inset-0 z-50 flex flex-col items-center justify-end sm:pt-6', !open && 'pointer-events-none')}>
      <Backdrop visible={visible} onClose={stay} duration={duration} />
      <div
        ref={panelRef}
        {...panelProps(open, visible, labelledBy, qa, duration)}
        className={cx(
          'relative flex h-full w-full flex-col overflow-hidden bg-surface pt-[env(safe-area-inset-top)] shadow-overlay outline-none sm:max-w-[600px] sm:rounded-t-panel sm:pt-0',
          wide && 'xl:max-w-[1080px]',
          'wb-fades transition-[opacity,translate] will-change-[opacity,translate]',
          visible ? 'opacity-100 ease-soft' : open ? 'opacity-0 ease-soft motion-safe:translate-y-4' : 'opacity-0 ease-away',
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

const VIEWER_IN_MS = MOTION.viewer.inMs
const VIEWER_OUT_MS = MOTION.viewer.outMs

/**
 * A video (a reel) across the whole window, on black, on phones and computers alike: it fades in as it grows a
 * hair into place, and closes with a quick fade where it stands. Modal like every panel: Escape, Back and its own
 * close button close it; there is no page around it to tap.
 */
export function Lightbox({ open, onClose, labelledBy, children, initialFocus, qa }: BaseProps) {
  const { mounted, visible } = usePresence(open, VIEWER_OUT_MS)
  const panelRef = useRef<HTMLDivElement>(null)
  useModal(open && mounted, panelRef, onClose, initialFocus)
  if (!mounted) return null
  const duration = visible ? VIEWER_IN_MS : VIEWER_OUT_MS
  return createPortal(
    <div className={cx('fixed inset-0 z-50', !open && 'pointer-events-none')}>
      <div
        ref={panelRef}
        {...panelProps(open, visible, labelledBy, qa, duration)}
        className={cx(
          'wb-fades absolute inset-0 flex flex-col overflow-hidden bg-black outline-none',
          'transition-[opacity,scale] will-change-[opacity,scale]',
          visible ? 'opacity-100 ease-soft' : open ? 'opacity-0 ease-soft motion-safe:scale-[0.98]' : 'opacity-0 ease-away',
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

const MENU_IN_MS = MOTION.menu.inMs
const MENU_OUT_MS = MOTION.menu.outMs

/**
 * Side menu for phones, on the start edge (it mirrors with the language). It fades in where it stands as it grows a
 * hair from that edge, easing out, and closes with a quick fade: nothing slides sideways.
 */
export function Drawer({ open, onClose, labelledBy, children, initialFocus, qa }: BaseProps) {
  const { mounted, visible } = usePresence(open, MENU_OUT_MS)
  const panelRef = useRef<HTMLDivElement>(null)
  useModal(open && mounted, panelRef, onClose, initialFocus)
  if (!mounted) return null
  const duration = visible ? MENU_IN_MS : MENU_OUT_MS
  return createPortal(
    <div className={cx('fixed inset-0 z-50', !open && 'pointer-events-none')}>
      <Backdrop visible={visible} onClose={onClose} duration={duration} />
      <div
        ref={panelRef}
        {...panelProps(open, visible, labelledBy, qa, duration)}
        className={cx(
          // Edge to edge, square: the panel reads as one clean sheet beside the darkened page (the line keeps the
          // edge sharp in dark mode).
          'wb-fades absolute inset-y-0 start-0 flex w-[min(296px,84vw)] flex-col overflow-y-auto overscroll-contain border-e border-line bg-surface shadow-overlay outline-none',
          'pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] transition-[opacity,scale] will-change-[opacity,scale] ltr:origin-left rtl:origin-right',
          visible ? 'opacity-100 ease-page' : open ? 'opacity-0 ease-page motion-safe:scale-[0.98]' : 'opacity-0 ease-away',
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

interface PopoverProps extends BaseProps {
  anchorRef: RefObject<HTMLElement | null>
  width: number
  /** Which edge of the anchor the panel lines up with. */
  align?: 'start' | 'end'
}

/** Desktop panel under its button. */
export function Popover({ open, onClose, labelledBy, children, initialFocus, qa, anchorRef, width, align = 'end' }: PopoverProps) {
  const { dir } = useSettings()
  const { mounted, visible } = usePresence(open, POPOVER_MS)
  const panelRef = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null)

  useLayoutEffect(() => {
    if (!mounted) return
    const update = () => {
      const anchor = anchorRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const viewport = document.documentElement.clientWidth
      const w = Math.min(width, viewport - 16)
      const startEdgeLeft = dir === 'rtl' ? rect.right - w : rect.left
      const endEdgeLeft = dir === 'rtl' ? rect.left : rect.right - w
      const preferred = align === 'start' ? startEdgeLeft : endEdgeLeft
      const left = Math.max(8, Math.min(preferred, viewport - w - 8))
      const top = rect.bottom + 6
      setPlace({ top, left, width: w, maxHeight: Math.max(200, window.innerHeight - top - 16) })
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [mounted, anchorRef, width, dir, align])

  useModal(open && mounted, panelRef, onClose, initialFocus)

  if (!mounted) return null
  return createPortal(
    <div className={cx('fixed inset-0 z-50', !open && 'pointer-events-none')}>
      <Backdrop visible={visible} onClose={onClose} duration={POPOVER_MS} tinted={false} />
      <div
        ref={panelRef}
        {...panelProps(open, visible, labelledBy, qa, POPOVER_MS)}
        style={{
          top: place?.top ?? 0,
          left: place?.left ?? 0,
          width: place?.width ?? width,
          maxHeight: place?.maxHeight,
          transitionDuration: `${POPOVER_MS}ms`,
        }}
        className={cx(
          'wb-fades absolute flex flex-col overflow-y-auto overscroll-contain rounded-card border border-line bg-surface shadow-overlay outline-none',
          'origin-top transition-[opacity,translate] ease-soft',
          visible ? 'opacity-100' : 'opacity-0 motion-safe:-translate-y-1',
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
