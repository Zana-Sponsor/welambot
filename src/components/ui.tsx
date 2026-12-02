import { useEffect, useId, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react'
import { Link } from '../app/router'
import { cx } from '../lib/cx'
import { ArrowLeft, Check, type IconComponent } from './icons'
import type { ArtName } from './illustrations'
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

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'destructive'

/*
 * Shadows are soft and crisp (index.css --shadow-button*): a 1px contact shadow under outlined buttons; solid
 * ones a hairline of light and a soft shadow of their own colour; an inset when pressed. A button that cannot
 * be used now is drawn quiet, in the subtle fill with grey words (not faded, so it stays readable as itself); one
 * that is busy keeps its colours, shows the loading orbit, and takes no second tap.
 */
const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'wb-solid bg-accent text-on-accent shadow-button-solid hover:bg-accent-hover active:bg-accent-press active:shadow-pressed',
  secondary: 'wb-quiet border border-line-strong bg-surface text-fg shadow-button hover:bg-subtle active:bg-tint active:shadow-pressed',
  ghost: 'wb-ghost text-accent-text hover:bg-tint active:bg-tint',
  danger: 'wb-quiet border border-line-strong bg-surface text-danger shadow-button hover:bg-danger-tint active:bg-danger-tint active:shadow-pressed',
  /* The confirm button of a destructive dialog. */
  destructive: 'wb-solid bg-danger text-bg shadow-button-danger hover:opacity-90 active:opacity-90 active:shadow-pressed',
}

