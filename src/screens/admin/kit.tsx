import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useSettings } from '../../app/settings'
import { LoaderMark } from '../../components/Loader'
import { RowsSkeleton } from '../../components/RowsSkeleton'
import { Modal, PanelHeader } from '../../components/Overlay'
import { ScrollText, Search, TriangleAlert, type IconComponent } from '../../components/icons'
import { buttonClass, EmptyState, Field, inputClass, type ButtonVariant } from '../../components/ui'
import { ApiError } from '../../data/api'
import { formatNumber } from '../../i18n'
import { cx } from '../../lib/cx'
import { useMediaQuery, useReducedMotion } from '../../lib/hooks'
import { admin, type AdminPage, type AdminUser, type People } from './api'
import { useAdminText, type AdminText } from './text'

/*
 * The console's shared pieces: loading lists, turning the server's refusals into words, money and dates,
 * states (a dot and a word), stat tiles, filters, tables that become one list of rows on phones, confirmation and
 * form dialogs, and pickers for an account or a page. They speak the customer app's language: white cards on the
 * pale page, quiet states, soft chips, one list per card.
 */

// ------------------------------------------------------------------ the console around every section
export interface ConsoleValue {
  me: { id: string; email: string; name: string }
  /** The sign-in ended (a call answered 401): back to the sign-in form. */
  signedOut: () => void
}

export const ConsoleContext = createContext<ConsoleValue | null>(null)

export function useConsole(): ConsoleValue {
  const value = useContext(ConsoleContext)
  if (!value) throw new Error('useConsole must be used inside the admin console')
  return value
}

/** Words for a failed call; a sign-in that ended sends the console back to the sign-in form. */
export function useProblem(): (error: unknown) => string {
  const a = useAdminText()
  const { signedOut } = useConsole()
  return useCallback(
    (error: unknown) => {
      if (!(error instanceof ApiError)) return a.errors.error
      if (error.status === 401) {
        signedOut()
        return a.errors.signed_out
      }
      if (error.status === 0) return a.errors.offline
      if (error.code === 'invalid' && error.field) return a.fieldInvalid(a.fields[error.field] ?? error.field)
      return a.errors[error.code] ?? a.errors.error
    },
    [a, signedOut],
  )
}

interface Load<T> {
  data: T | null
  error: string | null
  loading: boolean
  reload: () => void
  setData: (update: (current: T | null) => T | null) => void
}

/** Loads once and again whenever `key` changes; `reload` loads again. A newer load wins over an older one. */
export function useLoad<T>(load: () => Promise<T>, key: string): Load<T> {
  const problem = useProblem()
  const [data, setState] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [round, setRound] = useState(0)
  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    let current = true
    setLoading(true)
    setError(null)
    loadRef.current().then(
      (value) => {
        if (!current) return
        setState(value)
        setLoading(false)
      },
      (failure: unknown) => {
        if (!current) return
        setError(problem(failure))
        setLoading(false)
      },
    )
    return () => {
      current = false
    }
  }, [key, round, problem])

  return {
    data,
    error,
    loading,
    reload: useCallback(() => setRound((n) => n + 1), []),
    setData: useCallback((update: (current: T | null) => T | null) => setState(update), []),
  }
}

/** A list with "show more": each page asks for what came before the last item. */
export function usePaged<T>(load: (before: string | null) => Promise<{ items: T[]; next: string | null; people?: People }>, key: string) {
  const problem = useProblem()
  const [items, setItems] = useState<T[]>([])
  const [people, setPeople] = useState<People>({})
  const [next, setNext] = useState<string | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'more' | 'failed'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  const loadRef = useRef(load)
  loadRef.current = load
  const generation = useRef(0)

  useEffect(() => {
    const mine = ++generation.current
    setState('loading')
    setError(null)
    loadRef.current(null).then(
      (page) => {
        if (generation.current !== mine) return
        setItems(page.items)
        setPeople(page.people ?? {})
        setNext(page.next)
        setState('ready')
      },
      (failure: unknown) => {
        if (generation.current !== mine) return
        setError(problem(failure))
        setState('failed')
      },
    )
  }, [key, round, problem])

  const more = useCallback(() => {
    if (!next || state !== 'ready') return
    const mine = generation.current
    setState('more')
    loadRef.current(next).then(
      (page) => {
        if (generation.current !== mine) return
        setItems((current) => [...current, ...page.items])
        setPeople((current) => ({ ...current, ...page.people }))
        setNext(page.next)
        setState('ready')
      },
      (failure: unknown) => {
        if (generation.current !== mine) return
        setError(problem(failure))
        setState('ready')
      },
    )
  }, [next, state, problem])

  return { items, people, next, state, error, more, reload: useCallback(() => setRound((n) => n + 1), []), setItems }
}

