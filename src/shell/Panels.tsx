import { useState } from 'react'
import { useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { CheckBadge, EmptyNote, PlanBadge, Switch, toast } from '../components/ui'
import { Plus, X } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { PageAvatar } from '../components/PageAvatar'
import {
  connectInstagram,
  daysUntil,
  markAllNoticesRead,
  markNoticeRead,
  planInfo,
  planKind,
  selectPage,
  startSignIn,
  useApp,
  wallTime,
  type Notice,
} from '../data/store'
import { turnPushOff, turnPushOn, usePushState } from '../data/push'
import { formatNumber, parseDate, type Messages } from '../i18n'
import { EMPTY } from '../i18n/empty'
import { cx } from '../lib/cx'
import { useLeaving } from '../lib/hooks'
import { buzz } from '../lib/motion'
import { planLine } from '../lib/plan'

export const PAGES_TITLE_ID = 'pages-title'
export const NOTIFICATIONS_TITLE_ID = 'notifications-title'

function CloseButton({ onClose, label }: { onClose: () => void; label: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClose} data-qa="panel-close" className="wb-press inline-flex size-control shrink-0 items-center justify-center rounded-control hover:bg-subtle active:bg-tint">
      <X size={20} className="text-icon" />
    </button>
  )
}

/**
 * Every page of the account; one click switches the whole app to it. Adding a page or an Instagram account goes
 * to Meta (live): its row shows the spinner while the browser goes, and takes no second tap.
 */
export function PagesList({ onClose }: { onClose?: () => void }) {
  const { t } = useSettings()
  const app = useApp()
  const { closeOverlay } = useRouterActions()
  const [leaving, leave] = useLeaving<'page' | 'instagram'>()

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div data-grip="" className="flex min-h-13 shrink-0 items-center gap-2 pe-1.5 ps-4">
        <h2 id={PAGES_TITLE_ID} className="min-w-0 flex-1 truncate text-body text-fg">
          {t.pages.title}
        </h2>
        {onClose && <CloseButton onClose={onClose} label={t.common.close} />}
      </div>
      <div role="radiogroup" aria-labelledby={PAGES_TITLE_ID} className="flex min-h-0 flex-col overflow-y-auto overscroll-contain">
        {app.pages.map((page) => {
          const current = page.id === app.selectedPageId
          return (
            <button
              key={page.id}
              type="button"
              role="radio"
              aria-checked={current}
              data-qa="page-option"
              data-page={page.id}
              onClick={() => {
                if (!current) {
                  selectPage(page.id)
                  toast(t.pages.switched(page.name))
                }
                closeOverlay()
              }}
              className={cx('flex min-h-14 items-center gap-3 border-t border-line px-4 py-2 text-start transition-colors duration-100', current ? 'bg-tint' : 'hover:bg-subtle active:bg-tint')}
            >
              <PageAvatar page={page} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-label text-fg">
                  <bdi>{page.name}</bdi>
                  {page.platform === 'instagram' && <span className="sr-only">, {t.pages.platform.instagram}</span>}
                </span>
                <span className="block truncate text-caption text-fg-2">{planLine(planInfo(app, page), t)}</span>
              </span>
              <PlanBadge kind={planKind(page)} />
              {/* The tick's place, in every row: the badges stay in one column. */}
              <span className="inline-flex size-4.5 shrink-0">{current && <CheckBadge qa="selected" />}</span>
            </button>
          )
        })}
      </div>
      <button
        type="button"
        onClick={() => {
          if (leaving) return
          // Live, more pages come through Facebook's sign-in, where the person chooses them.
          if (__LIVE__) {
            if (!startSignIn('/home')) leave('page')
            return
          }
          closeOverlay()
          toast(t.toast.reconnected)
        }}
        data-qa="add-page"
        aria-busy={leaving === 'page' || undefined}
        className={cx('flex min-h-row shrink-0 items-center gap-2 border-t border-line px-4 text-label text-accent-text hover:bg-subtle active:bg-tint', !app.instagram && 'pb-[env(safe-area-inset-bottom)]')}
      >
        {leaving === 'page' ? <LoaderMark size={18} /> : <Plus size={18} className="text-icon" />}
        {t.pages.add}
      </button>
      {/* Instagram accounts come through Meta's Unified Login (with Instagram, or with Facebook for an
          account linked to a page), when this account is offered it. */}
      {app.instagram && (
        <button
          type="button"
          data-qa="connect-instagram"
          onClick={() => {
            if (leaving) return
            if (connectInstagram(window.location.pathname)) {
              closeOverlay()
              toast(t.toast.instagramConnected)
            } else leave('instagram')
          }}
          aria-busy={leaving === 'instagram' || undefined}
          className="flex min-h-row shrink-0 items-center gap-2 border-t border-line px-4 pb-[env(safe-area-inset-bottom)] text-label text-accent-text hover:bg-subtle active:bg-tint"
        >
          {leaving === 'instagram' ? <LoaderMark size={18} /> : <BrandMark brand="instagram" size={18} fallback={<Plus size={18} className="text-icon" />} />}
          {t.pages.addInstagram}
        </button>
      )}
    </div>
  )
}

