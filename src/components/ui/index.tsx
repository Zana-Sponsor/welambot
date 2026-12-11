import { useCallback, useId, useLayoutEffect, useRef, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Link } from '../../app/router'
import { EMPTY } from '../../i18n/empty'
import { cx } from '../../lib/cx'
import { MOTION } from '../../lib/motion'
import { CROWN, PACKAGE_GLYPHS } from '../glyphs'
import { ArrowLeft, Check, type IconComponent } from '../icons'
import { Picture } from '../Picture'
import { Button, PRESS } from './button'

/*
 * The building blocks, shadcn/ui's way: each component in its own file here (button, switch, tabs), drawn
 * with Welambot's tokens. One brand colour; square cards and 2px controls from one scale (index.css
 * --radius-*); ✓ marks, counts, avatars and switches are round. Sizes come from the device (index.css
 * --wb-control): nothing here sets a height of its own in pixels.
 */
export { Button, buttonClass, buttonVariants, CARD_PRESS, PRESS, type ButtonSize, type ButtonVariant } from './button'
export { Switch } from './switch'
export { Tabs, TabsContent, TabsList, TabsRoot, TabsTrigger } from './tabs'

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label: string
  icon: IconComponent
  iconClassName?: string
  badge?: number
  ref?: Ref<HTMLButtonElement>
}

export function IconButton({ label, icon: Icon, iconClassName, badge, className, ref, ...rest }: IconButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      className={cx('relative inline-flex size-control shrink-0 items-center justify-center rounded-button text-fg hover:bg-subtle active:bg-tint', PRESS, className)}
      {...rest}
    >
      <Icon size={20} className={cx('text-icon', iconClassName)} />
      {badge !== undefined && badge > 0 && (
        <span
          aria-hidden="true"
          data-qa="badge"
          data-round=""
          // 1px of padding on top takes the count's digits (0.6px above the middle) to the circle's middle.
          className="absolute end-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-canvas bg-badge px-1 pt-px text-[11px] leading-[14px] text-white tabular-nums"
        >
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </button>
  )
}

/** The "on" mark: a blue circle with a tick. `qa="selected"` marks the chosen item in a list. */
export function CheckBadge({ size = 18, className, qa = 'check' }: { size?: number; className?: string; qa?: string }) {
  return (
    <span
      aria-hidden="true"
      data-qa={qa}
      style={{ width: size, height: size }}
      className={cx('inline-flex shrink-0 items-center justify-center rounded-pill bg-accent text-on-accent', className)}
    >
      <Check size={Math.round(size * 0.64)} strokeWidth={3} />
    </span>
  )
}

/** The choice mark of a list of options: an empty ring, or the blue tick when chosen. */
export function RadioMark({ selected, size = 22 }: { selected: boolean; size?: number }) {
  if (selected) return <CheckBadge size={size} qa="selected" />
  return <span aria-hidden="true" style={{ width: size, height: size }} className="inline-flex shrink-0 rounded-pill border-2 border-line-strong bg-surface" />
}

/** A small tag: "Recommended", a saving, a status. */
export function Pill({ children, tone = 'plain', className }: { children: ReactNode; tone?: 'plain' | 'accent' | 'tint'; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-mark px-2 text-caption',
        tone === 'accent' && 'bg-accent text-on-accent',
        tone === 'tint' && 'bg-tint text-accent-text',
        tone === 'plain' && 'border border-line bg-surface text-fg-2',
        className,
      )}
    >
      {children}
    </span>
  )
}

/**
 * A page's running plan, marked the way Plans marks its packages: “Paid” with the crown on solid blue, “Free”
 * with the gift on the soft blue (on white in a row that is that blue already, as the chosen one is). The app's
 * tag, as the connection's state and the price pills are drawn: 24px tall, 8px either side, a 14px glyph 6px
 * before the word, a tag's 6px corners, 12px words. In English in every language, and marked as English, so it
 * is read as English too. It goes at the end of a page's row, before its tick or arrow, so a list's badges
 * line up in one column (in the sidebar's narrow card, under the name). Nothing without a running plan.
 */
