import { useEffect, useRef, useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ChevronRight, Clock, Info, Receipt, Send } from '../components/icons'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { buttonClass, CARD_PRESS, CheckBadge, EmptyState, RadioMark, ROW_GRID, ScreenHeader, Tabs, toast } from '../components/ui'
import { findPackage, freeOffer, paidPackages, priceOf, saleOf, TELEGRAM_URL, usePackages, type Package, type PackageId } from '../data/catalog'
import { canBuyFor, canStartFree, pendingOrder, placeOrder, planInfo, selectedPage, startFreePlan, useApp, type Page, type PlanInfo, type Purchase } from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { liveText } from '../i18n/live'
import { plansText, type PurchaseStatus } from '../i18n/plans'
import { PendingOrder } from './LiveBits'
import { cx } from '../lib/cx'
import { freeMessage, PlanCard } from './Home'
import { badgeOf, lengthOf, PackageBadge, PackageIcon, PackageIncludes, PackageTag, perPeriod, WasPrice, type BadgeKind } from './packages'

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
  if (!page) return null
  if (checkout) return <CheckoutScreen page={page} packageId={checkout} />
  if (receipt) return <ReceiptScreen id={receipt} />
  const info = planInfo(app, page)
  // Live: an order waiting for its payment holds the page, like a running plan.
  const waiting = __LIVE__ ? pendingOrder(app, page.id) : undefined

  return (
    // As wide as Profile on large screens (720px): a list of choices and purchases reads best at that measure.
    <div data-qa="plans-screen" className="mx-auto max-w-[720px]">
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
      />
      {tab === 'packages' ? (
        __LIVE__ && waiting ? (
          <div className="mt-5">
            <PendingOrder order={waiting} />
          </div>
        ) : canBuyFor(page) ? (
          <ChoosePackage page={page} info={info} />
        ) : (
          <PlanRunning page={page} info={info} />
        )
      ) : (
        <History purchases={app.purchases.filter((purchase) => purchase.pageId === page.id)} />
      )}
    </div>
  )
}

/** The plan runs: show it, and say when a new package can be chosen. */
function PlanRunning({ page, info }: { page: Page; info: PlanInfo }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  return (
    <div className="mt-5 flex flex-col gap-3">
      <section aria-label={w.plans.current(page.name)}>
        <PlanCard page={page} info={info} showAction={false} />
      </section>
      <div data-qa="plans-running" role="note" className="flex flex-col items-center gap-2 rounded-card border border-line bg-surface p-5 text-center shadow-card">
        <span aria-hidden="true" className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-tint">
          <Clock size={22} className="text-icon" />
        </span>
        <div className="min-w-0 max-w-prose">
          <p className="text-body text-fg">{w.plans.runningTitle}</p>
          <p className="mt-0.5 text-label text-fg-2">{info.endsAt ? w.plans.runningBody(t.formatDate(parseDate(info.endsAt))) : ''}</p>
        </div>
      </div>
    </div>
  )
}

/**
 * A package as one choice, a card with everything in its middle: the package's sign; the name with its badge
 * (best package, lowest price); its limit and length; the price and what it comes to a month. The choice mark
 * sits in the card's start corner. Every card the same height; two side by side from tablet width.
 */