/** A moment from the server as notices write it: its date and its time (Erbil's). */
function dateAt(iso: string, t: Messages): string {
  const when = wallTime(iso)
  return t.notifications.at(t.formatDate(when), `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`)
}

/** A notice's first line (its title), and for some a sentence under it. */
function describe(notice: Notice, t: Messages, pageName: string, planEnds: string | undefined): { title: string; body?: string } {
  const pkg = notice.packageId ? t.packages[notice.packageId] : ''
  switch (notice.kind) {
    case 'planEnding':
      // The server's (5 days before): the days left then, and the end's date and time. The demo's: the days left now.
      if (notice.endsAtIso) return { title: t.notifications.planEnding(pageName, notice.days ?? 5), body: t.notifications.planEndingBody(dateAt(notice.endsAtIso, t)) }
      return { title: t.notifications.planEnding(pageName, Math.max(0, planEnds ? daysUntil(planEnds) : 0)) }
    case 'replies':
      return { title: t.notifications.newReplies(notice.count ?? 0, pageName) }
    case 'message':
      return { title: notice.title ?? '', body: notice.body }
    case 'planActive':
      // Until its day and time (the server's own moment), or its day.
      return {
        title: t.notifications.planActive,
        body: t.notifications.planActiveBody(pkg, pageName, notice.endsAtIso ? dateAt(notice.endsAtIso, t) : notice.endsAt ? t.formatDate(parseDate(notice.endsAt.slice(0, 10))) : ''),
      }
    case 'orderCancelled':
      return { title: t.notifications.orderCancelled, body: t.notifications.orderCancelledBody(pkg, pageName) }
    case 'planEnded':
      return { title: t.notifications.planEnded, body: t.notifications.planEndedBody(pageName, notice.count ?? 0) }
    case 'specialOffer': {
      // The package, the page, the price and until when; then the admin's words, if any.
      const price = notice.price !== undefined ? t.common.price(formatNumber(notice.price)) : ''
      const body = t.notifications.specialOfferBody(pkg, pageName, price, notice.endsAt ? t.formatDate(parseDate(notice.endsAt.slice(0, 10))) : '')
      return { title: t.notifications.specialOffer, body: notice.note ? `${body}\n${notice.note}` : body }
    }
    case 'weeklyOffer':
      // How much off every package, for which page, until its day and time.
      return { title: t.notifications.weeklyOffer, body: t.notifications.weeklyOfferBody(notice.percent ?? 10, pageName, notice.endsAtIso ? dateAt(notice.endsAtIso, t) : '') }
    default:
      return { title: t.notifications.newDevice }
  }
}

/** Where a notice leads: its page's plan, its posts, or Profile (devices); an admin's message stays here. */
function targetOf(notice: Notice): string | null {
  switch (notice.kind) {
    case 'planEnding':
    case 'orderCancelled':
    case 'planEnded':
    case 'specialOffer':
    case 'weeklyOffer':
      return '/plans'
    case 'planActive':
      return '/home'
    case 'replies':
      return '/posts'
    case 'message':
      return null
    default:
      return '/profile'
  }
}

/** Minutes, then hours, then days ago. */
function timeAgo(minutes: number, t: Messages): string {
  if (minutes < 60) return t.notifications.minutesAgo(Math.max(1, minutes))
  if (minutes < 24 * 60) return t.notifications.hoursAgo(Math.floor(minutes / 60))
  return t.notifications.daysAgo(Math.floor(minutes / (24 * 60)))
}

/**
 * The plan's news as notifications on this device (active, 5 days left, ended): a switch, the browser asking
 * first. Where it cannot be on, why (blocked in the browser; an iPhone's Safari, until Welambot is on the Home
 * Screen); where the browser has no notifications at all, nothing.
 */
