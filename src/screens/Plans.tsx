import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { CalendarPlus, ChevronRight, Clock, Info, Send, Tag, Wallet } from '../components/icons'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { buttonClass, CARD_PRESS, CheckBadge, EmptyState, Pill, RadioMark, ScreenHeader, Tabs, toast } from '../components/ui'
import { findPackage, freeOffer, onSale, paidPackages, priceOf, saleOf, TELEGRAM_URL, usePackages, type Package, type PackageId } from '../data/catalog'
import {
  addMonths,
  canBuyFor,
  canBuyWith,
  canStartFree,
  cancelOrder,
  checkPayment,
  offerFor,
  pendingOrder,
  placeOrder,
  planInfo,
  selectedPage,
  specialPriceOf,
  startFreePlan,
  useApp,
  type Page,
  type PlanInfo,
  type Purchase,
  type SpecialOffer,
} from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { liveText } from '../i18n/live'
import { plansText, type PurchaseStatus } from '../i18n/plans'
import { CancelOrderButton, FastpayPanel, FastpayResult, PendingOrder } from './LiveBits'
import { cx } from '../lib/cx'
import { freeMessage, PlanCard } from './Home'
import { badgeOf, lengthOf, limitText, limitValue, PackageBadge, PackageIcon, PackageIncludes, PackageTag, perMonthText, perPeriod, WasPrice, type BadgeKind } from './packages'

/**
 * Plans for the selected page. While its plan runs: the plan and a short note, nothing to buy (a new
 * package is chosen once it ends). Without a running plan: the packages as a list to choose from, and right
 * under it the one button to the order summary (/plans/checkout/<package>). History: this page's purchases,
 * each opening its own summary (/plans/history/<order>). Nothing stays pinned while the page scrolls.
 */
