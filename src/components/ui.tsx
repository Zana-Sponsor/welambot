import { useId, useLayoutEffect, useRef, useSyncExternalStore, type ButtonHTMLAttributes, type CSSProperties, type ReactNode, type Ref } from 'react'
import { cx } from '../lib/cx'
import { ArrowLeft, Check, type IconComponent } from './icons'
import { Picture } from './Picture'

/*
 * The building blocks. One brand colour; soft corners from one scale (index.css --radius-*); badges,
 * chips, ✓ marks, avatars and switches are round. Everything that can be pressed gives way a little under
 * the finger (a 3% press), so taps feel answered at once.
 */

/**
 * The press, for buttons: a slight shrink that comes at once (75 ms) and eases back (150 ms). No movement for
 * people who ask for less motion.
 */
export const PRESS =
  'transition-[transform,background-color,color,border-color,box-shadow,opacity] duration-150 ease-soft active:scale-[0.97] active:duration-75 motion-reduce:active:scale-100'

/**
 * The press for large tappable cards (a package, a page in a list): the colour answers, nothing moves, so a
 * finger that starts a scroll on a card does not make it jump.
 */
export const CARD_PRESS = 'transition-[background-color,border-color,box-shadow] duration-150 ease-soft active:duration-75'

/**
 * The press for rows (a page in the list, a section in the menu, a link that reads as a row): the colour answers
 * under the finger and the row gives way a little (1.5%), like a button.
 */
export const ROW_PRESS =
  'transition-[background-color,color,border-color,transform] duration-150 ease-soft active:scale-[0.985] active:duration-75 motion-reduce:active:scale-100'

/** The colour a row that is not the chosen one takes under the pointer and the finger (the chosen one stays tinted). */
export const ROW_TINT = 'hover:bg-subtle active:bg-tint'

/**
 * A row keeps its words in the middle: what leads (an avatar, an icon) and what ends it (a ✓, a chevron, or
 * nothing) sit in slots of the same width, so the text is centred on the row instead of pushed to one side.
 */
export const ROW_GRID = 'grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-3 text-center'

/** A sheet's or a panel's header: the title in the middle, an action at the start, the close button at the end. */
export const HEADER_GRID = 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'destructive'

/*
 * Shadows are crisp (index.css --shadow-button*): a 1px contact shadow, hairline light and shade on solid
 * buttons, an inset when pressed. No coloured glow, so a button's edge stays sharp on every background.
 */
const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent shadow-button-solid hover:bg-accent-hover active:bg-accent-press active:shadow-pressed',
  secondary: 'border border-line-strong bg-surface text-fg shadow-button hover:bg-subtle active:bg-tint active:shadow-pressed',
  ghost: 'text-accent-text hover:bg-tint active:bg-tint',
  danger: 'border border-line-strong bg-surface text-danger shadow-button hover:bg-danger-tint active:bg-danger-tint active:shadow-pressed',
  /* The confirm button of a destructive dialog. */
  destructive: 'bg-danger text-bg shadow-button-solid hover:opacity-90 active:opacity-90 active:shadow-pressed',
}