function PushRow() {
  const { t, lang } = useSettings()
  const state = usePushState()
  const [busy, setBusy] = useState(false)
  if (state === 'unsupported') return null
  const on = state === 'on'
  const note = state === 'blocked' ? t.notifications.pushBlocked : state === 'install' ? t.notifications.pushInstall : t.notifications.pushBody
  return (
    // A setting, not a notice: a small card of its own above the list (the words, then the switch); no icons.
    <div data-qa="push-row" data-state={state} className="mx-4 mb-3 flex shrink-0 items-center gap-3 rounded-card border border-line bg-subtle px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-label text-fg">{t.notifications.pushTitle}</p>
        <p className="mt-0.5 text-caption text-fg-2">{note}</p>
      </div>
      {(state === 'on' || state === 'off') && (
        <Switch
          checked={on}
          disabled={busy}
          label={t.notifications.pushTitle}
          qa="push-switch"
          onChange={async () => {
            if (busy) return
            setBusy(true)
            if (on) {
              await turnPushOff()
              setBusy(false)
              toast(t.notifications.pushOffToast)
              return
            }
            // The browser asks straight away, within the tap (an iPhone allows the question only then).
            const result = await turnPushOn(lang)
            setBusy(false)
            // Dismissed (the question closed unanswered): nothing to say.
            if (result === 'on') {
              buzz('enable')
              toast(t.notifications.pushOnToast)
            } else if (result === 'blocked') toast(t.notifications.pushBlocked)
            else if (result === 'failed') toast(t.notifications.pushFailed)
          }}
        />
      )}
    </div>
  )
}

export function NotificationsList({ onClose }: { onClose?: () => void }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate } = useRouterActions()
  const unread = app.notices.filter((n) => !n.read).length

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div data-grip="" className="flex min-h-14 shrink-0 items-center gap-2 pe-1.5 ps-4">
        <h2 id={NOTIFICATIONS_TITLE_ID} className="min-w-0 flex-1 truncate text-title-sm text-fg">
          {t.notifications.title}
        </h2>
        {unread > 0 && (
          <button type="button" onClick={markAllNoticesRead} data-qa="mark-all-read" className="wb-press h-control shrink-0 rounded-control px-3 text-label text-accent-text hover:bg-tint active:bg-tint">
            {t.notifications.markAllRead}
          </button>
        )}
        {onClose && <CloseButton onClose={onClose} label={t.common.close} />}
      </div>
      <PushRow />
      {app.notices.length === 0 ? (
        <EmptyNote qa="notifications-empty" text={EMPTY.notifications} compact />
      ) : (
        <ul className="flex min-h-0 flex-col overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
          {app.notices.map((notice) => {
            const page = app.pages.find((p) => p.id === notice.pageId)
            const name = page?.name ?? notice.pageName
            const text = describe(notice, t, name ? `\u2068${name}\u2069` : '', page?.plan?.endsAt)
            const to = targetOf(notice)
            return (
              <li key={notice.id} className="border-t border-line">
                {/* Words only, no icons: its title (16px), its sentence (14px, grey) and when (12px). Unread: the row
                    tinted, the time blue and a dot on the title's line. */}
                <button
                  type="button"
                  data-qa="notification"
                  data-read={notice.read}
                  onClick={() => {
                    markNoticeRead(notice.id)
                    if (page && page.id !== app.selectedPageId) selectPage(page.id)
                    if (to) navigate(to)
                  }}
                  className={cx('flex w-full items-start gap-3 px-4 py-3.5 text-start transition-colors duration-100', notice.read ? 'hover:bg-subtle active:bg-tint' : 'bg-tint active:bg-subtle')}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-body text-fg">{text.title}</span>
                    {text.body && <span className="mt-0.5 block whitespace-pre-line text-label text-fg-2">{text.body}</span>}
                    <span className={cx('mt-1 block text-caption', notice.read ? 'text-fg-3' : 'text-accent-text')}>{timeAgo(notice.minutesAgo, t)}</span>
                  </span>
                  {/* Unread: a round 10px dot on the title line's middle, where its letters' ink is. */}
                  {!notice.read && (
                    <span data-round="" className="mt-[7px] size-2.5 shrink-0 rounded-pill bg-accent">
                      <span className="sr-only">{t.notifications.unread}</span>
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