function PackageOption({ pkg, badge, selected, onSelect }: { pkg: Package; badge: BadgeKind | null; selected: boolean; onSelect: () => void }) {
  const { t } = useSettings()
  const sale = saleOf(pkg)
  const monthly = !pkg.free && pkg.months > 1 ? Math.round(priceOf(pkg) / pkg.months) : null
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-qa="package-option"
      data-package={pkg.id}
      onClick={onSelect}
      className={cx(
        'relative flex h-full w-full flex-col items-center gap-1 rounded-card border bg-surface px-4 pb-4 pt-5 text-center',
        CARD_PRESS,
        // The chosen one: a 2px blue frame (1px border + 1px ring inside), so nothing shifts when it moves.
        selected ? 'border-accent ring-1 ring-inset ring-accent' : 'border-line shadow-card hover:border-line-strong active:bg-subtle',
      )}
    >
      <span className="absolute start-3.5 top-3.5">
        <RadioMark selected={selected} />
      </span>
      <PackageIcon pkg={{ ...pkg, recommended: selected || undefined }} size={40} />
      <span className="mt-1 flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1">
        <span className="truncate text-body text-fg">{t.packages[pkg.id]}</span>
        {badge && <PackageBadge kind={badge} t={t} small />}
      </span>
      <span className="block text-caption text-fg-3">
        {t.packages.postLimit(pkg.postLimit)} · {lengthOf(t, pkg)}
      </span>
      {/* The price over its period; a longer package: what it comes to a month; an offer: the old price crossed out. */}
      <span className="mt-2 block">
        <span className="block text-title-sm text-fg tabular-nums">{formatNumber(priceOf(pkg))}</span>
        {sale ? (
          <WasPrice pkg={pkg} t={t} className="block text-caption" />
        ) : monthly !== null ? (
          <span data-qa="per-month" className="block text-caption text-accent-text tabular-nums">
            {t.common.price(formatNumber(monthly))}/{t.plans.month}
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
function ChoosePackage({ page, info }: { page: Page; info: PlanInfo }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const { navigate } = useRouterActions()
  const { packages, status } = usePackages()
  const paid = paidPackages(packages)
  // The free plan is a choice while an admin offers it and this page has never had it.
  const free = canStartFree(page) ? freeOffer(packages) : null
  const options = free ? [free, ...paid] : paid
  // The package chosen on the landing page (?package=pro) comes first; then the recommended one.
  const [choice, setChoice] = useState<PackageId>(() => {
    const asked = new URLSearchParams(window.location.search).get('package')
    if (asked && findPackage(asked) && (asked !== 'free' || free)) return asked as PackageId
    return paid.find((p) => p.recommended)?.id ?? 'basic'
  })
  const chosen = options.find((p) => p.id === choice)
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
      <section aria-labelledby="packages-title">
        <h2 id="packages-title" className="mb-3 text-center text-title-sm text-fg">
          {w.plans.choose}
        </h2>
        {/* A first visit waits for the prices. */}
        {status === 'loading' && <ScreenLoader label={t.common.loading} className="rounded-card border border-line bg-surface py-10" />}
        <div hidden={status === 'loading'} role="radiogroup" aria-labelledby="packages-title" className="grid auto-rows-fr gap-3 sm:grid-cols-2">
          {options.map((pkg) => (
            <PackageOption key={pkg.id} pkg={pkg} badge={badgeOf(pkg, paid)} selected={pkg.id === choice} onSelect={() => setChoice(pkg.id)} />
          ))}
        </div>
        {/* In the flow, right under the choice: it scrolls with the list, never pinned over it. */}
        <button
          type="button"
          hidden={status === 'loading'}
          onClick={() => void next()}
          aria-busy={starting}
          data-qa="buy"
          className={buttonClass('primary', 'mt-4 h-12 w-full text-body sm:mx-auto sm:flex sm:w-auto sm:min-w-72')}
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
                  <bdi className="tabular-nums">{t.common.price(formatNumber(priceOf(chosen)))}</bdi>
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
        <EmptyState icon={Receipt} title={w.history.empty} body={w.history.emptyBody} />
      </div>
    )
  }
  const paid = purchases.filter((purchase) => statusOf(purchase) === 'paid')
  return (
    <div className="mt-5 flex flex-col gap-4">
      <dl data-qa="history-summary" className="grid grid-cols-2 rounded-card border border-line bg-surface shadow-card">
        <div className="p-4 text-center lg:p-5">
          <dt className="text-caption text-fg-3">{w.history.count}</dt>
          <dd className="mt-1 text-title text-fg tabular-nums">{formatNumber(purchases.length)}</dd>
        </div>
        <div className="border-s border-line p-4 text-center lg:p-5">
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
                // The package's sign at the start, what was bought (when, for how much, its state) in the middle,
                // the arrow at the end.
                className={cx('min-h-[72px] px-4 py-3 hover:bg-subtle active:bg-tint', ROW_GRID, CARD_PRESS)}
              >
                {pkg ? <PackageIcon pkg={pkg} size={40} className="justify-self-center" /> : <span />}
                <span className="flex min-w-0 flex-col items-center gap-1">
                  <span className="block break-words text-body text-fg">{name}</span>
                  <span className="block text-caption text-fg-3">
                    {t.formatDate(parseDate(purchase.date))} · <bdi className="tabular-nums">{t.common.price(formatNumber(purchase.amount))}</bdi>
                  </span>
                  <StatusPill status={statusOf(purchase)} />
                </span>
                <ChevronRight size={18} className="justify-self-center text-icon rtl:rotate-180" />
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
 * The order summary for one package (/plans/checkout/<package>), with its own address so back and reload
 * work: what is bought, for which page, for how long, the total, and the button that pays (demo) or sends the
 * order (live). Done, it goes on to the purchase's summary. A page that cannot buy now goes back to Plans.
 */
function CheckoutScreen({ page, packageId }: { page: Page; packageId: string }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  const { navigate, back } = useRouterActions()
  const [paying, setPaying] = useState(false)
  const placed = useRef(false)
  const pkg = findPackage(packageId)
  const { packages } = usePackages()
  const badge = pkg ? badgeOf(pkg, paidPackages(packages)) : null
  const allowed = Boolean(pkg && !pkg.free && canBuyFor(page) && !(__LIVE__ && pendingOrder(app, page.id)))

  useEffect(() => {
    if (!allowed && !placed.current) navigate('/plans', { replace: true })
  }, [allowed, navigate])
  if (!pkg || !allowed) return null

  // Live, this sends an order that Welambot activates once paid; the demo pays at once.
  const words = __LIVE__
    ? (() => {
        const l = liveText[lang]
        return { note: l.checkoutNote, pay: l.order, paying: l.ordering }
      })()
    : { note: w.checkout.note, pay: w.checkout.pay, paying: w.checkout.paying }

  const pay = async () => {
    if (paying) return
    setPaying(true)
    const purchase = await placeOrder(pkg.id, page.id)
    setPaying(false)
    if (purchase) {
      placed.current = true
      justPlaced = purchase.id
      navigate(`/plans/history/${purchase.id}`, { replace: true })
    }
  }

  return (
    <div data-qa="checkout" className="mx-auto max-w-[560px]">
      <ScreenHeader title={w.checkout.title} back={{ label: t.common.back, onClick: () => back('/plans') }} />
      <section className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
        {/* What is ordered: the package; its details and the total below. */}
        <div className="flex flex-col items-center gap-2 p-5 text-center">
          <PackageIcon pkg={pkg} size={48} />
          <p className="min-w-0 text-title-sm text-fg">
            <span className="sr-only">{w.checkout.package}: </span>
            {t.packages[pkg.id]}
          </p>
          {/* The badge it wore in the list (best package, lowest price); otherwise its offer or saving. */}
          {badge ? <PackageBadge kind={badge} t={t} /> : <PackageTag pkg={pkg} t={t} />}
        </div>
        <dl className="border-t border-line">
          <Rows
            rows={[
              [w.checkout.page, page.name],
              [w.checkout.duration, t.common.months(pkg.months)],
              [w.checkout.limit, formatNumber(pkg.postLimit)],
            ]}
          />
          <div data-qa="checkout-total" className="flex items-center justify-between gap-3 border-t border-line bg-subtle px-4 py-3.5">
            <dt className="text-body text-fg">{w.checkout.price}</dt>
            <dd className="text-end">
              <span className="block text-title text-fg tabular-nums">
                <bdi>{t.common.price(formatNumber(priceOf(pkg)))}</bdi>
              </span>
              <WasPrice pkg={pkg} t={t} className="block text-caption" />
            </dd>
          </div>
        </dl>
      </section>
      <p className="mx-auto mt-4 flex max-w-prose flex-col items-center gap-1.5 text-center text-caption text-fg-2">
        <Info size={16} className="shrink-0 text-icon" />
        <span>{words.note}</span>
      </p>
      {/* The flow's main buttons are the size of the one that led here (Plans: 48px, 16px). */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
        <button type="button" onClick={pay} data-qa="pay" aria-busy={paying} className={buttonClass('primary', 'h-12 text-body sm:min-w-56')}>
          {paying && <LoaderMark size={22} inverse />}
          {paying ? words.paying : words.pay}
        </button>
        <button type="button" onClick={() => back('/plans')} disabled={paying} data-qa="checkout-cancel" className={buttonClass('secondary', 'h-12 text-body sm:min-w-32')}>
          {t.common.cancel}
        </button>
      </div>
    </div>
  )
}

/**
 * One purchase's summary (/plans/history/<order>): its status and amount, then the order's details. Right
 * after buying it opens with the result on top. Awaiting payment: the way to support.
 */
function ReceiptScreen({ id }: { id: string }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  const { back } = useRouterActions()
  // Shown once, for the purchase just made.
  const [fresh] = useState(() => justPlaced === id)
  useEffect(() => {
    if (justPlaced === id) justPlaced = null
  }, [id])
  const purchase = app.purchases.find((item) => item.id === id)
  const header = <ScreenHeader title={w.receipt.title} back={{ label: t.common.back, onClick: () => back('/plans/history') }} />
  if (!purchase) {
    return (
      <div data-qa="receipt" className="mx-auto max-w-[560px]">
        {header}
        <EmptyState
          icon={Receipt}
          title={w.receipt.notFound}
          action={
            <Link to="/plans/history" className={buttonClass('secondary')}>
              {w.plans.historyTab}
            </Link>
          }
        />
      </div>
    )
  }
  const pkg = findPackage(purchase.packageId)
  const page = app.pages.find((item) => item.id === purchase.pageId)
  const status = statusOf(purchase)
  const when = (value: string) => t.formatDayTime(new Date(value))
  const info = page ? planInfo(app, page) : null
  const rows: [string, string][] = [
    [w.receipt.number, purchase.id],
    [w.receipt.date, purchase.createdAt ? when(purchase.createdAt) : t.formatDate(parseDate(purchase.date))],
    ...(purchase.paidAt && status !== 'pending' ? ([[w.receipt.paidAt, when(purchase.paidAt)]] as [string, string][]) : []),
    [w.checkout.page, page?.name ?? '—'],
    [w.checkout.package, t.packages[purchase.packageId]],
    [w.checkout.duration, t.common.months(purchase.months ?? pkg?.months ?? 1)],
    ...(pkg ? ([[w.checkout.limit, formatNumber(pkg.postLimit)]] as [string, string][]) : []),
    ...(purchase.method ? ([[w.receipt.method, w.receipt.methods[purchase.method] ?? purchase.method]] as [string, string][]) : []),
  ]

  return (
    <div data-qa="receipt" className="mx-auto max-w-[560px]">
      {header}
      {fresh && (
        <div data-qa="checkout-success" role="status" className="mb-4 flex flex-col items-center gap-2 rounded-card border border-line bg-surface p-5 text-center shadow-card">
          <CheckBadge size={32} className="animate-pop" />
          <div className="min-w-0 max-w-prose">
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
      {status === 'pending' && (
        <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" data-qa="receipt-support" className={buttonClass('secondary', 'mt-6 w-full sm:mx-auto sm:flex sm:w-auto sm:min-w-40')}>
          <Send size={18} className="text-icon" />
          {w.receipt.support}
        </a>
      )}
    </div>
  )
}