// ------------------------------------------------------------------ numbers and dates
export function useMoney(): (amount: number) => string {
  const { t } = useSettings()
  return useCallback((amount: number) => `${formatNumber(amount)} ${t.common.currency}`, [t])
}

const pad = (n: number) => String(n).padStart(2, '0')

export function useDates() {
  const { t } = useSettings()
  const a = useAdminText()
  return {
    /** "28 November 2026" (this device's time zone). */
    day: (iso: string) => t.formatDate(new Date(iso)),
    /** "28 November 2026, 14:05". */
    dateTime: (iso: string) => {
      const date = new Date(iso)
      return `${t.formatDate(date)}${t.dir === 'rtl' ? '، ' : ', '}${pad(date.getHours())}:${pad(date.getMinutes())}`
    },
    /** "5 minutes ago", up to a week; then the date. */
    ago: (iso: string) => {
      const ms = Date.now() - new Date(iso).getTime()
      const minutes = Math.floor(ms / 60000)
      if (minutes < 1) return a.time.justNow
      if (minutes < 60) return a.time.minutesAgo(minutes)
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return a.time.hoursAgo(hours)
      const days = Math.floor(hours / 24)
      if (days < 7) return a.time.daysAgo(days)
      return t.formatDate(new Date(iso))
    },
  }
}

/** A moment: relative ("5 minutes ago"), with the exact time on hover and for screen readers. */
export function When({ iso, className }: { iso: string; className?: string }) {
  const dates = useDates()
  return (
    <time dateTime={iso} title={dates.dateTime(iso)} className={cx('whitespace-nowrap tabular-nums', className)}>
      {dates.ago(iso)}
    </time>
  )
}

// ------------------------------------------------------------------ status
export type Tone = 'good' | 'warn' | 'bad' | 'neutral'

/** The dot of each state: done or on (blue), waiting (amber), stopped or refused (red), nothing set (grey). */
const DOTS: Record<Tone, string> = { good: 'bg-accent', warn: 'bg-warn', bad: 'bg-danger', neutral: 'bg-fg-3' }

/**
 * A state in a few words after a small dot of its colour, as the customer app shows a purchase's: no tag around
 * it, no icon (the words say it; the colour only helps an eye scanning a list).
 */
export function StatusPill({ tone, children, qa }: { tone: Tone; children: ReactNode; qa?: string }) {
  return (
    <span data-qa={qa} data-tone={tone} className="inline-flex max-w-full items-center gap-2 text-label text-fg">
      <span aria-hidden="true" data-round="" className={cx('size-2 shrink-0 rounded-pill', DOTS[tone])} />
      <span className="min-w-0 break-words">{children}</span>
    </span>
  )
}

// ------------------------------------------------------------------ layout pieces
export function SectionHeader({ title, intro, action }: { title: string; intro?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 id="screen-title" tabIndex={-1} className="text-balance text-title text-fg outline-none">
          {title}
        </h1>
        {intro && <p className="mt-1 max-w-[640px] text-label text-fg-2">{intro}</p>}
      </div>
      {action}
    </div>
  )
}

