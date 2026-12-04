import { useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { CheckBadge, EmptyState, toast } from '../components/ui'
import { Bell, Plus, X } from '../components/icons'
import { PageAvatar } from '../components/PageAvatar'
import {
  connectInstagram,
  daysUntil,
  markAllNoticesRead,
  markNoticeRead,
  planInfo,
  selectPage,
  startSignIn,
  useApp,
  type Notice,
} from '../data/store'
import { formatNumber, parseDate, type Messages } from '../i18n'
import { cx } from '../lib/cx'
import { planLine } from '../lib/plan'

export const PAGES_TITLE_ID = 'pages-title'
export const NOTIFICATIONS_TITLE_ID = 'notifications-title'

function CloseButton({ onClose, label }: { onClose: () => void; label: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClose} data-qa="panel-close" className="inline-flex size-control shrink-0 items-center justify-center rounded-control hover:bg-subtle">
      <X size={20} className="text-icon" />
    </button>
  )
}

/** Every page of the account; one click switches the whole app to it. */
export function PagesList({ onClose }: { onClose?: () => void }) {
  const { t } = useSettings()
  const app = useApp()
  const { closeOverlay } = useRouterActions()

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-13 shrink-0 items-center gap-2 pe-1.5 ps-4">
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
              className={cx('flex min-h-14 items-center gap-3 border-t border-line px-4 py-2 text-start transition-colors duration-100', current ? 'bg-tint' : 'hover:bg-subtle')}
            >
              <PageAvatar page={page} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-label text-fg">
                  <bdi>{page.name}</bdi>
                  {page.platform === 'instagram' && <span className="sr-only">, {t.pages.platform.instagram}</span>}
                </span>
                <span className="block truncate text-caption text-fg-2">{planLine(planInfo(app, page), t)}</span>
              </span>
              {current && <CheckBadge qa="selected" />}
            </button>
          )
        })}
      </div>
      <button
        type="button"
        onClick={() => {
          // Live, more pages come through Facebook's sign-in, where the person chooses them.
          if (__LIVE__) {
            startSignIn('/home')
            return
          }
          closeOverlay()
          toast(t.toast.reconnected)
        }}
        data-qa="add-page"
        className={cx('flex min-h-row shrink-0 items-center gap-2 border-t border-line px-4 text-label text-accent-text hover:bg-subtle', !app.instagram && 'pb-[env(safe-area-inset-bottom)]')}
      >
        <Plus size={18} className="text-icon" />
        {t.pages.add}
      </button>
      {/* Instagram accounts come through Meta's Unified Login (with Instagram, or with Facebook for an
          account linked to a page), when this account is offered it. */}
      {app.instagram && (
        <button
          type="button"
          data-qa="connect-instagram"
          onClick={() => {
            if (connectInstagram(window.location.pathname)) {
              closeOverlay()
              toast(t.toast.instagramConnected)
            }
          }}
          className="flex min-h-row shrink-0 items-center gap-2 border-t border-line px-4 pb-[env(safe-area-inset-bottom)] text-label text-accent-text hover:bg-subtle"
        >
          <BrandMark brand="instagram" size={18} fallback={<Plus size={18} className="text-icon" />} />
          {t.pages.addInstagram}
        </button>
      )}
    </div>
  )
}

/** A notice's first line (its title), and for some a sentence under it. */
function describe(notice: Notice, t: Messages, pageName: string, planEnds: string | undefined): { title: string; body?: string } {
  const pkg = notice.packageId ? t.packages[notice.packageId] : ''
  switch (notice.kind) {
    case 'planEnding':
      return { title: t.notifications.planEnding(pageName, Math.max(0, planEnds ? daysUntil(planEnds) : 0)) }
    case 'replies':
      return { title: t.notifications.newReplies(notice.count ?? 0, pageName) }
    case 'message':
      return { title: notice.title ?? '', body: notice.body }
    case 'planActive':
      return { title: t.notifications.planActive, body: t.notifications.planActiveBody(pkg, pageName, notice.endsAt ? t.formatDate(parseDate(notice.endsAt.slice(0, 10))) : '') }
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
    case 'newOrder':
      // People's words kept apart from the sentence around them (a Kurdish product in an English sentence).
      return { title: t.notifications.newOrder, body: t.notifications.newOrderBody(notice.buyer ? `\u2068${notice.buyer}\u2069` : '', `\u2068${notice.product ?? ''}\u2069`, pageName, notice.code ?? '') }
    default:
      return { title: t.notifications.newDevice }
  }
}

/** Where a notice leads: its page's plan, its posts, its orders, or Profile (devices); an admin's message stays here. */
function targetOf(notice: Notice): string | null {
  switch (notice.kind) {
    case 'newOrder':
      return '/orders'
    case 'planEnding':
    case 'orderCancelled':
    case 'planEnded':
    case 'specialOffer':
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

export function NotificationsList({ onClose }: { onClose?: () => void }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate } = useRouterActions()
  const unread = app.notices.filter((n) => !n.read).length

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-13 shrink-0 items-center gap-2 pe-1.5 ps-4">
        <h2 id={NOTIFICATIONS_TITLE_ID} className="min-w-0 flex-1 truncate text-body text-fg">
          {t.notifications.title}
        </h2>
        {unread > 0 && (
          <button type="button" onClick={markAllNoticesRead} data-qa="mark-all-read" className="h-control shrink-0 rounded-control px-3 text-label text-accent-text hover:bg-tint">
            {t.notifications.markAllRead}
          </button>
        )}
        {onClose && <CloseButton onClose={onClose} label={t.common.close} />}
      </div>
      {app.notices.length === 0 ? (
        <EmptyState qa="notifications-empty" icon={Bell} title={t.notifications.empty} body={t.notifications.emptyBody} frame="none" compact heading="h3" className="pb-10" />
      ) : (
        <ul className="flex min-h-0 flex-col overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
          {app.notices.map((notice) => {
            const page = app.pages.find((p) => p.id === notice.pageId)
            const name = page?.name ?? notice.pageName
            const text = describe(notice, t, name ? `\u2068${name}\u2069` : '', page?.plan?.endsAt)
            const to = targetOf(notice)
            return (
              <li key={notice.id} className="border-t border-line">
                <button
                  type="button"
                  data-qa="notification"
                  onClick={() => {
                    markNoticeRead(notice.id)
                    if (page && page.id !== app.selectedPageId) selectPage(page.id)
                    if (to) navigate(to)
                  }}
                  className="flex w-full items-start gap-3 px-4 py-3 text-start transition-colors duration-100 hover:bg-subtle"
                >
                  <span className="min-w-0 flex-1">
                    <span className={cx('block text-label', notice.read ? 'text-fg-2' : 'text-fg')}>{text.title}</span>
                    {text.body && <span className="mt-0.5 block whitespace-pre-line text-label text-fg-2">{text.body}</span>}
                    <span className="mt-0.5 block text-caption text-fg-3">{timeAgo(notice.minutesAgo, t)}</span>
                  </span>
                  {/* Unread: a round 8px dot on the title line's middle, where its letters' ink is. */}
                  {!notice.read && (
                    <span data-round="" className="mt-[7px] size-2 shrink-0 rounded-pill bg-accent">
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
