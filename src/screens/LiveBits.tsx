import { useEffect, useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Clock, ExternalLink, RefreshCw, Send, Wallet, X } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { PostsSkeleton } from '../components/Skeleton'
import { buttonClass, CheckBadge, EmptyNote, ResultBanner, type ButtonVariant } from '../components/ui'
import { cx } from '../lib/cx'
import { useLeaving } from '../lib/hooks'
import { TELEGRAM_URL } from '../data/catalog'
import { checkPayment, connectInstagram, payInApp, payOnline, reloadPosts, startSignIn, useApp, type Page, type Purchase } from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { EMPTY } from '../i18n/empty'
import { liveText } from '../i18n/live'
import { plansText } from '../i18n/plans'
import { OrderSteps } from './OrderSteps'

/*
 * What only the live app shows (rendered under `__LIVE__ &&`, so the demo builds leave it out): the page's
 * posts on their way from Facebook or not readable, a page that has to be connected again, and an order
 * waiting for its payment, with the button that pays it online with FastPay.
 */

/**
 * In place of the post list while it comes from Facebook or Instagram (its cards' shapes, so the screen is laid out
 * at once and the posts take the same room), or when it could not be read.
 */
export function PostsWaiting({ state, pageId, compact = false }: { state: 'loading' | 'error'; pageId: string; compact?: boolean }) {
  const { t } = useSettings()
  if (state === 'loading') return <PostsSkeleton label={t.common.loading} count={compact ? 3 : 6} />
  return <EmptyNote qa="posts-failed" text={EMPTY.postsFailed} retry={{ onClick: () => reloadPosts(pageId), qa: 'posts-retry' }} compact={compact} />
}

/**
 * The page cannot answer: its connection has to be made again (Facebook: a new sign-in; Instagram: Unified
 * Login again), or an Instagram account was connected without the comments permission. Its button shows the
 * spinner while the browser goes to Meta, and takes no second tap.
 */
export function Reconnect({ page }: { page: Page }) {
  const { lang } = useSettings()
  const [leaving, leave] = useLeaving<'reconnect'>()
  const l = liveText[lang]
  const instagram = page.platform === 'instagram'
  const noComments = instagram && page.problem === 'no_comments'
  if (page.connected !== false && !noComments) return null
  const title = noComments ? l.noComments : instagram ? l.notConnectedInstagram : l.notConnected
  const body = noComments ? l.noCommentsBody : instagram ? l.notConnectedInstagramBody : l.notConnectedBody
  return (
    <section data-qa="reconnect" data-platform={instagram ? 'instagram' : 'facebook'} role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-line bg-warn-tint p-4">
      <span className="flex size-control shrink-0 items-center justify-center rounded-control bg-surface text-warn">
        <RefreshCw size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-label text-fg">{title}</span>
        <span className="block text-label text-fg-2">{body}</span>
      </span>
      <button
        type="button"
        onClick={() => {
          if (leaving) return
          if (!(instagram ? connectInstagram('/home') : startSignIn('/home'))) leave('reconnect')
        }}
        data-qa="reconnect-button"
        aria-busy={leaving !== null || undefined}
        className={buttonClass('primary')}
      >
        {leaving && <LoaderMark size={16} inverse />}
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
 * Pays an order on FastPay's website: its page opens in place of this one (the button waits meanwhile), and
 * FastPay brings the customer back to the order's summary. Back through the browser's back button (the page as
 * it was left), the button is ready again.
 */
export function FastpayButton({ order, variant = 'primary', className }: { order: Purchase; variant?: ButtonVariant; className?: string }) {
  const { lang } = useSettings()
  const l = liveText[lang].fastpay
  const [opening, setOpening] = useState(false)
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(false)
    }
    window.addEventListener('pageshow', shown)
    return () => window.removeEventListener('pageshow', shown)
  }, [])
  return (
    <button type="button" onClick={() => !opening && openFastpay(order.id, setOpening)} data-qa="fastpay-web" aria-busy={opening} className={buttonClass(variant, className)}>
      {opening ? <LoaderMark size={22} inverse={variant === 'primary'} /> : <ExternalLink size={18} className={variant === 'primary' ? undefined : 'text-icon'} />}
      {opening ? l.opening : l.web}
    </button>
  )
}

/** FastPay takes payments in its app (a QR) of at least this many dinars (the server's FASTPAY_APP_MINIMUM). */
const APP_MINIMUM = 1000
/** How long the summary keeps asking whether the app has paid, and how often. */
const WATCH_MS = 15 * 60 * 1000
const ASK_EVERY_MS = 4000

/** A phone or a tablet, where the FastPay app is (a link opens it); a computer scans its QR instead. */
const onPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