/** Class names for anything that looks like a button, links included. */
export function buttonClass(variant: ButtonVariant = 'primary', extra?: string): string {
  return cx(
    // 48px with 16px words on phones (as in the leading phone apps), 44px with 15px words from 1024px.
    'inline-flex h-12 shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-control px-4 text-center text-body lg:h-11 lg:text-label',
    PRESS,
    'disabled:pointer-events-none disabled:opacity-45 disabled:shadow-none',
    VARIANTS[variant],
    extra,
  )
}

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
      className={cx('relative inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-fg hover:bg-subtle active:bg-tint', PRESS, className)}
      {...rest}
    >
      <Icon size={22} className={cx('text-icon', iconClassName)} />
      {badge !== undefined && badge > 0 && (
        <span
          aria-hidden="true"
          data-qa="badge"
          data-round=""
          // Digits sit higher in the Kurdish and Arabic Rabar files (their baseline is lifted for letters): the
          // count goes down by as much (1.5px, 0.5px) so it stays in the circle's middle.
          className="absolute end-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-canvas bg-badge px-1 text-[11px] leading-[14px] text-white tabular-nums [&:lang(ar)]:pt-px [&:lang(ckb)]:pt-[3px]"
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

/** A small rounded label: "Recommended", a saving, a count. */
export function Pill({ children, tone = 'plain', className }: { children: ReactNode; tone?: 'plain' | 'accent' | 'tint'; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill px-3 text-caption',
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

interface SwitchProps {
  checked: boolean
  onChange: () => void
  label: string
  disabled?: boolean
  qa?: string
  /** At the end of a row (the default), the track lines up with the row's edge; in a centred group it does not. */
  edge?: boolean
}

/** One-click on/off. The visible pill sits inside a 44px target. */
export function Switch({ checked, onChange, label, disabled, qa, edge = true }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      data-qa={qa}
      // The 56×44 touch area is wider than the 46px track; pulling the end edge in by the difference
      // lines the track up with the content edge of the row it ends.
      className={cx('group inline-flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-45', edge && '-me-[5px]')}
    >
      <span
        data-round=""
        className={cx(
          'relative inline-flex h-[26px] w-[46px] items-center rounded-full border-2 transition-colors duration-200 ease-soft',
          checked ? 'border-accent bg-accent' : 'border-switch-off bg-surface',
        )}
      >
        {/* The knob slides across, and stretches a little towards where it goes while pressed. */}
        <span
          className={cx(
            'absolute start-[3px] h-4 w-4 rounded-full transition-[transform,width,background-color] duration-200 ease-soft group-active:w-5',
            checked ? 'bg-on-accent ltr:translate-x-5 rtl:-translate-x-5 group-active:ltr:translate-x-4 group-active:rtl:-translate-x-4' : 'bg-switch-off',
          )}
        />
      </span>
    </button>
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
 * A screen's title in the middle of the screen, what goes under it (centred too), and its action under them.
 * `back`: a screen opened from another one (an editor, a detail) has the way back at the start of the title's
 * line, pointing the way the text reads back, with an empty place of the same width at the end, so the title
 * stays in the middle.
 */
export function ScreenHeader({ title, action, sub, back }: { title: string; action?: ReactNode; sub?: ReactNode; back?: { label: string; onClick: () => void } }) {
  return (
    <div data-qa="screen-header" className="mb-5 flex flex-col items-center gap-3 text-center lg:mb-8">
      <div className="grid w-full grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2">
        <span className="flex justify-self-start">{back && <BackButton label={back.label} onClick={back.onClick} />}</span>
        <h1 id="screen-title" tabIndex={-1} className="text-balance text-display-sm text-fg outline-none">
          {title}
        </h1>
        <span />
      </div>
      {sub && <div className="-mt-1.5 flex max-w-full justify-center text-label text-fg-2">{sub}</div>}
      {action && <div className="flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  )
}

/** Back to where the person came from: an arrow that points the way the text reads back (right in Kurdish and Arabic). */
export function BackButton({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return <IconButton label={label} icon={ArrowLeft} iconClassName="rtl:rotate-180" onClick={onClick} data-qa="back" className={className} />
}

/** A section's title in the middle; its action (a "see all") at the end, an empty place as wide at the start. */
export function SectionTitle({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className={cx('mb-3 min-h-11', HEADER_GRID)}>
      <span />
      <h2 id={id} className="text-center text-title-sm text-fg">
        {children}
      </h2>
      <div className="flex justify-self-end">{action}</div>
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
    'w-full rounded-control border bg-surface px-3.5 text-body text-fg placeholder:text-fg-3 transition-[border-color,box-shadow] duration-100',
    'focus:border-accent focus:shadow-[0_0_0_4px_var(--c-tint)] focus-visible:outline-offset-0',
    invalid ? 'border-danger' : 'border-line-strong',
  )

interface Option<T extends string> {
  value: T
  label: string
  lang?: string
}

/**
 * The chosen part of a segmented control or a tab bar is a thumb that slides to it (index.css .wb-thumb, 280 ms),
 * the way it does in a phone's own controls; the parts are of equal width, so every label sits in the middle of
 * its part and the thumb moves by whole steps. `--n` parts, `--i` the chosen one.
 */
const thumbVars = (count: number, index: number) => ({ '--n': count, '--i': Math.max(0, index) }) as CSSProperties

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
  const index = options.findIndex((option) => option.value === value)
  return (
    <fieldset>
      <legend className="mb-2 w-full text-center text-label text-fg">{legend}</legend>
      <div
        data-qa="segmented"
        className="relative grid gap-1 rounded-control bg-subtle p-1"
        style={{ ...thumbVars(options.length, index), gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        <span aria-hidden="true" data-qa="thumb" className={cx('wb-thumb rounded-control bg-accent shadow-card', index < 0 && 'opacity-0')} />
        {options.map((option) => (
          <label key={option.value} className="relative block">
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
              className={cx(
                'flex h-11 cursor-pointer select-none items-center justify-center rounded-control px-2 text-center text-label text-fg-2',
                'transition-[color,transform] duration-200 ease-soft active:scale-[0.96] active:duration-75 motion-reduce:active:scale-100',
                'hover:text-fg peer-checked:text-on-accent',
                'peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-4 peer-focus-visible:outline-on-accent',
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

/**
 * Tabs that switch content in place (no page change): a rounded track whose chosen part is a lifted thumb that
 * slides (and widens or narrows) to the tab chosen. Tabs share the track equally and never cut their words: on a
 * narrow phone a long set scrolls sideways. The thumb is placed from the chosen tab's own box, without
 * sliding the first time (index.css .wb-tab-thumb).
 */
export function Tabs<T extends string>({
  value,
  options,
  onChange,
  label,
  qa,
}: {
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
  label: string
  qa?: string
}) {
  const index = options.findIndex((option) => option.value === value)
  const listRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const list = listRef.current
    const thumb = thumbRef.current
    if (!list || !thumb) return
    const place = () => {
      const tab = list.querySelectorAll<HTMLElement>('[role=tab]')[index]
      thumb.style.opacity = tab ? '1' : '0'
      if (!tab) return
      thumb.style.width = `${tab.offsetWidth}px`
      thumb.style.transform = `translateX(${tab.offsetLeft}px)`
    }
    place()
    const frame = requestAnimationFrame(() => (thumb.dataset.placed = ''))
    const observer = new ResizeObserver(place)
    observer.observe(list)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [index, options.length])
  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      data-qa={qa}
      className="relative mx-auto flex w-full gap-1 overflow-x-auto rounded-card bg-line p-1 [scrollbar-width:none] sm:w-fit dark:bg-subtle"
    >
      <span ref={thumbRef} aria-hidden="true" data-qa="thumb" className="wb-tab-thumb rounded-control bg-surface opacity-0 shadow-card dark:bg-line-strong" />
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            data-value={option.value}
            onClick={() => onChange(option.value)}
            className={cx(
              'relative h-11 min-w-fit flex-1 shrink-0 basis-0 select-none whitespace-nowrap rounded-control px-3.5 text-center text-label sm:px-7',
              'transition-[color,transform] duration-200 ease-soft active:scale-[0.96] active:duration-75 motion-reduce:active:scale-100',
              selected ? 'text-fg' : 'text-fg-2 hover:text-fg',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Nothing to show yet: an icon in a soft circle, a short title, one line on what fills this place, and at most
 * one quiet (outlined) action. 48px circle, then 16 / 4 / 20px steps; the text column stops at 36 characters.
 */
export function EmptyState({ title, body, action, icon: Icon }: { title: string; body?: string; action?: ReactNode; icon?: IconComponent }) {
  return (
    <div data-qa="empty-state" className="flex flex-col items-center rounded-card border border-line bg-surface px-6 py-10 text-center shadow-card sm:py-12">
      {Icon && (
        <span aria-hidden="true" className="mb-4 flex size-12 items-center justify-center rounded-control bg-tint">
          <Icon size={24} className="text-icon" />
        </span>
      )}
      <p className="text-body text-fg">{title}</p>
      {body && <p className="mt-1 max-w-[40ch] text-balance text-label text-fg-2">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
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
 * A short confirmation at the bottom of the screen, read out by screen readers.
 * With an action (such as Undo) it stays a little longer.
 */
export function toast(text: string, action?: ToastAction) {
  const id = ++toastId
  toasts = [...toasts.slice(-2), { id, text, action }]
  emitToasts()
  window.setTimeout(() => dismiss(id), action ? 6000 : 3200)
}

function subscribeToasts(listener: () => void) {
  toastListeners.add(listener)
  return () => {
    toastListeners.delete(listener)
  }
}

export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, () => toasts, () => toasts)
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[70] flex flex-col items-center gap-2 px-4 pb-[max(16px,env(safe-area-inset-bottom))]"
    >
      {items.map((item) =>
        item.action ? (
          <div key={item.id} data-qa="toast" className="pointer-events-auto flex animate-toast-in items-center gap-2 rounded-control bg-fg py-1 pe-1 ps-4 text-center text-label text-bg shadow-overlay">
            <span className="py-2">{item.text}</span>
            <button
              type="button"
              data-qa="toast-action"
              onClick={() => {
                dismiss(item.id)
                item.action?.run()
              }}
              className="h-11 rounded-control px-3 text-label text-bg underline underline-offset-4 transition-[opacity,transform] duration-150 ease-soft hover:opacity-80 active:scale-[0.96] active:duration-75 motion-reduce:active:scale-100"
            >
              {item.action.label}
            </button>
          </div>
        ) : (
          <p key={item.id} data-qa="toast" className="animate-toast-in rounded-control bg-fg px-4 py-3 text-center text-label text-bg shadow-overlay">
            {item.text}
          </p>
        ),
      )}
    </div>
  )
}