export function PlanBadge({ kind, className }: { kind: 'paid' | 'free' | null; className?: string }) {
  if (!kind) return null
  const glyph = kind === 'paid' ? CROWN : PACKAGE_GLYPHS.free
  return (
    <span
      lang="en"
      dir="ltr"
      data-qa="plan-badge"
      data-kind={kind}
      className={cx(
        'inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-mark px-2 text-caption',
        kind === 'paid' ? 'bg-accent text-on-accent' : 'bg-tint text-accent-text in-aria-checked:bg-surface',
        className,
      )}
    >
      <svg data-icon={glyph.name} data-style="solid" width={14} height={14} viewBox={glyph.viewBox} fill="currentColor" aria-hidden="true" className="shrink-0">
        <path d={glyph.d} />
      </svg>
      {kind === 'paid' ? 'Paid' : 'Free'}
    </span>
  )
}

/** The Facebook photo when there is one; otherwise the first letter, which also shows on tinted rows. */
export function Avatar({ name, src, size = 40, tone = 0, className }: { name: string; src?: string; size?: number; tone?: number; className?: string }) {
  const style = { width: size, height: size }
  // Letter sizes from the type scale: 14 for small avatars up to 24 for the profile.
  const letter = size <= 36 ? 'text-label' : size <= 44 ? 'text-body' : size <= 52 ? 'text-title' : 'text-display-sm'
  // A picture: the Welambot mark in the circle until it arrives (and if it cannot); no picture: the first letter.
  if (src) {
    return (
      <span aria-hidden="true" data-round="" style={style} className={cx('block shrink-0 overflow-hidden rounded-full', className)}>
        <Picture src={src} lazy={false} className="size-full" mark="w-[56%]" />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      data-round=""
      style={style}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-line bg-surface',
        letter,
        tone === 0 ? 'text-accent-text' : 'text-fg-2',
        className,
      )}
    >
      {Array.from(name.trim())[0] ?? '•'}
    </span>
  )
}

export function Card({ children, className, qa }: { children: ReactNode; className?: string; qa?: string }) {
  return (
    <section data-qa={qa} className={cx('rounded-card border border-line bg-surface shadow-card', className)}>
      {children}
    </section>
  )
}

/**
 * A screen's title, with what goes under it and its action. `back`: a screen opened from another one (an
 * editor, a detail) has the way back at the start of its title, pointing the way the text reads back.
 */
export function ScreenHeader({ title, action, sub, back }: { title: string; action?: ReactNode; sub?: ReactNode; back?: { label: string; onClick: () => void } }) {
  return (
    <div className="mb-4 flex min-h-control flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-center gap-1">
        {back && <BackButton label={back.label} onClick={back.onClick} className="-ms-2.5" />}
        <div className="min-w-0">
          <h1 id="screen-title" tabIndex={-1} className="text-balance text-title text-fg outline-none">
            {title}
          </h1>
          {sub && <div className="text-label text-fg-2">{sub}</div>}
        </div>
      </div>
      {action}
    </div>
  )
}