/** Opens the FastPay app at a payment (its link: a custom address the phone hands to the app). */
function openApp(link: string): void {
  const anchor = document.createElement('a')
  anchor.href = link
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
}

/**
 * Paying a waiting order with FastPay, in its summary's card under its steps (its heading is for screen readers:
 * the steps say it waits for its payment, the buttons say FastPay): one line on how, then the FastPay app (on a phone, a button that opens the app at the payment; on a computer, a button that shows
 * FastPay's QR to scan with it) and FastPay's website, the other way. A payment in the app is made only when asked for (the button), then its link and QR stay the same
 * for a while. Once the app may be paying, the summary asks every few seconds while it is in view, and at once
 * when it comes back into view (back from the app); paid, `onPaid`; cancelled meanwhile (its QR declined in the
 * app, say), `onCancelled`. Below 1,000 dinars, or when FastPay cannot make a QR now, its website only.
 */
export function FastpayPanel({ order, onPaid, onCancelled }: { order: Purchase; onPaid: () => void; onCancelled: () => void }) {
  const { lang } = useSettings()
  const l = liveText[lang].fastpay
  const [phone] = useState(onPhone)
  const [app, setApp] = useState<{ link: string; qr: string | null } | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const appWay = order.amount >= APP_MINIMUM && !unavailable
  // Waiting once the app was opened from here, or its QR is on screen.
  const watching = app !== null
  useEffect(() => {
    if (!watching) return
    const until = Date.now() + WATCH_MS
    let done = false
    const ask = async () => {
      if (done || document.visibilityState !== 'visible' || Date.now() > until) return
      // Paid (or cancelled): said even if this card is already gone (the summary shows it as the answer comes).
      const status = await checkPayment(order.id, true)
      if (status === 'paid') onPaid()
      if (status === 'cancelled') {
        done = true
        onCancelled()
      }
    }
    const timer = window.setInterval(() => void ask(), ASK_EVERY_MS)
    const back = () => {
      if (document.visibilityState === 'visible') void ask()
    }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    return () => {
      done = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('focus', back)
    }
  }, [watching, order.id, onPaid, onCancelled])

  // The app's way: its link and QR asked for (once, then the same for a while); on a phone the app opens.
  const payWithApp = async () => {
    if (preparing) return
    if (app) {
      if (phone) openApp(app.link)
      return
    }
    setPreparing(true)
    const answer = await payInApp(order.id)
    setPreparing(false)
    if (!answer || (!phone && !answer.qr)) {
      setUnavailable(true)
      return
    }
    setApp(answer)
    if (phone) openApp(answer.link)
  }

  // The app's button: first in the card's part on a phone (24px under the steps), 16px under the line on how on a
  // computer.
  const appButton = (label: string) =>
    phone && app ? (
      // Asked for already: the link itself (a second tap opens the app the phone's own way).
      <a href={app.link} data-qa="fastpay-app" className={buttonClass('primary', 'w-full')}>
        <Wallet size={18} />
        {label}
      </a>
    ) : (
      <button type="button" onClick={() => void payWithApp()} data-qa="fastpay-app" aria-busy={preparing} className={buttonClass('primary', cx('w-full', !phone && 'mt-4'))}>
        {preparing ? <LoaderMark size={22} inverse /> : <Wallet size={18} />}
        {preparing ? l.preparing : label}
      </button>
    )

  return (
    <section data-qa="fastpay-panel" data-way={appWay ? (phone ? 'app' : 'qr') : 'web'} aria-labelledby="fastpay-panel-title" className="mt-6">
      <h2 id="fastpay-panel-title" className="sr-only">
        {l.pay}
      </h2>
      {appWay && !phone && <p className="text-label text-fg-2">{l.scanBody}</p>}
      {appWay &&
        (phone ? (
          appButton(l.openApp)
        ) : app?.qr ? (
          <div className="mt-4 flex justify-center">
            {/* FastPay's own QR picture, on white whatever the theme, so the app's camera reads it. */}
            <div data-qa="fastpay-qr" className="flex size-52 items-center justify-center rounded-card border border-line bg-white p-3">
              <img src={app.qr} alt={l.qrAlt} width={184} height={184} className="size-full object-contain" />
            </div>
          </div>
        ) : (
          appButton(l.showQr)
        ))}
      {watching && (
        <p data-qa="fastpay-waiting" role="status" className="mt-3 flex items-center justify-center gap-2 text-label text-fg-2">
          <LoaderMark size={16} />
          {l.waiting}
        </p>
      )}
      <FastpayButton order={order} variant={appWay ? 'secondary' : 'primary'} className={cx('w-full', appWay && 'mt-3')} />
    </section>
  )
}

