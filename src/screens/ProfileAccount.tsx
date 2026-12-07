import { type ReactNode, type Ref } from 'react'
import { Languages as LanguagesLucide, SunMoon as SunMoonLucide } from 'lucide-react'
import { Link } from '../app/router'
import { ChevronRight, fromLucide, type IconComponent } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { cx } from '../lib/cx'

/*
 * Profile is one card, one design all the way down: the account at its top, then its parts (connecting, settings,
 * leaving), each under a full-width hairline. Every row has the same three columns: a 48px leading column (the
 * account's 48px picture; elsewhere a 40px mark centred in it: a soft blue tile with a 20px glyph, 8px corners,
 * soft red only for deleting the account), then its words (14/22; the account's name 16/24 with its 12/18 line),
 * then, at the end, what it shows or where it goes (a setting's value 14/22, an arrow 20px, the account's state).
 * So every word starts on one line down the card and every end on another. Measures: 16px either side (20px from
 * 640px), 12px above and under a row (the account 72px, every other row 64px), 12px between the columns and 8px
 * between a setting's value and its arrow; a part 4px inside its hairlines.
 */

// Lucide outlines (lucide-react), kept with the only screen that shows them.
export const Languages = /* @__PURE__ */ fromLucide(LanguagesLucide, 'languages')
export const SunMoon = /* @__PURE__ */ fromLucide(SunMoonLucide, 'sun-moon')

/** One part of Profile's card: a hairline over it (but the first), then its rows. */
export function ProfileSection({ qa, children }: { qa: string; children: ReactNode }) {
  return (
    <section data-qa={qa} className="border-t border-line first:border-t-0">
      {children}
    </section>
  )
}

type RowTone = 'plain' | 'danger'

/** The leading column of every row: 48px wide, its mark centred in it. */
export function Lead({ children }: { children: ReactNode }) {
  return <span className="flex w-12 shrink-0 justify-center">{children}</span>
}

/** A row's mark: a 40px tile, soft blue (soft red for deleting the account; grey while it cannot be used). */
export function RowMark({ icon: Icon, tone = 'plain', off = false, mirror = false, children }: { icon?: IconComponent; tone?: RowTone; off?: boolean; mirror?: boolean; children?: ReactNode }) {
  const danger = tone === 'danger' && !off
  return (
    <span
      aria-hidden="true"
      data-qa="row-mark"
      data-tone={off ? 'neutral' : danger ? 'bad' : undefined}
      className={cx('flex size-10 shrink-0 items-center justify-center rounded-control', off ? 'bg-subtle' : danger ? 'bg-danger-tint' : 'bg-tint')}
    >
      {Icon ? <Icon size={20} className={cx(off ? 'text-fg-3' : danger ? 'text-danger' : 'text-icon', mirror && 'rtl:-scale-x-100')} /> : children}
    </span>
  )
}

interface ActionRowProps {
  /** The row's name for tests (`…-row`, optional) and its control's (`control`). */
  qa?: string
  control: string
  icon?: IconComponent
  /** A mark of its own (a brand's) instead of an icon. */
  mark?: ReactNode
  title: string
  body?: ReactNode
  /** What it is set to now (a setting's value), at its end before the arrow. */
  value?: ReactNode
  /** `danger`: deleting the account: a soft red mark and name. */
  tone?: RowTone
  /** The glyph points the way the text reads (signing out's arrow). */
  mirror?: boolean
  /** Not possible now (its line says why): a grey mark, nothing to press. */
  off?: boolean
  /** It opens something: the arrow at its end. */
  arrow?: boolean
  busy?: boolean
  /** A link (to another screen) instead of a button. */
  to?: string
  onClick?: () => void
  /** The row itself (what a panel it opens stands under, on a computer). */
  rowRef?: Ref<HTMLDivElement>
  /** More lines under its line. */
  children?: ReactNode
}

const ROW = 'flex min-h-16 w-full items-center gap-3 px-4 py-3 text-start transition-colors duration-150 ease-soft focus-visible:-outline-offset-2 sm:px-5'

/** A row that is its action: pressable all over. */
export function ActionRow({ qa, control, icon, mark, title, body, value, tone = 'plain', mirror = false, off = false, arrow = false, busy = false, to, onClick, rowRef, children }: ActionRowProps) {
  const danger = tone === 'danger' && !off
  const press = danger ? 'hover:bg-subtle active:bg-danger-tint' : 'hover:bg-subtle active:bg-tint'
  const inner = (
    <>
      <Lead>{mark ? <RowMark off={off}>{mark}</RowMark> : <RowMark icon={icon} tone={tone} off={off} mirror={mirror} />}</Lead>
      <span className="min-w-0 flex-1">
        <span className={cx('block text-label', off ? 'text-fg-2' : danger ? 'text-danger' : 'text-fg')}>{title}</span>
        {body && <span className="block text-caption text-fg-2">{body}</span>}
        {children}
      </span>
      {(value !== undefined || busy || (arrow && !off)) && (
        <span className="flex shrink-0 items-center gap-2">
          {value !== undefined && (
            <span data-qa="row-value" className="text-label text-fg-2">
              {value}
            </span>
          )}
          {busy ? <LoaderMark size={20} className="shrink-0" /> : arrow && !off && <ChevronRight size={20} className="shrink-0 text-icon rtl:rotate-180" />}
        </span>
      )}
    </>
  )
  return (
    <div data-qa={qa} ref={rowRef}>
      {to ? (
        <Link to={to} data-qa={control} className={cx(ROW, press)}>
          {inner}
        </Link>
      ) : (
        <button type="button" data-qa={control} disabled={off} aria-busy={busy || undefined} onClick={onClick} className={cx(ROW, !off && press, 'disabled:cursor-default')}>
          {inner}
        </button>
      )}
    </div>
  )
}