export function PlansScreen({ tab, checkout, receipt }: { tab: 'packages' | 'history'; checkout?: string; receipt?: string }) {
  const { lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  const { navigate } = useRouterActions()
  const page = selectedPage(app)
  // A purchase's summary is found by its own address, whichever page is chosen (back from FastPay, say).
  if (receipt) return <ReceiptScreen id={receipt} />
  if (!page) return null
  if (checkout) return <CheckoutScreen page={page} packageId={checkout} />
  const info = planInfo(app, page)
  // Live: an order waiting for its payment holds the page, like a running plan.
  const waiting = __LIVE__ ? pendingOrder(app, page.id) : undefined
  // A special offer an admin sent this page, while it lasts and is below today's price.
  const sent = offerFor(app, page.id)
  const offer = sent && specialPriceOf(sent, findPackage(sent.packageId)) !== null ? sent : null

  return (
    // As wide as Profile on large screens (720px): a list of choices and purchases reads best at that measure.
    <div data-qa="plans-screen" className="max-w-[720px]">
      <ScreenHeader title={w.plans.title} />
      <Tabs
        value={tab}
        onChange={(value) => navigate(value === 'packages' ? '/plans' : '/plans/history', { replace: true })}
        label={w.plans.title}
        qa="plans-tabs"
        options={[
          { value: 'packages', label: w.plans.packagesTab },
          { value: 'history', label: w.plans.historyTab },
        ]}
      >
        {tab === 'packages' ? (
          __LIVE__ && waiting ? (
            <div className="mt-5">
              <PendingOrder order={waiting} />
            </div>
          ) : canBuyFor(page) ? (
            <ChoosePackage page={page} info={info} offer={offer} />
          ) : (
            <PlanRunning page={page} info={info} offer={offer} />
          )
        ) : (
          <History purchases={app.purchases.filter((purchase) => purchase.pageId === page.id)} />
        )}
      </Tabs>
    </div>
  )
}

/**
 * The plan runs: show it, and say when a new package can be chosen. With a special offer, its card instead:
 * it can be taken now, and its months go on the end of the plan.
 */
function PlanRunning({ page, info, offer }: { page: Page; info: PlanInfo; offer: SpecialOffer | null }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const offered = offer ? findPackage(offer.packageId) : undefined
  return (
    <div className="mt-5 flex flex-col gap-3">
      <section aria-label={w.plans.current(page.name)}>
        <PlanCard page={page} info={info} showAction={false} />
      </section>
      {offer && offered ? (
        <SpecialOfferCard page={page} offer={offer} pkg={offered} />
      ) : (
      <div data-qa="plans-running" role="note" className="flex items-start gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
        <span aria-hidden="true" className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-tint">
          <Clock size={22} className="text-icon" />
        </span>
        <div className="min-w-0">
          <p className="text-body text-fg">{w.plans.runningTitle}</p>
          <p className="mt-0.5 text-label text-fg-2">{info.endsAt ? w.plans.runningBody(t.formatDate(parseDate(info.endsAt))) : ''}</p>
        </div>
      </div>
      )}
    </div>
  )
}

/** A date that never breaks across two lines (its spaces kept together). */
const unbroken = (date: string) => date.replace(/ /g, '\u00a0')

/**
 * A special offer an admin sent this page, as one card framed in blue: what it is (the package and what it
 * gives), the special price beside how much off and the usual price crossed out, what a month comes to, the
 * admin's words, until when; while a plan runs, the day it then ends. One tap opens its order summary.
 */
function SpecialOfferCard({ page, offer, pkg }: { page: Page; offer: SpecialOffer; pkg: Package }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const regular = priceOf(pkg)
  const percent = Math.round((1 - offer.price / regular) * 100)
  const monthly = perMonthText(t, { ...pkg, salePrice: offer.price, saleEndsAt: null })
  // While a plan runs, its months go on the end of it.
  const extendsTo = !canBuyFor(page) && page.plan ? addMonths(parseDate(page.plan.endsAt), pkg.months) : null
  return (
    <section
      data-qa="special-offer"
      data-package={pkg.id}
      aria-labelledby="special-offer-title"
      className="rounded-card border border-accent bg-surface p-4 shadow-raised ring-1 ring-inset ring-accent sm:p-5"
    >
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-accent text-on-accent">
          <Tag size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="special-offer-title" className="text-title-sm text-fg">
            {w.offer.title}
          </h2>
          <p className="text-label text-fg-2">
            {t.packages[pkg.id]} · {limitText(t, pkg.postLimit)}
          </p>
        </div>
      </div>
      {/* The special price, how much off, and the usual price crossed out, on one line while it fits. */}
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="flex items-baseline gap-x-1">
          <span data-qa="special-price" className="text-display-sm text-fg tabular-nums">
            {formatNumber(offer.price)}
          </span>
          <span className="text-label text-fg-2">{t.common.currency}</span>
        </p>
        <Pill tone="accent">{t.packages.sale(percent)}</Pill>
        <s className="text-label text-fg-3 tabular-nums decoration-fg-3">
          <span className="sr-only">{t.packages.was}: </span>
          <bdi>{t.common.price(formatNumber(regular))}</bdi>
        </s>
      </div>
      {monthly && (
        <p data-qa="per-month" className="mt-1 text-label text-accent-text tabular-nums">
          {monthly}
        </p>
      )}
      {offer.note && (
        <p data-qa="special-offer-note" dir="auto" className="mt-3 whitespace-pre-line rounded-control bg-subtle px-3 py-2.5 text-label text-fg">
          {offer.note}
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-2 text-label text-fg-2">
        <li className="flex items-center gap-2.5">
          <Clock size={18} className="shrink-0 text-icon" />
          <span>{w.offer.until(unbroken(t.formatDate(new Date(offer.endsAt))))}</span>
        </li>
        {extendsTo && (
          <li data-qa="special-offer-extends" className="flex items-center gap-2.5">
            <CalendarPlus size={18} className="shrink-0 text-icon" />
            <span>{w.offer.extends(unbroken(t.formatDate(extendsTo)))}</span>
          </li>
        )}
      </ul>
      <Link to={`/plans/checkout/${pkg.id}`} data-qa="special-offer-take" className={buttonClass('primary', 'mt-4 h-12 w-full text-body sm:w-auto sm:min-w-72')}>
        {w.offer.take}
      </Link>
    </section>
  )
}

/**
 * A package as one choice in the list, every row the same two lines: the radio; the name with its badge
 * (best package, lowest price) over its limit and length; and the price over what it comes to a month. The
 * package's sign joins in from tablet width, where the line has room for it.
 */
function PackageOption({ pkg, badge, selected, special = null, onSelect }: { pkg: Package; badge: BadgeKind | null; selected: boolean; special?: number | null; onSelect: () => void }) {
  const { t } = useSettings()
  // The page's special offer counts as an offer here: its price, the usual one crossed out.
  const shown = special !== null ? { ...pkg, salePrice: special, saleEndsAt: null } : pkg
  const sale = saleOf(shown)
  const monthly = perMonthText(t, shown)
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-qa="package-option"
      data-package={pkg.id}
      onClick={onSelect}
      className={cx(
        'flex min-h-[76px] w-full items-center gap-3 rounded-card border bg-surface px-4 py-3 text-start',
        CARD_PRESS,
        // The chosen one: a 2px blue frame (1px border + 1px ring inside), so nothing shifts when it moves.
        selected ? 'border-accent ring-1 ring-inset ring-accent' : 'border-line shadow-card hover:border-line-strong active:bg-subtle',
      )}
    >
      <RadioMark selected={selected} />
      <PackageIcon pkg={{ ...pkg, recommended: selected || undefined }} size={40} className="max-sm:hidden" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-body text-fg">{t.packages[pkg.id]}</span>
          {badge && <PackageBadge kind={badge} t={t} small />}
        </span>
        <span className="mt-0.5 block text-caption text-fg-3">
          {limitText(t, pkg.postLimit)} · {lengthOf(t, pkg)}
        </span>
      </span>
      {/* The price over its period; a longer package: what it comes to a month; an offer: the old price crossed out. */}
      <span className="shrink-0 text-end">
        <span className="block text-title-sm text-fg tabular-nums">{formatNumber(priceOf(shown))}</span>
        {sale ? (
          <WasPrice pkg={shown} t={t} className="block text-caption" />
        ) : monthly !== null ? (
          <span data-qa="per-month" className="block text-caption text-accent-text tabular-nums">
            {monthly}
          </span>
        ) : (
          <span className="block text-caption text-fg-3">{perPeriod(t, pkg)}</span>
        )}
      </span>
    </button>
  )
}

/**
 * No plan running: the page's card, the packages to choose from (the recommended one, or the one picked on
 * the landing page, chosen at first), the button that opens the order summary right under them, and what
 * every package includes.
 */
function ChoosePackage({ page, info, offer }: { page: Page; info: PlanInfo; offer: SpecialOffer | null }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const { navigate } = useRouterActions()
  const { packages, status } = usePackages()
  const paid = paidPackages(packages)
  // The free plan is a choice while an admin offers it and this page has never had it.
  const free = canStartFree(page) ? freeOffer(packages) : null
  const options = free ? [free, ...paid] : paid
  // The package chosen on the landing page (?package=pro3) comes first, while it is one of the choices; then
  // the recommended one.
  const [choice, setChoice] = useState<PackageId>(() => {
    const asked = new URLSearchParams(window.location.search).get('package')
    const listed = options.find((p) => p.id === asked)
    if (listed) return listed.id
    // The special offer's package, then the recommended one.
    return paid.find((p) => p.id === offer?.packageId)?.id ?? paid.find((p) => p.recommended)?.id ?? paid[0]?.id ?? 'basic'
  })
  const chosen = options.find((p) => p.id === choice)
  const offered = offer ? paid.find((p) => p.id === offer.packageId) : undefined
  // What a package costs this page: its special offer's price, or today's.
  const payFor = (pkg: Package) => specialPriceOf(offer, pkg) ?? priceOf(pkg)
  const [starting, setStarting] = useState(false)

  /** A paid package: its order summary. The free plan: started here, with one tap. */
  const next = async () => {
    if (!chosen?.free) {
      navigate(`/plans/checkout/${choice}`)
      return
    }
    if (starting) return
    setStarting(true)
    const result = await startFreePlan(page.id)
    setStarting(false)
    toast(freeMessage(t, result, page.name))
  }

  return (
    <div className="mt-5 flex flex-col gap-6">
      <section aria-label={w.plans.current(page.name)}>
        <PlanCard page={page} info={info} showAction={false} />
      </section>
      {offer && offered && <SpecialOfferCard page={page} offer={offer} pkg={offered} />}
      <section aria-labelledby="packages-title">
        <h2 id="packages-title" className="mb-3 text-title-sm text-fg">
          {w.plans.choose}
        </h2>
        {/* A first visit waits for the prices. */}
        {status === 'loading' && <ScreenLoader label={t.common.loading} className="rounded-card border border-line bg-surface py-10" />}
        <div hidden={status === 'loading'} role="radiogroup" aria-labelledby="packages-title" className="flex flex-col gap-2.5">
          {options.map((pkg) => {
            const special = specialPriceOf(offer, pkg)
            return (
              <PackageOption
                key={pkg.id}
                pkg={pkg}
                badge={special !== null ? 'special' : badgeOf(pkg, paid)}
                special={special}
                selected={pkg.id === choice}
                onSelect={() => setChoice(pkg.id)}
              />
            )
          })}
        </div>
        {/* In the flow, right under the choice: it scrolls with the list, never pinned over it. */}
        <button
          type="button"
          hidden={status === 'loading'}
          onClick={() => void next()}
          aria-busy={starting}
          data-qa="buy"
          className={buttonClass('primary', 'mt-4 h-12 w-full text-body sm:w-auto sm:min-w-72')}
        >
          {chosen?.free ? (
            <>
              {starting && <LoaderMark size={22} inverse />}
              {starting ? t.plan.startingFree : t.plan.startFree}
            </>
          ) : (
            <>
              {w.plans.next}
              {/* The dot sits in the button's own gaps, so it is as far from the words as from the price. */}
              {chosen && (
                <>
                  <span aria-hidden="true">·</span>
                  <bdi className="tabular-nums">{t.common.price(formatNumber(payFor(chosen)))}</bdi>
                </>
              )}
            </>
          )}
        </button>
      </section>
      <PackageIncludes t={t} />
    </div>
  )
}


const STATUS_TONE: Record<PurchaseStatus, string> = {
  paid: 'bg-tint text-accent-text',
  pending: 'bg-warn-tint text-warn',
  refunded: 'bg-subtle text-fg-2',
}

/** Paid (✓), awaiting payment (clock) or refunded, as a small pill. */
function StatusPill({ status }: { status: PurchaseStatus }) {
  const { lang } = useSettings()
  const w = plansText[lang]
  return (
    <span data-qa="order-status" data-status={status} className={cx('inline-flex h-6 items-center gap-1 rounded-pill px-2 text-caption', STATUS_TONE[status])}>
      {status === 'paid' ? <CheckBadge size={12} /> : status === 'pending' ? <Clock size={12} /> : null}
      {w.history.status[status]}
    </span>
  )
}

const statusOf = (purchase: Purchase): PurchaseStatus => purchase.status ?? 'paid'

/**
 * This page's purchases (each page keeps its own history): how many and what was paid in all, then one row
 * per purchase, newest first, each opening its summary.
 */
function History({ purchases }: { purchases: Purchase[] }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  if (purchases.length === 0) {
    return (
      <div className="mt-5">
        <EmptyState art="history" title={w.history.empty} body={w.history.emptyBody} action={{ label: w.history.emptyAction, to: '/plans', qa: 'history-packages' }} />
      </div>
    )
  }
  const paid = purchases.filter((purchase) => statusOf(purchase) === 'paid')
  return (
    <div className="mt-5 flex flex-col gap-4">
      <dl data-qa="history-summary" className="grid grid-cols-2 rounded-card border border-line bg-surface shadow-card">
        <div className="p-4">
          <dt className="text-caption text-fg-3">{w.history.count}</dt>
          <dd className="mt-1 text-title text-fg tabular-nums">{formatNumber(purchases.length)}</dd>
        </div>
        <div className="border-s border-line p-4">
          <dt className="text-caption text-fg-3">{w.history.total}</dt>
          <dd className="mt-1 text-title text-fg tabular-nums">
            <bdi>{t.common.price(formatNumber(paid.reduce((sum, purchase) => sum + purchase.amount, 0)))}</bdi>
          </dd>
        </div>
      </dl>
      <ul data-qa="history" className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
        {purchases.map((purchase) => {
          const pkg = findPackage(purchase.packageId)
          const name = t.packages[purchase.packageId]
          return (
            <li key={purchase.id}>
              <Link
                to={`/plans/history/${purchase.id}`}
                data-qa="history-row"
                aria-label={w.history.open(name)}
                className={cx('flex min-h-[72px] items-center gap-3 px-4 py-3 hover:bg-subtle active:bg-tint', CARD_PRESS)}
              >
                {pkg && <PackageIcon pkg={pkg} size={40} />}
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-body text-fg">{name}</span>
                  <span className="block text-caption text-fg-3">{t.formatDate(parseDate(purchase.date))}</span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  <span className="text-label text-fg tabular-nums">
                    <bdi>{t.common.price(formatNumber(purchase.amount))}</bdi>
                  </span>
                  <StatusPill status={statusOf(purchase)} />
                </span>
                <ChevronRight size={18} className="shrink-0 text-icon rtl:rotate-180" />
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Label and value rows of a summary card. */
function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <>
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 text-label last:border-b-0">
          <dt className="text-fg-2">{label}</dt>
          <dd className="min-w-0 break-words text-end text-fg tabular-nums">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </>
  )
}

/** The purchase just made: its summary greets it once with the result. */
let justPlaced: string | null = null

/**
 * Live, back from FastPay: how it went, as the address says (fastpay=done or cancel; FastPay may add words of
 * its own). Read once per visit, for that order's summary; the address then loses it.
 */
let fastpayBack: { path: string; how: 'done' | 'cancel' } | null | undefined
function backFromFastpay(): 'done' | 'cancel' | null {
  if (fastpayBack === undefined) {
    const url = new URL(window.location.href)
    const said = url.searchParams.get('fastpay')
    fastpayBack = said === null ? null : { path: url.pathname, how: said.startsWith('cancel') ? 'cancel' : 'done' }
    if (fastpayBack) window.history.replaceState(window.history.state, '', url.pathname + url.hash)
  }
  return fastpayBack?.path === window.location.pathname ? fastpayBack.how : null
}

/**
 * The order summary for one package (/plans/checkout/<package>), with its own address so back and reload
 * work: what is bought, for which page, for how long, the total, and the button that pays (demo) or sends the
 * order (live). Done, it goes on to the purchase's summary. A page that cannot buy now goes back to Plans.
 * Live with FastPay: the button pays online (the order is placed, and its summary offers the FastPay app, its
 * QR or its website), and the order can still be sent to be paid another way, through support.
 */
function CheckoutScreen({ page, packageId }: { page: Page; packageId: string }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  const { navigate, back } = useRouterActions()
  // Which way it is being bought: paid online with FastPay, or another way (and the demo: at once).
  const [paying, setPaying] = useState<'online' | 'other' | null>(null)
  const placed = useRef(false)
  const pkg = findPackage(packageId)
  const { packages } = usePackages()
  // The page's special offer, if it is for this package: its price, and (while a plan runs) its months on the end.
  const special = specialPriceOf(offerFor(app, page.id), pkg)
  const badge = pkg ? (special !== null ? 'special' : badgeOf(pkg, paidPackages(packages))) : null
  // A package taken off sale cannot be ordered, even from an old link; while a plan runs, only with the offer.
  const allowed = Boolean(pkg && onSale(pkg) && canBuyWith(app, page, pkg) && !(__LIVE__ && pendingOrder(app, page.id)))

  useEffect(() => {
    if (!allowed && !placed.current) navigate('/plans', { replace: true })
  }, [allowed, navigate])
  if (!pkg || !allowed) return null
  // What is paid: the special offer's price as an offer (the usual price crossed out), or today's.
  const shown = special !== null ? { ...pkg, salePrice: special, saleEndsAt: null } : pkg
  // A longer package: what it comes to a month, under the total.
  const monthly = perMonthText(t, shown)
  // Bought with the offer while a plan runs: the plan then ends that many months after its end.
  const extendsTo = !canBuyFor(page) && page.plan ? addMonths(parseDate(page.plan.endsAt), pkg.months) : null

  // Live, this sends an order that Welambot activates once paid (with FastPay: paid online); the demo pays at once.
  const online = __LIVE__ && app.fastpay
  const main = online ? 'online' : 'other'
  const words = __LIVE__
    ? (() => {
        const l = liveText[lang]
        if (online) return { note: extendsTo ? w.offer.note : l.fastpay.note, pay: l.fastpay.pay, paying: l.fastpay.opening }
        return { note: extendsTo ? w.offer.note : l.checkoutNote, pay: l.order, paying: l.ordering }
      })()
    : { note: extendsTo ? w.offer.note : w.checkout.note, pay: w.checkout.pay, paying: w.checkout.paying }

  const pay = async (how: 'online' | 'other') => {
    if (paying) return
    setPaying(how)
    const purchase = await placeOrder(pkg.id, page.id, how === 'online')
    if (!purchase) {
      setPaying(null)
      return
    }
    placed.current = true
    // Paid online on its summary (where FastPay, or the back button, brings one back); sent: greeted there once.
    if (how === 'other') justPlaced = purchase.id
    navigate(`/plans/history/${purchase.id}`, { replace: true })
  }

  return (
    <div data-qa="checkout" className="max-w-[560px]">
      <ScreenHeader title={w.checkout.title} back={{ label: t.common.back, onClick: () => back('/plans') }} />
      <section className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
        {/* What is ordered: the package; its details and the total below. */}
        <div className="flex items-center gap-3 p-4">
          <PackageIcon pkg={pkg} size={48} />
          <p className="min-w-0 flex-1 text-title-sm text-fg">
            <span className="sr-only">{w.checkout.package}: </span>
            {t.packages[pkg.id]}
          </p>
          {/* The badge it wore in the list (special offer, best package, lowest price); otherwise its offer or saving. */}
          {badge ? <PackageBadge kind={badge} t={t} /> : <PackageTag pkg={pkg} t={t} />}
        </div>
        <dl className="border-t border-line">
          <Rows
            rows={[
              [w.checkout.page, page.name],
              [w.checkout.duration, t.common.months(pkg.months)],
              [w.checkout.limit, limitValue(t, pkg.postLimit)],
              ...(extendsTo ? ([[w.offer.planEnds, t.formatDate(extendsTo)]] as [string, string][]) : []),
            ]}
          />
          <div data-qa="checkout-total" className="flex items-center justify-between gap-3 border-t border-line bg-subtle px-4 py-3.5">
            <dt className="text-body text-fg">{w.checkout.price}</dt>
            <dd className="text-end">
              <span className="block text-title text-fg tabular-nums">
                <bdi>{t.common.price(formatNumber(priceOf(shown)))}</bdi>
              </span>
              <WasPrice pkg={shown} t={t} className="block text-caption" />
              {monthly && (
                <span data-qa="per-month" className="block text-caption text-accent-text tabular-nums">
                  {monthly}
                </span>
              )}
            </dd>
          </div>
        </dl>
      </section>
      <p className="mt-3 flex items-start gap-2.5 text-caption text-fg-2">
        <Info size={16} className="mt-px shrink-0 text-icon" />
        <span>{words.note}</span>
      </p>
      {/* The flow's main buttons are the size of the one that led here (Plans: 48px, 16px). */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button type="button" onClick={() => void pay(main)} data-qa="pay" aria-busy={paying === main} className={buttonClass('primary', 'h-12 text-body sm:min-w-56')}>
          {paying === main ? <LoaderMark size={22} inverse /> : online && <Wallet size={18} />}
          {paying === main ? words.paying : words.pay}
        </button>
        <button type="button" onClick={() => back('/plans')} disabled={paying !== null} data-qa="checkout-cancel" className={buttonClass('secondary', 'h-12 text-body sm:min-w-32')}>
          {t.common.cancel}
        </button>
      </div>
      {/* With FastPay: the order can still be sent and paid another way, through support. */}
      {__LIVE__ && online && (
        <button type="button" onClick={() => void pay('other')} disabled={paying !== null} data-qa="pay-other-way" aria-busy={paying === 'other'} className={buttonClass('ghost', 'mt-2 w-full sm:w-auto')}>
          {paying === 'other' && <LoaderMark size={18} />}
          {paying === 'other' ? liveText[lang].ordering : liveText[lang].fastpay.otherWay}
        </button>
      )}
    </div>
  )
}

/**
 * One purchase's summary (/plans/history/<order>): its status and amount, then the order's details. Right
 * after buying it opens with the result on top. Awaiting payment: the way to support, and (live, with FastPay)
 * the button that pays it online. Back from FastPay, the server is asked whether it was paid, and the answer
 * shows on top.
 */
function ReceiptScreen({ id }: { id: string }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  const { back, navigate } = useRouterActions()
  // Shown once, for the purchase just made.
  const [fresh] = useState(() => justPlaced === id)
  useEffect(() => {
    if (justPlaced === id) justPlaced = null
  }, [id])
  // Back from FastPay: checking; then paid, or still waiting (not confirmed yet). Cancelled there (its Cancel
  // button), the order is cancelled too (the server asks FastPay first: paid there, it is paid), back to Plans.
  const [fastpay] = useState(() => (__LIVE__ ? backFromFastpay() : null))
  const [result, setResult] = useState<'checking' | 'paid' | 'waiting' | null>(fastpay ? 'checking' : null)
  const asked = useRef(false)
  // Cancelled (there, or its QR declined in the app): it leaves the list; Plans, to order again.
  const cancelledNow = useCallback(
    (words: string) => {
      toast(words)
      navigate('/plans', { replace: true })
    },
    [navigate],
  )
  useEffect(() => {
    // A block the demo's bundler drops whole (an early return would keep the live words in its download).
    if (__LIVE__ && fastpay && !asked.current) {
      asked.current = true
      fastpayBack = null
      void (async () => {
        if (fastpay === 'cancel') {
          const outcome = await cancelOrder(id, 'fastpay')
          if (outcome === 'cancelled') return cancelledNow(liveText[lang].fastpay.cancelledThere)
          return setResult(outcome === 'paid' ? 'paid' : 'waiting')
        }
        // Paid there, FastPay's confirmation can take a moment: asked twice more, a little apart.
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt) await new Promise((resolve) => window.setTimeout(resolve, 2500))
          const status = await checkPayment(id)
          if (status === 'paid') return setResult('paid')
          if (status === 'cancelled') return cancelledNow(liveText[lang].cancelOrder.done)
          if (status === null) break
        }
        setResult('waiting')
      })()
    }
  }, [fastpay, id, lang, cancelledNow])
  const checkAgain = async () => {
    setResult('checking')
    const status = await checkPayment(id)
    if (__LIVE__ && status === 'cancelled') return cancelledNow(liveText[lang].cancelOrder.done)
    setResult(status === 'paid' ? 'paid' : 'waiting')
  }
  // Paid in the FastPay app, found by the summary's own checks; or cancelled meanwhile.
  const paidNow = useCallback(() => setResult('paid'), [])
  const appCancelled = useCallback(() => {
    if (__LIVE__) cancelledNow(liveText[lang].cancelOrder.done)
  }, [cancelledNow, lang])
  const purchase = app.purchases.find((item) => item.id === id)
  const header = <ScreenHeader title={w.receipt.title} back={{ label: t.common.back, onClick: () => back('/plans/history') }} />
  if (!purchase) {
    return (
      <div data-qa="receipt" className="max-w-[560px]">
        {header}
        <EmptyState art="receiptMissing" title={w.receipt.notFound} body={w.receipt.notFoundBody} action={{ label: w.plans.historyTab, to: '/plans/history' }} />
      </div>
    )
  }
  const pkg = findPackage(purchase.packageId)
  const page = app.pages.find((item) => item.id === purchase.pageId)
  const status = statusOf(purchase)
  const when = (value: string) => t.formatDayTime(new Date(value))
  const info = page ? planInfo(app, page) : null
  // Live, with FastPay: a waiting order is paid here, unless it is being checked or may already be paid.
  const payable = __LIVE__ && app.fastpay && result !== 'checking' && !(result === 'waiting' && fastpay === 'done')
  const rows: [string, string][] = [
    [w.receipt.number, purchase.id],
    [w.receipt.date, purchase.createdAt ? when(purchase.createdAt) : t.formatDate(parseDate(purchase.date))],
    ...(purchase.paidAt && status !== 'pending' ? ([[w.receipt.paidAt, when(purchase.paidAt)]] as [string, string][]) : []),
    [w.checkout.page, page?.name ?? '—'],
    [w.checkout.package, t.packages[purchase.packageId]],
    [w.checkout.duration, t.common.months(purchase.months ?? pkg?.months ?? 1)],
    ...(pkg ? ([[w.checkout.limit, limitValue(t, pkg.postLimit)]] as [string, string][]) : []),
    ...(purchase.method ? ([[w.receipt.method, w.receipt.methods[purchase.method] ?? purchase.method]] as [string, string][]) : []),
    ...(purchase.special ? ([[w.offer.label, t.packages.special]] as [string, string][]) : []),
  ]

  return (
    <div data-qa="receipt" className="max-w-[560px]">
      {header}
      {__LIVE__ && result && <FastpayResult result={result} how={fastpay} page={page?.name ?? ''} endsAt={info?.endsAt ?? null} onCheck={() => void checkAgain()} />}
      {fresh && (
        <div data-qa="checkout-success" role="status" className="mb-4 flex items-center gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
          <CheckBadge size={32} className="animate-pop" />
          <div className="min-w-0">
            <p className="text-body text-fg">{__LIVE__ ? liveText[lang].ordered : w.checkout.success}</p>
            <p className="text-label text-fg-2">
              {__LIVE__ ? liveText[lang].orderedBody(page?.name ?? '') : page && info?.endsAt ? w.checkout.successBody(page.name, t.formatDate(parseDate(info.endsAt))) : ''}
            </p>
          </div>
        </div>
      )}
      <section className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
        <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
          {pkg && <PackageIcon pkg={pkg} size={48} />}
          <p data-qa="receipt-amount" className="mt-1 text-display-sm text-fg tabular-nums">
            <bdi>{t.common.price(formatNumber(purchase.amount))}</bdi>
          </p>
          <StatusPill status={status} />
        </div>
        <dl className="border-t border-line">
          <Rows rows={rows} />
        </dl>
      </section>
      {status === 'pending' &&
        (__LIVE__ && payable ? (
          // Paid online here (unless it is being checked, or may already be paid); support, quietly, below.
          <>
            <FastpayPanel order={purchase} onPaid={paidNow} onCancelled={appCancelled} />
            <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" data-qa="receipt-support" className={buttonClass('ghost', 'mt-2 w-full')}>
              <Send size={18} />
              {w.receipt.support}
            </a>
            {/* Not wanted after all: cancelled (asked first; the server asks FastPay before it cancels). */}
            <CancelOrderButton order={purchase} className="mt-2 w-full" />
          </>
        ) : (
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" data-qa="receipt-support" className={buttonClass('secondary', 'sm:min-w-40')}>
              <Send size={18} className="text-icon" />
              {w.receipt.support}
            </a>
            {__LIVE__ && result !== 'checking' && <CancelOrderButton order={purchase} className="sm:ms-auto sm:min-w-40" />}
          </div>
        ))}
    </div>
  )
}