/**
 * In Plans while the page's order waits for its payment, in place of the packages: one card (no wider than an
 * order's summary) with the package and its price; where the order is, as three steps; and the way to pay (FastPay
 * on: to its summary, where it is paid; otherwise support on Telegram), with support (when FastPay is on) and
 * cancelling under it, side by side.
 */
export function PendingOrder({ order }: { order: Purchase }) {
  const { t, lang } = useSettings()
  const l = liveText[lang]
  // FastPay on: it is paid on its summary, at once; another way through support.
  const online = useApp().fastpay
  return (
    <section data-qa="plans-pending" aria-label={l.pendingTitle} className="max-w-[560px] rounded-card border border-line bg-surface p-5 shadow-card">
      <p data-qa="pending-order-package" className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 text-title-sm text-fg">{t.packages[order.packageId]}</span>
        <bdi className="shrink-0 text-title-sm text-fg tabular-nums">{t.common.price(formatNumber(order.amount))}</bdi>
      </p>
      <OrderSteps qa="pending-steps" className="mt-6" />
      {online ? (
        <>
          <Link to={`/plans/history/${order.id}`} data-qa="fastpay-pay" className={buttonClass('primary', 'mt-6 w-full')}>
            <Wallet size={18} />
            {l.fastpay.pay}
          </Link>
          {/* Side by side, as wide as each other (one above the other on a phone too narrow for both). */}
          <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3">
            <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" data-qa="pending-contact" className={buttonClass('secondary')}>
              <Send size={16} className="text-icon" />
              {plansText[lang].receipt.support}
            </a>
            <CancelOrderButton order={order} label={l.cancelOrder.short} />
          </div>
        </>
      ) : (
        <>
          <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" data-qa="pending-contact" className={buttonClass('primary', 'mt-6 w-full')}>
            <Send size={16} />
            {l.contact}
          </a>
          <CancelOrderButton order={order} className="mt-3 w-full" />
        </>
      )}
    </section>
  )
}

/**
 * Cancels an order that waits for its payment, for a customer who does not want to pay it (asked first). Outlined
 * in red, or (`ghostDanger`) its red words alone, as a quiet link beside support; `label` for a shorter name where
 * it shares a line with support.
 */
export function CancelOrderButton({ order, className, variant = 'danger', label }: { order: Purchase; className?: string; variant?: 'danger' | 'ghostDanger'; label?: string }) {
  const { lang } = useSettings()
  const { openOverlay } = useRouterActions()
  return (
    <button type="button" onClick={() => openOverlay('confirm', `cancelOrder:${order.id}`)} data-qa="order-cancel" data-tone="bad" className={buttonClass(variant, className)}>
      <X size={16} />
      {label ?? liveText[lang].cancelOrder.button}
    </button>
  )
}

/**
 * Back from FastPay, on top of the order's summary: the payment being checked with the server (grey), then
 * received (the plan's new end; blue), or not (amber): cancelled on FastPay's page, or not confirmed yet (it can be
 * checked again).
 */
export function FastpayResult({ result, how, page, endsAt, onCheck }: { result: 'checking' | 'paid' | 'waiting'; how: 'done' | 'cancel' | null; page: string; endsAt: string | null; onCheck: () => void }) {
  const { t, lang } = useSettings()
  const l = liveText[lang].fastpay
  const unconfirmed = result === 'waiting' && how === 'done'
  const state = result === 'waiting' ? (unconfirmed ? 'unconfirmed' : 'cancelled') : result
  const title = result === 'checking' ? l.checking : result === 'paid' ? l.paid : unconfirmed ? l.unconfirmed : l.cancelled
  // The date kept on one line.
  const body = result === 'paid' ? (page && endsAt ? l.paidBody(page, t.formatDate(parseDate(endsAt)).replace(/ /g, '\u00a0')) : '') : result === 'waiting' ? (unconfirmed ? l.unconfirmedBody : l.cancelledBody) : ''
  const mark =
    result === 'checking' ? (
      <LoaderMark size={24} />
    ) : result === 'paid' ? (
      <CheckBadge size={24} className="animate-pop" />
    ) : (
      <span data-tone="warn" className="inline-flex">
        <Clock size={20} className="text-warn" />
      </span>
    )
  return (
    <ResultBanner qa="fastpay-result" state={state} tone={result === 'checking' ? 'neutral' : result === 'paid' ? 'good' : 'warn'} mark={mark} title={title} body={body}>
      {unconfirmed && (
        <button type="button" onClick={onCheck} data-qa="fastpay-check" className={buttonClass('secondary', 'mt-3')}>
          {l.checkAgain}
        </button>
      )}
    </ResultBanner>
  )
}
