import { useId, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { Link } from '../../app/router'
import { cx } from '../../lib/cx'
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
      className={cx('relative inline-flex size-control shrink-0 items-center justify-center rounded-control text-fg hover:bg-subtle active:bg-tint', PRESS, className)}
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
    'w-full rounded-control border bg-surface px-3 text-field text-fg placeholder:text-fg-3 transition-[border-color,box-shadow] duration-100',
    'focus:border-accent focus:shadow-[0_0_0_3px_var(--c-tint)] focus-visible:outline-offset-0',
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
      <legend className="mb-1.5 text-label text-fg">{legend}</legend>
      {/* One outlined row, split by hairlines; the chosen part is tinted. The outline is drawn outside the row,
          so each part keeps the device's full control height. */}
      <div className="grid h-control overflow-hidden rounded-control bg-surface shadow-[0_0_0_1px_var(--c-line-strong)]" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option, index) => (
          <label key={option.value} className={cx('relative block', index > 0 && 'border-s border-line-strong')}>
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
                'flex h-full cursor-pointer items-center justify-center px-2 text-label text-fg-2 transition-colors duration-100',
                'hover:bg-subtle hover:text-fg peer-checked:bg-tint peer-checked:text-accent-text',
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

export interface EmptyAction {
  label: string
  /** A screen to go to, or what the button does. */
  to?: string
  onClick?: () => void
  qa?: string
}

/**
 * Every place with nothing to show (empty, not found, failed to load, or opened by a plan) has the same plain
 * shape: one small outlined icon for what belongs there, a short heading, one short line on what fills it, and
 * at most one action, always the same quiet (outlined) button. No drawings and no stack of texts: only the icon
 * and the few words change. A 40 px tile, then 16 / 4 / 20 px steps; the text column stops at 44 characters.
 * `frame`: a card of its own on a screen; `inset` inside a form (no shadow, the subtle fill); `none` inside a
 * panel or a card that is already there. `actions`: where a place needs more than the one button (a screen that
 * is only this: choosing a page, a page not found), its buttons in the same row.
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
      <span aria-hidden="true" data-qa="empty-mark" className={cx('flex shrink-0 items-center justify-center rounded-control border border-line bg-surface shadow-button', compact ? 'size-9' : 'size-10')}>
        <Icon size={compact ? 18 : 20} className="text-icon" />
      </span>
      <Heading id={id} className={cx('mt-4 max-w-[34ch] text-balance text-body text-fg', heading === 'h1' && 'outline-none')} tabIndex={heading === 'h1' ? -1 : undefined}>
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
