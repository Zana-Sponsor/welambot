import { useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Avatar, CheckBadge, toast } from '../components/ui'
import { Plus, X } from '../components/icons'
import {
  daysUntil,
  markAllNoticesRead,
  markNoticeRead,
  planInfo,
  selectPage,
  startSignIn,
  useApp,
  type Notice,
} from '../data/store'
import type { Messages } from '../i18n'
import { cx } from '../lib/cx'
import { planLine } from '../lib/plan'

export const PAGES_TITLE_ID = 'pages-title'
export const NOTIFICATIONS_TITLE_ID = 'notifications-title'

function CloseButton({ onClose, label }: { onClose: () => void; label: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClose} data-qa="panel-close" className="inline-flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-subtle">
      <X size={22} className="text-icon" />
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
      <div className="flex min-h-14 shrink-0 items-center gap-2 pe-1.5 ps-4">
        <h2 id={PAGES_TITLE_ID} className="min-w-0 flex-1 truncate text-title-sm text-fg">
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
              className={cx('flex min-h-16 items-center gap-3 border-t border-line px-4 py-2 text-start transition-colors duration-100', current ? 'bg-tint' : 'hover:bg-subtle')}
            >
              <Avatar name={page.name} src={page.picture} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body text-fg">
                  <bdi>{page.name}</bdi>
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
        className="flex h-12 shrink-0 items-center gap-2 border-t border-line px-4 pb-[env(safe-area-inset-bottom)] text-label text-accent-text hover:bg-subtle"
      >
        <Plus size={18} className="text-icon" />
        {t.pages.add}
      </button>
    </div>
  )
}

function describe(notice: Notice, t: Messages, pageName: string, planEnds: string | undefined): string {
  switch (notice.kind) {
    case 'planEnding':
      return t.notifications.planEnding(pageName, Math.max(0, planEnds ? daysUntil(planEnds) : 0))
    case 'replies':
      return t.notifications.newReplies(notice.count ?? 0, pageName)
    case 'message':
      return notice.title ?? ''
    default:
      return t.notifications.newDevice
  }
}

function timeAgo(minutes: number, t: Messages): string {
  return minutes < 60 ? t.notifications.minutesAgo(Math.max(1, minutes)) : t.notifications.hoursAgo(Math.floor(minutes / 60))
}

export function NotificationsList({ onClose }: { onClose?: () => void }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate } = useRouterActions()
  const unread = app.notices.filter((n) => !n.read).length

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-14 shrink-0 items-center gap-2 pe-1.5 ps-4">
        <h2 id={NOTIFICATIONS_TITLE_ID} className="min-w-0 flex-1 truncate text-title-sm text-fg">
          {t.notifications.title}
        </h2>
        {unread > 0 && (
          <button type="button" onClick={markAllNoticesRead} data-qa="mark-all-read" className="h-11 shrink-0 rounded-control px-3 text-label text-accent-text hover:bg-tint">
            {t.notifications.markAllRead}
          </button>
        )}
        {onClose && <CloseButton onClose={onClose} label={t.common.close} />}
      </div>
      {app.notices.length === 0 ? (
        <p className="px-4 pb-8 pt-4 text-center text-label text-fg-2">{t.notifications.empty}</p>
      ) : (
        <ul className="flex min-h-0 flex-col overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
          {app.notices.map((notice) => {
            const page = app.pages.find((p) => p.id === notice.pageId)
            const text = describe(notice, t, page ? `\u2068${page.name}\u2069` : '', page?.plan?.endsAt)
            const to = notice.kind === 'planEnding' ? '/plans' : notice.kind === 'replies' ? '/posts' : notice.kind === 'message' ? null : '/profile'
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
                    <span className={cx('block text-label', notice.read ? 'text-fg-2' : 'text-fg')}>{text}</span>
                    {notice.body && <span className="mt-0.5 block whitespace-pre-line text-label text-fg-2">{notice.body}</span>}
                    <span className="mt-0.5 block text-caption text-fg-3">{timeAgo(notice.minutesAgo, t)}</span>
                  </span>
                  {!notice.read && (
                    <span className="mt-2 size-2 shrink-0 bg-accent">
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
