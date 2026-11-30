import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../app/settings'
import { Clock, RefreshCw, Wallet } from '../components/icons'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { buttonClass, CheckBadge, EmptyState } from '../components/ui'
import { TELEGRAM_URL } from '../data/catalog'
import { connectInstagram, payOnline, reloadPosts, startSignIn, useApp, type Page, type Purchase } from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { liveText } from '../i18n/live'

/*
 * What only the live app shows (rendered under `__LIVE__ &&`, so the demo builds leave it out): the page's
 * posts on their way from Facebook or not readable, a page that has to be connected again, and an order
 * waiting for its payment, with the button that pays it online with FastPay.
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
    <section data-qa="reconnect" data-platform={instagram ? 'instagram' : 'facebook'} role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-line bg-warn-tint p-4">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-surface text-warn">
        <RefreshCw size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body text-fg">{title}</span>
        <span className="block text-label text-fg-2">{body}</span>
      </span>
      <button type="button" onClick={() => (instagram ? connectInstagram('/home') : startSignIn('/home'))} className={buttonClass('primary')}>
        {l.reconnect}
      </button>
    </section>
  )
}

/** FastPay's page in place of this one; the button waits meanwhile, and is ready again if it could not open. */
function openFastpay(orderId: string, setOpening: (opening: boolean) => void): void {
  setOpening(true)
  void payOnline(orderId).then((opened) => {
    if (!opened) setOpening(false)
  })
}

/**
 * Pays an order online: FastPay's page opens in its place (the button waits meanwhile), and FastPay brings the
 * customer back to the order's summary. `start`: at once, as it appears (the order was just placed for it).
 * Back through the browser's back button (the page as it was left), the button is ready again.
 */
export function FastpayButton({ order, start = false, className }: { order: Purchase; start?: boolean; className?: string }) {
  const { lang } = useSettings()
  const l = liveText[lang]
  const [opening, setOpening] = useState(false)
  const started = useRef(false)
  useEffect(() => {
    if (!start || started.current) return
    started.current = true
    openFastpay(order.id, setOpening)
  }, [start, order.id])
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(false)
    }
    window.addEventListener('pageshow', shown)
    return () => window.removeEventListener('pageshow', shown)
  }, [])
  return (
    <button type="button" onClick={() => !opening && openFastpay(order.id, setOpening)} data-qa="fastpay-pay" aria-busy={opening} className={buttonClass('primary', className)}>
      {opening ? <LoaderMark size={22} inverse /> : <Wallet size={18} />}
      {opening ? l.fastpay.opening : l.fastpay.pay}
    </button>
  )
}

/** In Plans while the page's order waits for its payment: nothing else to buy, and where to pay. */
export function PendingOrder({ order }: { order: Purchase }) {
  const { t, lang } = useSettings()
  const l = liveText[lang]
  // FastPay on: it is paid here, at once; another way through support.
  const online = useApp().fastpay
  return (
    <div data-qa="plans-pending" role="note" className="flex gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-warn-tint text-warn">
        <Clock size={22} />
      </span>
      <div className="min-w-0 flex-1">
        {/* Which package and what it costs, above the title (as the plan card names its page). */}
        <p data-qa="pending-order-package" className="text-caption text-fg-3">
          {t.packages[order.packageId]} · <bdi className="tabular-nums">{t.common.price(formatNumber(order.amount))}</bdi>
        </p>
        <p className="mt-0.5 text-body text-fg">{l.pendingTitle}</p>
        <p className="mt-1 text-label text-fg-2">{online ? l.fastpay.pendingBody : l.pendingBody}</p>
        {/* Two buttons: one above the other, as wide as the words, on a phone; side by side on a wider screen. */}
        <div className={online ? 'mt-3 flex flex-col gap-2 sm:flex-row' : 'mt-3 flex'}>
          {online && <FastpayButton order={order} />}
          <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary')}>
            {l.contact}
          </a>
        </div>
      </div>
    </div>
  )
}

/**
 * Back from FastPay, on top of the order's summary: the payment being checked with the server, then received
 * (the plan's new end), or not: cancelled on FastPay's page, or not confirmed yet (it can be checked again).
 */
export function FastpayResult({ result, how, page, endsAt, onCheck }: { result: 'checking' | 'paid' | 'waiting'; how: 'done' | 'cancel' | null; page: string; endsAt: string | null; onCheck: () => void }) {
  const { t, lang } = useSettings()
  const l = liveText[lang].fastpay
  const unconfirmed = result === 'waiting' && how === 'done'
  const state = result === 'waiting' ? (unconfirmed ? 'unconfirmed' : 'cancelled') : result
  const title = result === 'checking' ? l.checking : result === 'paid' ? l.paid : unconfirmed ? l.unconfirmed : l.cancelled
  // The date kept on one line.
  const body = result === 'paid' ? (page && endsAt ? l.paidBody(page, t.formatDate(parseDate(endsAt)).replace(/ /g, '\u00a0')) : '') : result === 'waiting' ? (unconfirmed ? l.unconfirmedBody : l.cancelledBody) : ''
  return (
    <div data-qa="fastpay-result" data-state={state} role="status" aria-live="polite" className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
      {result === 'checking' ? (
        <LoaderMark size={32} className="shrink-0" />
      ) : result === 'paid' ? (
        <CheckBadge size={32} className="animate-pop" />
      ) : (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-pill bg-warn-tint text-warn">
          <Clock size={18} />
        </span>
      )}
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-body text-fg">{title}</p>
        {body && <p className="text-label text-fg-2">{body}</p>}
      </div>
      {unconfirmed && (
        <button type="button" onClick={onCheck} data-qa="fastpay-check" className={buttonClass('secondary')}>
          {l.checkAgain}
        </button>
      )}
    </div>
  )
}