/** Class names for anything that looks like a button, links included (disabled looks: index.css, .wb-solid). */
export function buttonClass(variant: ButtonVariant = 'primary', extra?: string): string {
  return cx(
    'inline-flex h-11 shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-control px-4 text-label',
    PRESS,
    'disabled:pointer-events-none disabled:shadow-none aria-busy:pointer-events-none aria-busy:cursor-progress',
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
}

/** One-click on/off. The visible pill sits inside a 44px target. */
export function Switch({ checked, onChange, label, disabled, qa }: SwitchProps) {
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
      className="group -me-[5px] inline-flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-45"
    >
      <span
        data-round=""
        className={cx(
          'relative inline-flex h-[26px] w-[46px] items-center rounded-full border-2 transition-colors duration-150',
          checked ? 'border-accent bg-accent' : 'border-switch-off bg-surface',
        )}
      >
        <span
          className={cx(
            'absolute start-[3px] size-4 rounded-full transition-transform duration-150 ease-soft',
            checked ? 'bg-on-accent ltr:translate-x-5 rtl:-translate-x-5' : 'bg-switch-off',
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
 * A screen's title, with what goes under it and its action. `back`: a screen opened from another one (an
 * editor, a detail) has the way back at the start of its title, pointing the way the text reads back.
 */
export function ScreenHeader({ title, action, sub, back }: { title: string; action?: ReactNode; sub?: ReactNode; back?: { label: string; onClick: () => void } }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 items-center gap-1.5">
        {back && <BackButton label={back.label} onClick={back.onClick} className="-ms-2.5" />}
        <div className="min-w-0">
          <h1 id="screen-title" tabIndex={-1} className="text-balance text-display-sm text-fg outline-none">
            {title}
          </h1>
          {sub && <div className="mt-1 text-label text-fg-2">{sub}</div>}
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
    <div className="mb-3 flex min-h-11 items-center justify-between gap-3">
      <h2 id={id} className="text-title-sm text-fg">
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
    'w-full rounded-control border bg-surface px-3.5 text-body text-fg placeholder:text-fg-3 transition-[border-color,box-shadow] duration-100',
    'focus:border-accent focus:shadow-[0_0_0_4px_var(--c-tint)] focus-visible:outline-offset-0',
    invalid ? 'border-danger' : 'border-line-strong',
  )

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
      <legend className="mb-2 text-label text-fg">{legend}</legend>
      <div className="grid gap-1 rounded-control bg-subtle p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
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
              data-value={option.value}
              className={cx(
                'flex h-11 cursor-pointer items-center justify-center rounded-control px-2 text-label text-fg-2 transition-colors duration-100',
                'hover:text-fg peer-checked:bg-accent peer-checked:text-on-accent peer-checked:shadow-card',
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

/** Tabs that switch content in place (no page change): a rounded track with the chosen part lifted. */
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
  return (
    <div
      role="tablist"
      aria-label={label}
      data-qa={qa}
      className="flex w-full gap-1 overflow-x-auto rounded-card bg-line p-1 [scrollbar-width:none] sm:w-fit dark:bg-subtle"
    >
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
              'h-11 min-w-11 flex-1 shrink-0 rounded-control px-4 text-label transition-[background-color,color,box-shadow] duration-150 ease-soft sm:flex-none sm:px-6',
              selected ? 'bg-surface text-fg shadow-card dark:bg-line-strong' : 'text-fg-2 hover:text-fg',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/* ------------------------------------------------------------------ empty states */

type Illustrations = typeof import('./illustrations')
let illustrations: Illustrations | null = null
let illustrationsLoading: Promise<Illustrations> | null = null

/** The illustrations are a download of their own: fetched by the first empty state, or ahead when the app is idle. */
export function loadIllustrations(): Promise<Illustrations> {
  illustrationsLoading ??= import('./illustrations').then(
    (module) => (illustrations = module),
    (error: unknown) => {
      illustrationsLoading = null
      throw error
    },
  )
  return illustrationsLoading
}

/**
 * The illustration's square, kept at its size from the start so nothing moves when the drawing arrives (at
 * once once it has been fetched; the first time it fades in).
 */
function Art({ name, size }: { name: ArtName; size: number }) {
  const [ready, setReady] = useState(() => illustrations !== null)
  const [late] = useState(() => illustrations === null)
  useEffect(() => {
    if (ready) return
    let live = true
    loadIllustrations().then(
      () => live && setReady(true),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [ready])
  const Drawing = illustrations?.Illustration
  return (
    <span aria-hidden="true" style={{ width: size, height: size }} className={cx('block shrink-0', late && ready && 'animate-[wb-appear_200ms_ease-out_both]')}>
      {ready && Drawing && <Drawing name={name} size={size} />}
    </span>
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
 * Every place with nothing to show (empty, not found, failed to load, or opened by a plan) has the same shape:
 * Welambot's own illustration for that place, a short heading, one or two lines on what fills it, and at most
 * one action, always the same quiet (outlined) button. Only the drawing and the words change. 96 px drawing,
 * then 20 / 6 / 24 px steps; the text column stops at 40 characters. `frame`: a card of its own on a screen;
 * `inset` inside a form (no shadow, the subtle fill); `none` inside a panel or a card that is already there.
 * `children`: more under the words (the plans' locks: what a plan adds, as ticked lines). `actions`: where a
 * place needs more than the one button (a screen that is only this: choosing a page, a page not found), its
 * buttons in the same row.
 */
export function EmptyState({
  art,
  title,
  body,
  children,
  action,
  actions,
  frame = 'card',
  compact = false,
  heading = 'h2',
  qa = 'empty-state',
  className,
}: {
  art: ArtName
  title: string
  body?: ReactNode
  children?: ReactNode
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
        frame === 'card' && 'rounded-card border border-line bg-surface px-6 py-10 shadow-card sm:px-8 sm:py-12',
        frame === 'inset' && 'rounded-card border border-line bg-subtle px-5 py-8 sm:px-8',
        frame === 'none' && 'px-4 py-8',
        className,
      )}
    >
      <Art name={art} size={compact ? 80 : 96} />
      <Heading id={id} className={cx('mt-5 max-w-[34ch] text-balance text-title-sm text-fg', heading === 'h1' && 'outline-none')} tabIndex={heading === 'h1' ? -1 : undefined}>
        {title}
      </Heading>
      {body && <p className="mt-1.5 max-w-[40ch] text-balance text-label text-fg-2">{body}</p>}
      {children}
      {action && <EmptyStateAction action={action} qa={qa} />}
      {actions && <div className="mt-6 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center">{actions}</div>}
    </section>
  )
}

function EmptyStateAction({ action, qa }: { action: EmptyAction; qa: string }) {
  const className = buttonClass('secondary', 'mt-6 min-w-40')
  if (action.to) {
    return (
      <Link to={action.to} data-qa={action.qa ?? `${qa}-action`} className={className}>
        {action.label}
      </Link>
    )
  }
  return (
    <button type="button" onClick={action.onClick} data-qa={action.qa ?? `${qa}-action`} className={className}>
      {action.label}
    </button>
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
 * it goes, fades down (index.css, .wb-toast). With an action (such as Undo) it stays a little longer.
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
          <div key={item.id} data-qa="toast" className="wb-toast wb-toast-long pointer-events-auto flex items-center gap-2 rounded-control bg-fg py-1 pe-1 ps-4 text-label text-bg shadow-overlay">
            <span className="py-2">{item.text}</span>
            <button
              type="button"
              data-qa="toast-action"
              onClick={() => {
                dismiss(item.id)
                item.action?.run()
              }}
              className="h-11 px-3 text-label text-bg underline underline-offset-4 hover:opacity-80"
            >
              {item.action.label}
            </button>
          </div>
        ) : (
          <p key={item.id} data-qa="toast" className="wb-toast rounded-control bg-fg px-4 py-3 text-label text-bg shadow-overlay">
            {item.text}
          </p>
        ),
      )}
    </div>
  )
}
