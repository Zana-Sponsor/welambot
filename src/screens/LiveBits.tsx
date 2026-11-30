import { useSettings } from '../app/settings'
import { Clock, RefreshCw } from '../components/icons'
import { ScreenLoader } from '../components/Loader'
import { buttonClass, EmptyState } from '../components/ui'
import { TELEGRAM_URL } from '../data/catalog'
import { connectInstagram, reloadPosts, startSignIn, type Page, type Purchase } from '../data/store'
import { formatNumber } from '../i18n'
import { liveText } from '../i18n/live'

/*
 * What only the live app shows (rendered under `__LIVE__ &&`, so the demo builds leave it out): the page's
 * posts on their way from Facebook or not readable, a page that has to be connected again, and an order
 * waiting for its payment.
 */

/** In place of the post list while it comes from Facebook or Instagram, or when it could not be read. */
export function PostsWaiting({ state, pageId, instagram = false }: { state: 'loading' | 'error'; pageId: string; instagram?: boolean }) {
  const { t, lang } = useSettings()
  const l = liveText[lang]
  if (state === 'loading') {
    return (
      <div data-qa="posts-loading" className="py-10">
        <ScreenLoader label={t.common.loading} />
      </div>
    )
  }
  return (
    <EmptyState
      title={instagram ? l.postsFailedInstagram : l.postsFailed}
      action={
        <button type="button" onClick={() => reloadPosts(pageId)} className={buttonClass('secondary')}>
          {l.retry}
        </button>
      }
    />
  )
}

/**
 * The page cannot answer: its connection has to be made again (Facebook: a new sign-in; Instagram: Unified
 * Login again), or an Instagram account was connected without the comments permission.
 */
export function Reconnect({ page }: { page: Page }) {
  const { lang } = useSettings()
  const l = liveText[lang]
  const instagram = page.platform === 'instagram'
  const noComments = instagram && page.problem === 'no_comments'
  if (page.connected !== false && !noComments) return null
  const title = noComments ? l.noComments : instagram ? l.notConnectedInstagram : l.notConnected
  const body = noComments ? l.noCommentsBody : instagram ? l.notConnectedInstagramBody : l.notConnectedBody
  return (
    <section data-qa="reconnect" data-platform={instagram ? 'instagram' : 'facebook'} role="status" className="mb-4 flex flex-col items-center gap-3 rounded-card border border-line bg-warn-tint p-5 text-center">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-surface text-warn">
        <RefreshCw size={22} />
      </span>
      <span className="min-w-0 max-w-prose">
        <span className="block text-body text-fg">{title}</span>
        <span className="block text-label text-fg-2">{body}</span>
      </span>
      <button type="button" onClick={() => (instagram ? connectInstagram('/home') : startSignIn('/home'))} className={buttonClass('primary')}>
        {l.reconnect}
      </button>
    </section>
  )
}

/** In Plans while the page's order waits for its payment: nothing else to buy, and where to pay. */
export function PendingOrder({ order }: { order: Purchase }) {
  const { t, lang } = useSettings()
  const l = liveText[lang]
  return (
    <div data-qa="plans-pending" role="note" className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface p-5 text-center shadow-card">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-warn-tint text-warn">
        <Clock size={22} />
      </span>
      <div className="flex min-w-0 max-w-prose flex-col items-center">
        {/* Which package and what it costs, above the title (as the plan card names its page). */}
        <p data-qa="pending-order-package" className="text-caption text-fg-3">
          {t.packages[order.packageId]} · <bdi className="tabular-nums">{t.common.price(formatNumber(order.amount))}</bdi>
        </p>
        <p className="mt-0.5 text-body text-fg">{l.pendingTitle}</p>
        <p className="mt-1 text-label text-fg-2">{l.pendingBody}</p>
        <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'mt-3')}>
          {l.contact}
        </a>
      </div>
    </div>
  )
}