export function Panel({ title, action, children, className, qa, id }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; qa?: string; id?: string }) {
  const headingId = useId()
  return (
    <section data-qa={qa} id={id} aria-labelledby={title ? headingId : undefined} className={cx('rounded-card border border-line bg-surface shadow-card', className)}>
      {title && (
        <div className="flex min-h-13 items-center justify-between gap-3 border-b border-line px-5">
          <h2 id={headingId} className="text-body text-fg">
            {title}
          </h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

/** A figure with its label: the value in proportional figures, a line under it. */
export function StatTile({ label, value, sub, tone, onClick, qa }: { label: string; value: string; sub?: string; tone?: Tone; onClick?: () => void; qa?: string }) {
  const body = (
    <>
      <span className="block text-label text-fg-2">{label}</span>
      <span data-qa="tile-value" className={cx('mt-1 block break-words text-title', tone === 'bad' ? 'text-danger' : tone === 'warn' ? 'text-warn' : 'text-fg')}>
        <bdi>{value}</bdi>
      </span>
      {sub && (
        <span data-qa="tile-sub" className="mt-0.5 block break-words text-caption text-fg-3">
          {sub}
        </span>
      )}
    </>
  )
  const className = 'block min-w-0 rounded-card border border-line bg-surface p-5 text-start shadow-card'
  if (onClick) {
    return (
      <button type="button" onClick={onClick} data-qa={qa} className={cx(className, 'transition-colors duration-150 ease-soft hover:border-line-strong hover:bg-subtle')}>
        {body}
      </button>
    )
  }
  return (
    <div data-qa={qa} className={className}>
      {body}
    </div>
  )
}

/**
 * Loading, failed (with a retry), empty, or the content. Failed and empty take the app's one empty-place shape
 * (components/ui.tsx, EmptyState), with this list's own mark (`icon`): a card of its own on a section's page, or,
 * inside a card already (`framed`), no second card around it.
 */
export function ListState({
  loading,
  error,
  empty,
  emptyText,
  onRetry,
  icon = ScrollText,
  emptyBody,
  framed = false,
  children,
}: {
  loading: boolean
  error: string | null
  empty: boolean
  emptyText: string
  /** Under the empty text: what will appear, or how to find more. */
  emptyBody?: string
  onRetry: () => void
  /** The mark of the empty list: what belongs there. */
  icon?: IconComponent
  /** Inside a card (a panel's list): no card of its own. */
  framed?: boolean
  children: ReactNode
}) {
  const a = useAdminText()
  // The list's rows, shaped, while it loads.
  if (loading) return <RowsSkeleton label={a.common.loading} mark="square" bare={framed} count={5} qa="admin-loading" />
  if (error) {
    return (
      <div role="alert">
        <EmptyState qa="admin-load-failed" icon={TriangleAlert} title={error} body={a.common.failedBody} compact frame={framed ? 'none' : 'card'} action={{ label: a.common.retry, onClick: onRetry, qa: 'admin-retry' }} />
      </div>
    )
  }
  if (empty) return <EmptyState qa="admin-empty" icon={icon} title={emptyText} body={emptyBody} compact frame={framed ? 'none' : 'card'} />
  return <>{children}</>
}

export function LoadMore({ next, busy, onMore }: { next: string | null; busy: boolean; onMore: () => void }) {
  const a = useAdminText()
  if (!next) return null
  return (
    <div className="mt-4 flex justify-center">
      <button type="button" onClick={onMore} aria-busy={busy} data-qa="admin-load-more" className={buttonClass('secondary', 'min-w-40')}>
        {busy && <LoaderMark size={20} />}
        {a.common.loadMore}
      </button>
    </div>
  )
}

// ------------------------------------------------------------------ filters
/** One choice out of a few, as soft chips in a row (it scrolls on narrow screens): the chosen one tinted. */
export function FilterChips<T extends string>({ label, value, options, onChange, qa }: { label: string; value: T; options: readonly { value: T; label: string; count?: number }[]; onChange: (value: T) => void; qa?: string }) {
  const rowRef = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const placed = useRef(false)
  // The chosen chip in full view, clear of the faded edges: at once when the list opens, gently after a tap.
  useEffect(() => {
    const row = rowRef.current
    const chip = row?.querySelector<HTMLElement>('[aria-checked="true"]')
    if (!row || !chip) return
    const room = row.getBoundingClientRect()
    const box = chip.getBoundingClientRect()
    const edge = 16
    const shift = box.left < room.left + edge ? box.left - room.left - edge : box.right > room.right - edge ? box.right - room.right + edge : 0
    if (Math.abs(shift) >= 1) row.scrollBy({ left: shift, behavior: placed.current && !reduced ? 'smooth' : 'auto' })
    placed.current = true
  }, [value, reduced])
  return (
    // On a phone the row runs from one edge of the screen to the other, the first chip in line with the page: it
    // scrolls sideways under the screen's edges, which fade (16px, the page's margin), never cut inside the page.
    <div
      ref={rowRef}
      role="radiogroup"
      aria-label={label}
      data-qa={qa}
      className="-mx-4 flex gap-2 overflow-x-auto overscroll-x-contain px-4 py-0.5 [scrollbar-width:none] max-lg:[mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%_-_1rem),transparent)] lg:mx-0 lg:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            data-value={option.value}
            data-round=""
            onClick={() => onChange(option.value)}
            className={cx(
              'inline-flex h-control shrink-0 items-center gap-2 rounded-control border px-4 text-label transition-colors duration-150 ease-soft',
              selected ? 'border-transparent bg-tint text-accent-text' : 'border-line bg-surface text-fg-2 hover:bg-subtle hover:text-fg',
            )}
          >
            {option.label}
            {option.count !== undefined && <span className={cx('tabular-nums', selected ? 'text-accent-text' : 'text-fg-3')}>{formatNumber(option.count)}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** A search box that waits until typing pauses before it searches. */
export function SearchBox({ label, value, onChange, qa }: { label: string; value: string; onChange: (value: string) => void; qa?: string }) {
  const [text, setText] = useState(value)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (text.trim() !== value) onChangeRef.current(text.trim())
    }, 300)
    return () => window.clearTimeout(timer)
  }, [text, value])
  const id = useId()
  return (
    <div className="relative min-w-0 flex-1 sm:max-w-[420px]">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search size={18} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-icon" />
      <input id={id} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={label} data-qa={qa} className={cx(inputClass(), 'h-control ps-10')} />
    </div>
  )
}

export function SelectField<T extends string>({ label, value, options, onChange, hint, qa }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void; hint?: string; qa?: string }) {
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => (
        <select id={id} value={value} aria-describedby={describedBy} data-qa={qa} onChange={(e) => onChange(e.target.value as T)} className={cx(inputClass(), 'h-control appearance-auto')}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}

// ------------------------------------------------------------------ tables
export interface Column<T> {
  key: string
  header: string
  cell: (row: T) => ReactNode
  /** Right-aligned numbers (aligned to the end edge). */
  numeric?: boolean
  className?: string
}

/**
 * Rows of records: a table from 768px; below, one card of rows, as the customer app lists purchases: each row the
 * record's name over its line, and its one telling value at the end (`aside`: a state, an amount over a state);
 * its other columns are in its details, which the row opens.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onOpen,
  title,
  sub,
  aside,
  label,
  qa,
}: {
  columns: readonly Column<T>[]
  rows: readonly T[]
  rowKey: (row: T) => string
  onOpen?: (row: T) => void
  title: (row: T) => ReactNode
  sub?: (row: T) => ReactNode
  aside?: (row: T) => ReactNode
  label: string
  qa?: string
}) {
  const wide = useMediaQuery('(min-width: 768px)')
  if (wide) {
    return (
      <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-card">
        <table data-qa={qa} aria-label={label} className="w-full border-collapse text-start text-label">
          <thead>
            <tr className="border-b border-line bg-subtle">
              {columns.map((column) => (
                <th key={column.key} scope="col" className={cx('h-control whitespace-nowrap px-4 text-caption text-fg-2', column.numeric ? 'text-end' : 'text-start', column.className)}>
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                data-qa="admin-row"
                data-id={rowKey(row)}
                onClick={onOpen ? () => onOpen(row) : undefined}
                className={cx('border-b border-line last:border-b-0', onOpen && 'cursor-pointer hover:bg-subtle')}
              >
                {columns.map((column, index) => (
                  <td key={column.key} className={cx('px-4 py-3 align-middle text-fg', column.numeric && 'text-end tabular-nums', column.className)}>
                    {index === 0 && onOpen ? (
                      // The click reaches the row, which opens it; the button is what keyboards and screen readers use.
                      <button type="button" data-qa="admin-row-open" className="-mx-1 -my-2 inline-flex min-h-control max-w-full items-center px-1 text-start text-fg hover:text-accent-text">
                        <span className="min-w-0">{column.cell(row)}</span>
                      </button>
                    ) : (
                      column.cell(row)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  return (
    <ul data-qa={qa} aria-label={label} className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
      {rows.map((row) => {
        const content = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block min-w-0 break-words text-label text-fg">{title(row)}</span>
              {sub && <span className="mt-0.5 block min-w-0 break-words text-caption text-fg-2">{sub(row)}</span>}
            </span>
            {aside && <span className="flex max-w-[45%] shrink-0 flex-col items-end gap-1 text-end">{aside(row)}</span>}
          </>
        )
        return (
          <li key={rowKey(row)} data-qa="admin-row" data-id={rowKey(row)}>
            {onOpen ? (
              <button
                type="button"
                onClick={() => onOpen(row)}
                data-qa="admin-row-open"
                className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-start transition-colors duration-150 ease-soft hover:bg-subtle active:bg-subtle"
              >
                {content}
              </button>
            ) : (
              <div className="flex min-h-16 items-center gap-3 px-4 py-3">{content}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// ------------------------------------------------------------------ dialogs
/** A panel with a title, its content, and the actions pinned at the bottom. */
export function FormDialog({ open, onClose, title, children, footer, qa }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; qa?: string }) {
  const a = useAdminText()
  const titleId = useId()
  return (
    <Modal open={open} onClose={onClose} labelledBy={titleId} qa={qa}>
      <PanelHeader id={titleId} title={title} onClose={onClose} closeLabel={a.common.close} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
      {footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-5">{footer}</div>}
    </Modal>
  )
}

/** Asks before a change that matters, saying what it does; the button shows it is working. */
export function Confirm({
  open,
  title,
  body,
  confirm,
  variant = 'primary',
  onConfirm,
  onClose,
  children,
}: {
  open: boolean
  title: string
  body: string
  confirm: string
  variant?: ButtonVariant
  onConfirm: () => Promise<void>
  onClose: () => void
  children?: ReactNode
}) {
  const a = useAdminText()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) setBusy(false)
  }, [open])
  const run = async () => {
    if (busy) return
    setBusy(true)
    try {
      await onConfirm()
    } finally {
      setBusy(false)
    }
  }
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={title}
      qa="admin-confirm"
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass('secondary')}>
            {a.common.cancel}
          </button>
          <button type="button" onClick={run} aria-busy={busy} data-qa="admin-confirm-button" className={buttonClass(variant, 'min-w-32')}>
            {busy && <LoaderMark size={20} inverse={variant === 'primary' || variant === 'destructive'} />}
            {confirm}
          </button>
        </>
      }
    >
      <p className="text-label text-fg-2">{body}</p>
      {children}
    </FormDialog>
  )
}

