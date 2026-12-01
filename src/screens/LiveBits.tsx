import { useEffect, useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { Clock, ExternalLink, RefreshCw, Wallet, X } from '../components/icons'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { buttonClass, CheckBadge, EmptyState, type ButtonVariant } from '../components/ui'
import { cx } from '../lib/cx'
import { TELEGRAM_URL } from '../data/catalog'
import { checkPayment, connectInstagram, payInApp, payOnline, reloadPosts, startSignIn, useApp, type Page, type Purchase } from '../data/store'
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
 * Paying a waiting order with FastPay, on its summary: the FastPay app (on a phone, a button that opens the app
 * at the payment; on a computer, a button that shows FastPay's QR to scan with it) and FastPay's website, the
 * other way. A payment in the app is made only when asked for (the button), then its link and QR stay the same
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

  const appButton = (label: string) =>
    phone && app ? (
      // Asked for already: the link itself (a second tap opens the app the phone's own way).
      <a href={app.link} data-qa="fastpay-app" className={buttonClass('primary', 'mt-4 h-12 w-full text-body')}>
        <Wallet size={18} />
        {label}
      </a>
    ) : (
      <button type="button" onClick={() => void payWithApp()} data-qa="fastpay-app" aria-busy={preparing} className={buttonClass('primary', 'mt-4 h-12 w-full text-body')}>
        {preparing ? <LoaderMark size={22} inverse /> : <Wallet size={18} />}
        {preparing ? l.preparing : label}
      </button>
    )

  return (
    <section data-qa="fastpay-panel" data-way={appWay ? (phone ? 'app' : 'qr') : 'web'} aria-labelledby="fastpay-panel-title" className="mt-6 rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-center gap-3">
        <BrandMark brand="fastpay" size={44} className="shrink-0 rounded-[12px]" fallback={<Wallet size={24} className="text-icon" />} />
        <div className="min-w-0 flex-1">
          <h2 id="fastpay-panel-title" className="text-title-sm text-fg">
            {l.pay}
          </h2>
          {appWay && <p className="text-label text-fg-2">{phone ? l.appBody : l.scanBody}</p>}
        </div>
      </div>
      {appWay &&
        (phone ? (
          appButton(l.openApp)
        ) : app?.qr ? (
          <div className="mt-4 flex justify-center">
            {/* FastPay's own QR picture, on white whatever the theme, so the app's camera reads it. */}
            <div data-qa="fastpay-qr" className="flex size-52 items-center justify-center rounded-card border border-line bg-white p-3 shadow-card">
              <img src={app.qr} alt={l.qrAlt} width={184} height={184} className="size-full object-contain" />
            </div>
          </div>
        ) : (
          appButton(l.showQr)
        ))}
      {watching && (
        <p data-qa="fastpay-waiting" role="status" className="mt-3 flex items-center justify-center gap-2 text-label text-fg-2">
          <span aria-hidden="true" className="size-2 shrink-0 animate-pulse-soft rounded-pill bg-accent" />
          {l.waiting}
        </p>
      )}
      <FastpayButton order={order} variant={appWay ? 'secondary' : 'primary'} className={cx('h-12 w-full text-body', appWay ? 'mt-3' : 'mt-4')} />
    </section>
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
        {/* The buttons: one above the other on a phone; side by side on a wider screen, cancelling at the far end. */}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          {/* Paid on its summary: the FastPay app, its QR, or its website. */}
          {online && (
            <Link to={`/plans/history/${order.id}`} data-qa="fastpay-pay" className={buttonClass('primary')}>
              <Wallet size={18} />
              {l.fastpay.pay}
            </Link>
          )}
          <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary')}>
            {l.contact}
          </a>
          <CancelOrderButton order={order} className="sm:ms-auto" />
        </div>
      </div>
    </div>
  )
}

/** Cancels an order that waits for its payment, for a customer who does not want to pay it (asked first). */
export function CancelOrderButton({ order, className }: { order: Purchase; className?: string }) {
  const { lang } = useSettings()
  const { openOverlay } = useRouterActions()
  return (
    <button type="button" onClick={() => openOverlay('confirm', `cancelOrder:${order.id}`)} data-qa="order-cancel" className={buttonClass('danger', className)}>
      <X size={18} />
      {liveText[lang].cancelOrder.button}
    </button>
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