/** Back to where the person came from: an arrow that points the way the text reads back (right in Kurdish and Arabic). */
export function BackButton({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return <IconButton label={label} icon={ArrowLeft} iconClassName="rtl:rotate-180" onClick={onClick} data-qa="back" className={className} />
}

export function SectionTitle({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="mb-2 flex min-h-control items-center justify-between gap-3">
      <h2 id={id} className="text-body text-fg">
        {children}
      </h2>
      {action}
    </div>
  )
}

interface FieldProps {
  label: string
  /** The label stays for screen readers but is not shown, when a heading above already says it. */
  hideLabel?: boolean
  hint?: string
  error?: string
  children: (props: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode
}

/** Label, control, hint and error, wired together for screen readers. */
export function Field({ label, hideLabel, hint, error, children }: FieldProps) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-label text-fg'}>
        {label}
      </label>
      {children({ id, describedBy, invalid: Boolean(error) })}
      {hint && (
        <p id={hintId} className="text-caption text-fg-3">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

export const inputClass = (invalid?: boolean) =>
  cx(
    'w-full rounded-control border bg-surface px-3 text-field text-fg placeholder:text-fg-3',
    'focus:border-accent focus:shadow-[0_0_0_3px_var(--c-tint)] focus-visible:outline-offset-0',
    invalid ? 'border-danger' : 'border-line-strong',
  )

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Drawn in the error colour, and told to a screen reader. */
  invalid?: boolean
  ref?: Ref<HTMLTextAreaElement>
}

/**
 * A text box exactly as tall as its words: one line (the height of an input) while empty or short, a line more
 * for each line written, and from about eleven lines on it scrolls inside. There is never a blank line under the
 * text. Browsers with CSS field-sizing (Chrome 123, Safari 26.2, Firefox 152 on) size it themselves; on older
 * ones (an iPhone not yet on iOS 26.2) the few lines below do the same.
 */
export function TextArea({ invalid, className, ref, ...rest }: TextAreaProps) {
  const own = useRef<HTMLTextAreaElement | null>(null)
  const setRef = useCallback(
    (el: HTMLTextAreaElement | null) => {
      own.current = el
      if (typeof ref === 'function') ref(el)
      else if (ref) ref.current = el
    },
    [ref],
  )
  const { value, placeholder } = rest
  // Sized again whenever the words (or, empty, the placeholder) change...
  useLayoutEffect(() => {
    if (own.current && !sizesItself()) fitToWords(own.current, String(value ?? ''), placeholder)
  }, [value, placeholder])
  // ...and when the box gets wider or narrower (a turned phone, a panel opening), as its lines wrap anew.
  useLayoutEffect(() => {
    const el = own.current
    if (!el || sizesItself() || typeof ResizeObserver === 'undefined') return
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fitToWords(el, el.value, el.placeholder)
    })
    observer.observe(el)
    // The words are measured again once the app's font has loaded: its letters are not the fallback's width.
    void document.fonts?.ready.then(() => own.current === el && fitToWords(el, el.value, el.placeholder))
    return () => observer.disconnect()
  }, [])
  return (
    <textarea
      ref={setRef}
      rows={1}
      aria-invalid={invalid}
      {...rest}
      className={cx(inputClass(invalid), 'block max-h-72 min-h-control resize-none py-field-y [field-sizing:content]', className)}
    />
  )
}

let fieldSizing: boolean | undefined
/** Whether the browser grows a text box with its words by itself (CSS field-sizing: content). */
const sizesItself = () => (fieldSizing ??= typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content'))

// What decides how the words wrap and how tall each line is: copied onto the hidden ruler before measuring.
const RULER_STYLES = [
  'box-sizing',
  'width',
  'direction',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'font-feature-settings',
  'letter-spacing',
  'line-height',
  'word-spacing',
  'word-break',
  'overflow-wrap',
  'white-space',
  'tab-size',
  'text-indent',
  'text-transform',
  'text-rendering',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
]
let ruler: HTMLTextAreaElement | null = null

/**
 * For browsers without field-sizing: the words are measured in a hidden copy of the box (so the box itself never
 * shrinks for a moment, which would make the screen jump while typing), and the box is set to that height; its
 * own min- and max-height still hold.
 */
function fitToWords(el: HTMLTextAreaElement, value: string, placeholder: string | undefined) {
  // Not on the screen (in a closed row): it is measured when it appears, as its width changes from 0.
  if (!el.isConnected || el.clientWidth === 0) return
  if (!ruler) {
    ruler = document.createElement('textarea')
    ruler.setAttribute('aria-hidden', 'true')
    ruler.tabIndex = -1
    ruler.rows = 1
    // Fixed in the top corner, 0px tall and unseen: it never shows and never widens the page (not even in Kurdish
    // and Arabic, where a page would scroll towards the left).
    ruler.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;overflow:hidden;height:0;min-height:0;max-height:none'
  }
  if (!ruler.isConnected) document.body.append(ruler)
  const style = getComputedStyle(el)
  for (const name of RULER_STYLES) ruler.style.setProperty(name, style.getPropertyValue(name))
  // Empty, the box is as tall as its placeholder, as with field-sizing; a space keeps one line.
  ruler.value = value || placeholder || ' '
  const border = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)
  el.style.height = `${ruler.scrollHeight + border}px`
}

interface Option<T extends string> {
  value: T
  label: string
  lang?: string
}

export function Segmented<T extends string>({
  name,
  value,
  options,
  onChange,
  legend,
}: {
  name: string
  value: T
  options: readonly Option<T>[]
  onChange: (value: T) => void
  legend: string
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-label text-fg">{legend}</legend>
      {/* One outlined row, split by hairlines; the chosen part is tinted. The outline is drawn outside the row,
          so each part keeps the device's full control height. */}
      <div className="grid h-control overflow-hidden rounded-control bg-surface shadow-[0_0_0_1px_var(--c-line-strong)]" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option, index) => (
          <label key={option.value} className={cx('group relative block', index > 0 && 'border-s border-line-strong')}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span
              lang={option.lang}
              data-qa="segment"
              data-value={option.value}
              className={cx(
                'flex h-full cursor-pointer items-center justify-center px-2 text-label text-fg-2',
                'hover:bg-subtle hover:text-fg group-active:bg-subtle peer-checked:bg-tint peer-checked:text-accent-text',
                'peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-accent',
              )}
            >
              <span className="truncate">{option.label}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/* ------------------------------------------------------------------ empty states */

/**
 * A section or a filter with nothing to show, or a list that could not load: one short plain line (i18n/empty:
 * English in every language), centred where the list would be, 16px in the second grey. No icon, no heading,
 * no frame, no way out but one: a list that could not load keeps a quiet "Try again" 16px under it. 64px above
 * and under it on a screen; `compact` (inside a panel, or a section of a screen) 40px. A polite status, so a
 * filter that turns up nothing is also said to people who listen to the screen.
 */
export function EmptyNote({ text, retry, compact = false, qa = 'empty-note', className }: { text: string; retry?: { onClick: () => void; qa: string }; compact?: boolean; qa?: string; className?: string }) {
  return (
    <div data-qa={qa} role="status" className={cx('flex flex-col items-center px-4 text-center', compact ? 'py-10' : 'py-16', className)}>
      <p lang="en" dir="ltr" className="text-body text-fg-2">
        {text}
      </p>
      {retry && (
        <Button variant="secondary" lang="en" dir="ltr" onClick={retry.onClick} data-qa={retry.qa} className="mt-4">
          {EMPTY.retry}
        </Button>
      )}
    </div>
  )
}

/** A result's tint: done (blue), waiting on something (amber), being checked (grey). */
const RESULT_TONE = { good: 'bg-tint', warn: 'bg-warn-tint', neutral: 'bg-subtle' } as const

/**
 * What just happened, on top of a summary (a purchase made, a payment checked): a tinted note, no frame, in its
 * outcome's colour (`tone`), with its mark in a 24px place (a ✓, the loading ring, a clock), what happened in 16px
 * and one line under it; `children`: its one button, under them.
 */
export function ResultBanner({
  qa,
  state,
  tone = 'good',
  mark,
  title,
  body,
  children,
}: {
  qa: string
  state?: string
  tone?: keyof typeof RESULT_TONE
  mark: ReactNode
  title: string
  body?: string
  children?: ReactNode
}) {
  return (
    <div data-qa={qa} data-state={state} role="status" aria-live="polite" className={cx('mb-4 flex items-start gap-3 rounded-card p-4', RESULT_TONE[tone])}>
      <span className="flex size-6 shrink-0 items-center justify-center">{mark}</span>
      <div className="min-w-0 flex-1">
        <p className="text-body text-fg">{title}</p>
        {body && <p className="mt-0.5 text-label text-fg-2">{body}</p>}
        {children}
      </div>
    </div>
  )
}

export interface EmptyAction {
  label: string
  /** A screen to go to, or what the button does. */
  to?: string
  onClick?: () => void
  qa?: string
}

/**
 * A place that is not there (a page, template or purchase not found), a part that failed, or one a plan opens has
 * one plain shape (an empty section or filter says so with EmptyNote instead): one icon for what belongs there on
 * a soft blue tile, a short heading, one short line on what fills it, and at most one action, always the same
 * quiet (outlined) button. No drawings and no stack of texts: only the icon and the few words change. A 48 px tile (12 px corners, a 24 px icon) and an 18 px heading; `compact`
 * (inside a panel): a 40 px tile and a 16 px heading. Then 16 / 4 / 20 px steps; the text column stops at 44
 * characters. `frame`: a card of its own on a screen; `inset` inside a form (no shadow, the subtle fill); `none`
 * inside a panel or a card that is already there. `actions`: where a place needs more than the one button (a
 * screen that is only this: choosing a page, a page not found), its buttons in the same row.
 */
export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  actions,
  frame = 'card',
  compact = false,
  heading = 'h2',
  qa = 'empty-state',
  className,
}: {
  icon: IconComponent
  title: string
  body?: ReactNode
  action?: EmptyAction
  actions?: ReactNode
  frame?: 'card' | 'inset' | 'none'
  compact?: boolean
  heading?: 'h1' | 'h2' | 'h3' | 'p'
  qa?: string
  className?: string
}) {
  const Heading = heading
  const uid = useId()
  // A screen whose whole content this is (not found) has it as its title, which a new screen focuses.
  const id = heading === 'h1' ? 'screen-title' : uid
  return (
    <section
      data-qa={qa}
      aria-labelledby={id}
      className={cx(
        'flex flex-col items-center text-center',
        frame === 'card' && 'rounded-card border border-line bg-surface px-5 py-10 shadow-card sm:px-8',
        frame === 'inset' && 'rounded-card border border-line bg-subtle px-5 py-8',
        frame === 'none' && 'px-4 py-8',
        className,
      )}
    >
      <span aria-hidden="true" data-qa="empty-mark" className={cx('flex shrink-0 items-center justify-center bg-tint', compact ? 'size-10 rounded-card' : 'size-12 rounded-panel')}>
        <Icon size={compact ? 20 : 24} className="text-icon" />
      </span>
      <Heading id={id} className={cx('mt-4 max-w-[34ch] text-balance text-fg', compact ? 'text-body' : 'text-title-sm', heading === 'h1' && 'outline-none')} tabIndex={heading === 'h1' ? -1 : undefined}>
        {title}
      </Heading>
      {body && <p className="mt-1 max-w-[44ch] text-balance text-label text-fg-2">{body}</p>}
      {action && <EmptyStateAction action={action} qa={qa} />}
      {actions && <div className="mt-5 flex w-full flex-col items-stretch justify-center gap-2.5 sm:w-auto sm:flex-row sm:items-center">{actions}</div>}
    </section>
  )
}

function EmptyStateAction({ action, qa }: { action: EmptyAction; qa: string }) {
  const name = action.qa ?? `${qa}-action`
  if (action.to) {
    return (
      <Button asChild variant="secondary" className="mt-5 min-w-36">
        <Link to={action.to} data-qa={name}>
          {action.label}
        </Link>
      </Button>
    )
  }
  return (
    <Button variant="secondary" onClick={action.onClick} data-qa={name} className="mt-5 min-w-36">
      {action.label}
    </Button>
  )
}

/* ------------------------------------------------------------------ toasts */

interface ToastAction {
  label: string
  run: () => void
}

interface ToastItem {
  id: number
  text: string
  action?: ToastAction
}

let toasts: readonly ToastItem[] = []
let toastId = 0
const toastListeners = new Set<() => void>()
const emitToasts = () => toastListeners.forEach((l) => l())

const dismiss = (id: number) => {
  if (!toasts.some((t) => t.id === id)) return
  toasts = toasts.filter((t) => t.id !== id)
  emitToasts()
}

/**
 * A short confirmation at the bottom of the screen, read out by screen readers. It rises in and, just before
 * it goes, fades down (index.css, .wb-toast; its times in lib/motion.ts). With an action (such as Undo) it stays a
 * little longer.
 */
export function toast(text: string, action?: ToastAction) {
  const id = ++toastId
  toasts = [...toasts.slice(-2), { id, text, action }]
  emitToasts()
  window.setTimeout(() => dismiss(id), action ? MOTION.toast.stayLongMs : MOTION.toast.stayMs)
}

function subscribeToasts(listener: () => void) {
  toastListeners.add(listener)
  return () => {
    toastListeners.delete(listener)
  }
}

export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, () => toasts, () => toasts)
  // Outside the app's root, so a toast's Undo still answers while a panel or a sheet makes the page behind inert.
  return createPortal(
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[70] flex flex-col items-center gap-2 px-4 pb-[max(16px,env(safe-area-inset-bottom))]"
    >
      {items.map((item) =>
        item.action ? (
          <div key={item.id} data-qa="toast" className="wb-toast wb-toast-long pointer-events-auto flex items-center gap-1 rounded-control bg-fg py-0.5 pe-1 ps-3.5 text-label text-bg shadow-overlay">
            <span className="py-1.5">{item.text}</span>
            <button
              type="button"
              data-qa="toast-action"
              onClick={() => {
                dismiss(item.id)
                item.action?.run()
              }}
              className="h-control px-3 text-label text-bg underline underline-offset-4 hover:opacity-80"
            >
              {item.action.label}
            </button>
          </div>
        ) : (
          <p key={item.id} data-qa="toast" className="wb-toast rounded-control bg-fg px-3.5 py-2.5 text-label text-bg shadow-overlay">
            {item.text}
          </p>
        ),
      )}
    </div>,
    document.body,
  )
}