/** The error under a form, read out when it appears. */
export function FormError({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <p role="alert" data-qa="admin-form-error" className="mt-4 rounded-control bg-danger-tint px-3 py-2.5 text-label text-danger">
      {text}
    </p>
  )
}

/** A save button that shows it is working. */
export function BusyButton({ busy, children, variant = 'primary', type = 'submit', onClick, qa, className, disabled, form }: { busy: boolean; children: ReactNode; variant?: ButtonVariant; type?: 'submit' | 'button'; onClick?: () => void; qa?: string; className?: string; disabled?: boolean; form?: string }) {
  return (
    <button type={type} form={form} onClick={onClick} aria-busy={busy} disabled={disabled} data-qa={qa} className={buttonClass(variant, cx('min-w-32', className))}>
      {busy && <LoaderMark size={20} inverse={variant === 'primary' || variant === 'destructive'} />}
      {children}
    </button>
  )
}

// ------------------------------------------------------------------ pickers
/** Finds an account by name, e-mail or phone and picks one. */
export function AccountPicker({ label, value, onChange, role, qa }: { label: string; value: AdminUser | null; onChange: (user: AdminUser | null) => void; role?: 'user' | 'super_admin'; qa?: string }) {
  return (
    <Picker
      label={label}
      value={value}
      onChange={onChange}
      qa={qa}
      search={async (q) => (await admin.users({ q, role, limit: 8 })).users}
      name={(user) => user.name}
      line={(user) => user.email ?? user.phone ?? ''}
    />
  )
}

/** Finds a page by name or link and picks one. */
export function PagePicker({ label, value, onChange, exclude, qa }: { label: string; value: AdminPage | null; onChange: (page: AdminPage | null) => void; exclude?: string; qa?: string }) {
  const a = useAdminText()
  return (
    <Picker
      label={label}
      value={value}
      onChange={onChange}
      qa={qa}
      search={async (q) => (await admin.pages({ q, limit: 8 })).pages.filter((page) => page.id !== exclude)}
      name={(page) => page.name}
      line={(page) => `${a.platforms[page.platform]}${page.plan && page.plan.state === 'active' ? ` · ${a.status.planActive}` : ''}`}
    />
  )
}

function Picker<T extends { id: string }>({ label, value, onChange, search, name, line, qa }: { label: string; value: T | null; onChange: (item: T | null) => void; search: (q: string) => Promise<T[]>; name: (item: T) => string; line: (item: T) => string; qa?: string }) {
  const a = useAdminText()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<T[] | null>(null)
  const [failed, setFailed] = useState(false)
  const id = useId()
  const searchRef = useRef(search)
  searchRef.current = search

  useEffect(() => {
    if (value) return
    let current = true
    const timer = window.setTimeout(() => {
      searchRef.current(q.trim()).then(
        (found) => {
          if (!current) return
          setResults(found)
          setFailed(false)
        },
        () => {
          if (current) setFailed(true)
        },
      )
    }, 250)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [q, value])

  if (value) {
    return (
      <div className="flex flex-col gap-1.5">
        <span className="text-label text-fg">{label}</span>
        <div data-qa={qa ? `${qa}-chosen` : undefined} className="flex min-h-control items-center gap-3 rounded-control border border-accent bg-tint px-3.5">
          <span className="min-w-0 flex-1">
            <span className="block break-words text-label text-fg">
              <bdi>{name(value)}</bdi>
            </span>
            {line(value) && (
              <span className="block break-words text-caption text-fg-2">
                <bdi>{line(value)}</bdi>
              </span>
            )}
          </span>
          <button type="button" onClick={() => onChange(null)} className={buttonClass('ghost', '-me-2')}>
            {a.common.change}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label text-fg">
        {label}
      </label>
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-icon" />
        <input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={a.common.search} data-qa={qa} autoComplete="off" className={cx(inputClass(), 'h-control ps-10')} />
      </div>
      {failed && <p className="text-caption text-danger">{a.common.failed}</p>}
      {results && results.length === 0 && <p className="text-caption text-fg-3">{a.common.noResults}</p>}
      {results && results.length > 0 && (
        <ul className="max-h-60 overflow-y-auto rounded-control border border-line">
          {results.map((item) => (
            <li key={item.id} className="border-b border-line last:border-b-0">
              <button type="button" onClick={() => onChange(item)} data-qa="picker-option" className="flex min-h-control w-full flex-col justify-center px-3.5 py-2 text-start transition-colors duration-100 hover:bg-subtle">
                <span className="block break-words text-label text-fg">
                  <bdi>{name(item)}</bdi>
                </span>
                {line(item) && (
                  <span className="block break-words text-caption text-fg-2">
                    <bdi>{line(item)}</bdi>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A label-value pair in a details panel. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-caption text-fg-3">{label}</dt>
      <dd className="mt-0.5 min-w-0 break-words text-label text-fg">{children}</dd>
    </div>
  )
}

/** A person by id, from a list's `people`. */
export function personName(people: People, id: string | null | undefined, a: AdminText): string {
  if (!id) return a.common.system
  const person = people[id]
  return person ? person.name || person.email || a.common.unknown : a.common.unknown
}
