import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ArrowLeftRight, CalendarPlus, Check, Clock, Info, Receipt, Send, Tag, Wallet } from '../components/icons'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { buttonClass, CARD_PRESS, CheckBadge, EmptyNote, EmptyState, Pill, ScreenHeader, Tabs, toast } from '../components/ui'
import { findPackage, freeOffer, isUnlimited, onSale, packageSaving, paidPackages, priceOf, saleOf, TELEGRAM_URL, usePackages, type Package, type PackageId } from '../data/catalog'
import {
  activateFreePlan,
  addMonths,
  canBuyFor,
  canBuyWith,
  canStartFree,
  cancelOrder,
  checkPayment,
  freeEligible,
  hasActivePaidPlan,
  isWeeklyOffer,
  offerFor,
  pendingOrder,
  placeOrder,
  planInfo,
  selectedPage,
  specialPriceOf,
  useApp,
  type Page,
  type PlanInfo,
  type Purchase,
  type SpecialOffer,
  wallTime,
} from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { EMPTY } from '../i18n/empty'
import { liveText } from '../i18n/live'
import { plansText, type PurchaseStatus } from '../i18n/plans'
import { profileText } from '../i18n/profile'
import { CancelOrderButton, FastpayPanel, FastpayResult, PendingOrder } from './LiveBits'
import { cx } from '../lib/cx'
import { freeMessage, yearMonthDay } from './Home'
import { TransferPanel } from './TransferPanel'
import { badgeOf, lengthOf, limitText, limitValue, PackageBadge, PackageIcon, PackageTag, perMonthText, perPeriod, WasPrice, type BadgeKind } from './packages'

/**
 * Plans for the selected page. While its plan runs: its plan card, nothing to buy (a new package is chosen once
 * it ends). Without a running plan: the packages as cards to choose from, and right
 * under them the one button to the order summary (/plans/checkout/<package>). History: this page's purchases,
 * each opening its own summary (/plans/history/<order>). Nothing stays pinned while the page scrolls.
 *
 * Offers: an admin's (one package at its price) has its own card; the weekly one («ئۆفەری تایبەت بۆتۆ!», a
 * percent off every package for 48 hours) has its card over the packages, with the time left counting down, and
 * every package's price shows it.
 */
export function PlansScreen({ tab, checkout, receipt }: { tab: 'packages' | 'history'; checkout?: string; receipt?: string }) {
  const { lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  const { navigate } = useRouterActions()
  // The weekly offer's countdown reached its end: drawn again, without it.
  const [, setEnded] = useState(0)
  const offerEnded = useCallback(() => setEnded((n) => n + 1), [])
  const page = selectedPage(app)
  // A purchase's summary is found by its own address, whichever page is chosen (back from FastPay, say).
  if (receipt) return <ReceiptScreen id={receipt} />
  if (!page) return null
  if (checkout) return <CheckoutScreen page={page} packageId={checkout} onOfferEnd={offerEnded} />
  const info = planInfo(app, page)
  // Live: an order waiting for its payment holds the page, like a running plan.
  const waiting = __LIVE__ ? pendingOrder(app, page.id) : undefined
  // The page's offer while it lasts: the weekly one, or an admin's while it is below today's price.
  const sent = offerFor(app, page.id)
  const offer = sent && (isWeeklyOffer(sent) || (sent.packageId !== null && specialPriceOf(sent, findPackage(sent.packageId)) !== null)) ? sent : null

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
          ) : canBuyFor(page) || isWeeklyOffer(offer) ? (
            // The weekly offer can be taken while a plan runs too (one started after it came): its months then go
            // on the end of that plan.
            <ChoosePackage page={page} info={info} offer={offer} onOfferEnd={offerEnded} />
          ) : (
            <PlanRunning page={page} info={info} offer={offer} />
          )
        ) : (
          <History purchases={app.purchases.filter((purchase) => purchase.pageId === page.id)} />
        )}
      </Tabs>
      {/* Moving a paid plan to another page: its button is under the running plan. */}
      <TransferPanel />
    </div>
  )
}

/**
 * The page's plan, as one plain card: its state in English in every language ("Active" while it runs, its last
 * days too; "Expired" once it has ended), then two facts side by side: the day it ends (or ended), as
 * year/month/day, and how many posts it lets reply ("Unlimited"). Nothing else: no package name, no notes, no
 * colour but the state's small dot. 20px inside; the state's 28px tag, 16px above the facts; each fact a 12px
 * label over its 18px value. A page that has never had a plan has no card: the packages are the screen.
 */
function PlanStatus({ page, info }: { page: Page; info: PlanInfo }) {
  const { lang } = useSettings()
  const w = plansText[lang]
  if (info.status === 'none' || !info.endsAtIso) return null
  const running = info.status === 'active' || info.status === 'ending'
  // What the plan lets reply: what it was given, else its package's (an expired plan keeps saying what it had; one
  // whose package is no longer known says nothing of its posts).
  const capacity = page.plan?.postLimit ?? info.pkg?.postLimit ?? (running ? info.limit : null)
  return (
    <section data-qa="plan-card" data-status={info.status} aria-label={w.plans.current(page.name)} className="rounded-card border border-line bg-surface p-5 shadow-card">
      <span
        data-qa="plan-status"
        data-tone={running ? 'good' : 'bad'}
        lang="en"
        dir="ltr"
        className="inline-flex h-7 items-center gap-2 rounded-mark bg-subtle px-2.5 text-label text-fg"
      >
        <span aria-hidden="true" data-round="" className={cx('size-2 shrink-0 rounded-pill', running ? 'bg-accent' : 'bg-danger')} />
        {running ? 'Active' : 'Expired'}
      </span>
      <dl className="mt-4 grid grid-cols-2 gap-4">
        <div>
          <dt className="text-caption text-fg-3">{running ? w.plans.validUntil : w.plans.expiredOn}</dt>
          <dd data-qa="plan-ends" className="mt-0.5 text-title-sm text-fg tabular-nums">
            <bdi dir="ltr">{yearMonthDay(wallTime(info.endsAtIso))}</bdi>
          </dd>
        </div>
        {capacity !== null && (
          <div>
            <dt className="text-caption text-fg-3">{w.plans.posts}</dt>
            <dd data-qa="plan-posts" lang={isUnlimited(capacity) ? 'en' : undefined} className="mt-0.5 text-title-sm text-fg tabular-nums">
              {isUnlimited(capacity) ? 'Unlimited' : formatNumber(capacity)}
            </dd>
          </div>
        )}
      </dl>
    </section>
  )
}

/**
 * The plan runs: its card and, for a paid plan, the way to move it to another page, as one quiet button 12px under
 * it (across a phone, its own width from 640px). With an admin's offer, its card follows (it can be taken now; its
 * months go on the end of the plan).
 */
function PlanRunning({ page, info, offer }: { page: Page; info: PlanInfo; offer: SpecialOffer | null }) {
  const { lang } = useSettings()
  const { openOverlay } = useRouterActions()
  const offered = offer?.packageId ? findPackage(offer.packageId) : undefined
  const movable = hasActivePaidPlan(page)
  return (
    <div className="mt-5 flex flex-col gap-3">
      <PlanStatus page={page} info={info} />
      {/* A paid plan can move to another page of the account (the free plan stays where it is). */}
      {movable && (
        <button type="button" data-qa="transfer-open" onClick={() => openOverlay('transfer')} className={buttonClass('secondary', 'w-full sm:w-auto sm:self-start')}>
          <ArrowLeftRight size={16} className="text-icon" />
          {profileText[lang].profile.transferTitle}
        </button>
      )}
      {offer && offered && <SpecialOfferCard page={page} offer={offer} pkg={offered} />}
    </div>
  )
}

/** A date that never breaks across two lines (its spaces kept together). */
const unbroken = (date: string) => date.replace(/ /g, ' ')

/** Whole seconds until `endsAt`, counted up (half a second left still shows 1), never below 0. */
const secondsUntil = (endsAt: string) => Math.max(0, Math.ceil((Date.parse(endsAt) - Date.now()) / 1000))

/**
 * The seconds left, each time the second shown changes; `onEnd` is told once, at the end itself (not a moment
 * before, so the offer is over by then). A hidden tab's browser slows the timer; the next tick catches up.
 */
function useSecondsLeft(endsAt: string, onEnd?: () => void): number {
  const [left, setLeft] = useState(() => secondsUntil(endsAt))
  useEffect(() => {
    let told = false
    let timer = 0
    const tick = () => {
      const ms = Date.parse(endsAt) - Date.now()
      setLeft(Math.max(0, Math.ceil(ms / 1000)))
      if (ms <= 0) {
        if (!told) onEnd?.()
        told = true
        return
      }
      // Next when the second shown changes (at the end's own fraction of a second), a hair after it.
      timer = window.setTimeout(tick, (ms % 1000 || 1000) + 5)
    }
    tick()
    return () => window.clearTimeout(timer)
  }, [endsAt, onEnd])
  return left
}

const two = (n: number) => String(n).padStart(2, '0')
const split = (seconds: number) => ({ hours: Math.floor(seconds / 3600), minutes: Math.floor((seconds % 3600) / 60), seconds: seconds % 60 })

/**
 * The weekly offer's time left, as three white tiles on its blue band: hours, minutes, seconds, each with its
 * word under it. Read left to right as clocks are, in every language; a screen reader hears the hours and the
 * minutes left (the label changes each second, but is not announced: aria-live off).
 */
function Countdown({ endsAt, onEnd }: { endsAt: string; onEnd?: () => void }) {
  const { lang } = useSettings()
  const w = plansText[lang].weekly
  const { hours, minutes, seconds } = split(useSecondsLeft(endsAt, onEnd))
  const parts: [string, number, string][] = [
    ['hours', hours, w.hours],
    ['minutes', minutes, w.minutes],
    ['seconds', seconds, w.seconds],
  ]
  return (
    <div data-qa="offer-countdown" role="timer" aria-live="off" aria-label={w.left(hours, minutes)} className="flex justify-center">
      <div dir="ltr" aria-hidden="true" className="flex items-start gap-1.5">
        {parts.map(([key, value, word], index) => (
          <Fragment key={key}>
            {index > 0 && <span className="pt-2 text-title text-on-accent">:</span>}
            <span className="flex w-[68px] flex-col items-center gap-1">
              <span data-qa={`countdown-${key}`} className="flex h-12 w-full items-center justify-center rounded-control bg-on-accent text-display-sm text-accent tabular-nums">
                {two(value)}
              </span>
              <span className="text-caption text-on-accent">{word}</span>
            </span>
          </Fragment>
        ))}
      </div>
    </div>
  )
}

/** The time left in one line, hours:minutes:seconds (the order summary's band). */
function CountdownText({ endsAt, onEnd, className }: { endsAt: string; onEnd?: () => void; className?: string }) {
  const { hours, minutes, seconds } = split(useSecondsLeft(endsAt, onEnd))
  return (
    <span dir="ltr" data-qa="offer-countdown-text" className={cx('tabular-nums', className)}>
      {two(hours)}:{two(minutes)}:{two(seconds)}
    </span>
  )
}

/** "−10%": how much off, as the offers' badge on their blue band (white, its blue words). */
function OffBadge({ percent, qa }: { percent: number; qa?: string }) {
  return (
    <span data-qa={qa} dir="ltr" className="inline-flex h-8 shrink-0 items-center rounded-mark bg-on-accent px-2.5 text-title-sm text-accent tabular-nums">
      −{percent}%
    </span>
  )
}

/**
 * The weekly offer («ئۆفەری تایبەت بۆتۆ!») over the packages: a blue band with its sign, its title, how much off
 * every package and the badge, then the time left counting down; under the band, its day and time (and, while a
 * plan runs, the day it then ends). Every package's card below shows its price with the offer.
 */
function WeeklyOfferCard({ offer, extendsTo, onEnd }: { offer: SpecialOffer & { percent: number }; extendsTo: Date | null; onEnd: () => void }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  return (
    <section data-qa="weekly-offer" aria-labelledby="weekly-offer-title" className="overflow-hidden rounded-card border border-accent bg-surface shadow-raised">
      <div className="bg-accent px-4 pb-4 pt-4 sm:px-5 sm:pb-5">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="inline-flex size-12 shrink-0 items-center justify-center rounded-control bg-on-accent">
            <Tag size={24} className="text-accent" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="weekly-offer-title" className="text-title text-on-accent">
              {w.weekly.title}
            </h2>
            <p className="text-label text-on-accent">{w.weekly.body(offer.percent)}</p>
          </div>
          <OffBadge percent={offer.percent} qa="weekly-percent" />
        </div>
        <p className="mt-4 text-center text-caption text-on-accent">{w.weekly.endsIn}</p>
        <div className="mt-2">
          <Countdown endsAt={offer.endsAt} onEnd={onEnd} />
        </div>
      </div>
      <ul className="flex flex-col gap-2 px-4 py-3.5 text-label text-fg-2 sm:px-5">
        <li className="flex items-center gap-2.5">
          <Clock size={18} className="shrink-0 text-icon" />
          <span data-qa="weekly-until">{w.weekly.until(unbroken(t.formatDayTime(new Date(offer.endsAt))))}</span>
        </li>
        {extendsTo && (
          <li data-qa="special-offer-extends" className="flex items-center gap-2.5">
            <CalendarPlus size={18} className="shrink-0 text-icon" />
            <span>{w.offer.extends(unbroken(t.formatDate(extendsTo)))}</span>
          </li>
        )}
      </ul>
    </section>
  )
}

/**
 * A special offer an admin sent this page, as one card: a blue band with its sign, its title, the package and
 * how much off; under it the special price with the usual one crossed out, what a month comes to, the admin's
 * words, until when, and (while a plan runs) the day it then ends. One tap opens its order summary.
 */
function SpecialOfferCard({ page, offer, pkg }: { page: Page; offer: SpecialOffer; pkg: Package }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const regular = priceOf(pkg)
  const price = offer.price ?? regular
  const percent = Math.round((1 - price / regular) * 100)
  const monthly = perMonthText(t, { ...pkg, salePrice: price, saleEndsAt: null })
  // While a plan runs, its months go on the end of it.
  const extendsTo = !canBuyFor(page) && page.plan ? addMonths(parseDate(page.plan.endsAt), pkg.months) : null
  return (
    <section data-qa="special-offer" data-package={pkg.id} aria-labelledby="special-offer-title" className="overflow-hidden rounded-card border border-accent bg-surface shadow-raised">
      <div className="flex items-center gap-3 bg-accent px-4 py-4 sm:px-5">
        <span aria-hidden="true" className="inline-flex size-12 shrink-0 items-center justify-center rounded-control bg-on-accent">
          <Tag size={24} className="text-accent" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="special-offer-title" className="text-title text-on-accent">
            {w.offer.title}
          </h2>
          <p className="text-label text-on-accent">
            {t.packages[pkg.id]} · {limitText(t, pkg.postLimit)}
          </p>
        </div>
        <OffBadge percent={percent} />
      </div>
      <div className="px-4 pb-4 pt-4 sm:px-5 sm:pb-5">
        {/* The special price and the usual one crossed out, on one line while it fits; what a month comes to under them. */}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="flex items-baseline gap-x-1">
            <span data-qa="special-price" className="text-display-sm text-fg tabular-nums">
              {formatNumber(price)}
            </span>
            <span className="text-label text-fg-2">{t.common.currency}</span>
          </p>
          <s className="text-label text-fg-3 tabular-nums decoration-fg-3">
            <span className="sr-only">{t.packages.was}: </span>
            <bdi>{t.common.price(formatNumber(regular))}</bdi>
          </s>
          <span className="sr-only">{t.packages.sale(percent)}</span>
        </div>
        {monthly && (
          <p data-qa="per-month" className="mt-0.5 text-label text-accent-text tabular-nums">
            {monthly}
          </p>
        )}
        {offer.note && (
          <p data-qa="special-offer-note" dir="auto" className="mt-3 whitespace-pre-line rounded-control bg-subtle px-3 py-2.5 text-label text-fg">
            {offer.note}
          </p>
        )}
        <ul className="mt-3 flex flex-col gap-2 border-t border-line pt-3 text-label text-fg-2">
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
        <Link to={`/plans/checkout/${pkg.id}`} data-qa="special-offer-take" className={buttonClass('primary', 'mt-4 w-full sm:w-auto sm:min-w-72')}>
          {w.offer.take}
        </Link>
      </div>
    </section>
  )
}

/** A package as an offer counts it here: its offer's price (an admin's, or the weekly one), the usual one crossed out. */
const asShown = (pkg: Package, special: number | null): Package => (special !== null ? { ...pkg, salePrice: special, saleEndsAt: null } : pkg)

/**
 * A package as a tile to choose, side by side with the others: its badge on the tile's top edge (best package,
 * lowest price, an admin's offer), its name, its price with the currency after it; during an offer the usual price
 * crossed out; what a month comes to (a longer package), or the free plan's days. The chosen tile is blue-framed and
 * tinted, its ✓ on the bottom edge (opposite the badge). Tiles of a row are one height.
 */
function PackageTile({ pkg, badge, selected, special = null, onSelect }: { pkg: Package; badge: BadgeKind | null; selected: boolean; special?: number | null; onSelect: () => void }) {
  const { t } = useSettings()
  const shown = asShown(pkg, special)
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
        'relative flex min-w-0 flex-col items-center rounded-card border px-2 pb-3.5 pt-5 text-center',
        CARD_PRESS,
        // The chosen one: a 2px blue frame (1px border + 1px ring inside), so nothing shifts when it moves.
        selected ? 'border-accent bg-tint ring-1 ring-inset ring-accent' : 'border-line bg-surface shadow-card hover:border-line-strong active:bg-subtle',
      )}
    >
      {badge && <PackageBadge kind={badge} t={t} small className="absolute inset-x-0 -top-3 mx-auto w-fit" />}
      {/* The ✓ hangs on the bottom edge, ringed in the page's colour so the frame stops short of it. */}
      {selected && (
        <span data-round="" className="absolute inset-x-0 -bottom-[9px] mx-auto flex w-fit rounded-pill ring-2 ring-canvas">
          <CheckBadge size={18} qa="selected" />
        </span>
      )}
      <span className="text-label text-fg">{t.packages[pkg.id]}</span>
      <span className="mt-1.5 flex flex-wrap items-baseline justify-center gap-x-1">
        <span data-qa="option-price" className="text-title-sm text-fg tabular-nums">
          {formatNumber(priceOf(shown))}
        </span>
        <span className="text-caption text-fg-2">{t.common.currency}</span>
      </span>
      {sale && <WasPrice pkg={shown} t={t} className="mt-0.5 text-caption" />}
      <span data-qa={monthly ? 'per-month' : undefined} className={cx('mt-1 block min-h-[18px] text-caption tabular-nums', monthly ? 'text-accent-text' : 'text-fg-2')}>
        {monthly ?? (pkg.free ? lengthOf(t, pkg) : '')}
      </span>
    </button>
  )
}

/**
 * The chosen package, said in full under the tiles: its name and its offer (or what it saves), its price large with
 * its period and, during an offer, the usual price crossed out; what a month comes to; then what it gives (its
 * posts, its length), each line with a ✓.
 */
function PackageSummary({ pkg, special = null }: { pkg: Package; special?: number | null }) {
  const { t } = useSettings()
  const shown = asShown(pkg, special)
  const sale = saleOf(shown)
  const saving = sale ? 0 : packageSaving(pkg)
  const monthly = perMonthText(t, shown)
  return (
    <section data-qa="package-summary" data-package={pkg.id} aria-labelledby="package-summary-title" className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 id="package-summary-title" className="min-w-0 text-title-sm text-fg">
          {t.packages[pkg.id]}
        </h3>
        {sale ? <Pill tone="accent">{t.packages.sale(sale.percent)}</Pill> : saving > 0 ? <Pill tone="tint">{t.packages.save(t.common.price(formatNumber(saving)))}</Pill> : null}
      </div>
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-display text-fg tabular-nums">{formatNumber(priceOf(shown))}</span>
        <span className="text-label text-fg-2">{perPeriod(t, pkg)}</span>
        {sale && <WasPrice pkg={shown} t={t} />}
      </p>
      {monthly && <p className="text-label text-accent-text tabular-nums">{monthly}</p>}
      <ul className="mt-4 flex flex-col gap-2.5 border-t border-line pt-4">
        {[limitText(t, pkg.postLimit), lengthOf(t, pkg)].map((line) => (
          <li key={line} className="flex items-center gap-2.5 text-label text-fg">
            <Check size={18} className="shrink-0 text-icon" />
            {line}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** What every package gives, said once under the button: a short title, then each line with a ✓ (two columns from 640px). */
function Included() {
  const { t } = useSettings()
  return (
    <section data-qa="plans-includes" aria-labelledby="plans-includes-title" className="mt-2 border-t border-line pt-5">
      <h3 id="plans-includes-title" className="text-label text-fg">
        {t.packages.includes}
      </h3>
      <ul className="mt-3 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {[t.packages.worksOn, ...t.packages.features].map((line) => (
          <li key={line} className="flex items-center gap-2.5 text-label text-fg-2">
            <Check size={16} className="shrink-0 text-icon" />
            {line}
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * No plan running: the weekly offer's card when there is one, the page's plan card (the one that has ended; none
 * if it never had one), an admin's offer, then the packages as tiles side by side (the recommended one, or the one picked on the
 * landing page or offered by an admin, chosen at first; four make two rows of two on a phone), the chosen one said
 * in full under them, the button that opens its order summary right under that, and what every package includes.
 */
function ChoosePackage({ page, info, offer, onOfferEnd }: { page: Page; info: PlanInfo; offer: SpecialOffer | null; onOfferEnd: () => void }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const { navigate } = useRouterActions()
  const { packages, status } = usePackages()
  const app = useApp()
  const paid = paidPackages(packages)
  // The free plan is a choice while an admin offers it, this account has never had it and this page can have it.
  const free = canStartFree(page) ? freeOffer(packages) : null
  const options = free ? [free, ...paid] : paid
  const weekly = isWeeklyOffer(offer) ? offer : null
  // The package chosen on the landing page (?package=pro3) comes first, while it is one of the choices; then
  // the recommended one.
  const [choice, setChoice] = useState<PackageId>(() => {
    const asked = new URLSearchParams(window.location.search).get('package')
    const listed = options.find((p) => p.id === asked)
    if (listed) return listed.id
    // An admin's offer's package, then the recommended one.
    return paid.find((p) => p.id === offer?.packageId)?.id ?? paid.find((p) => p.recommended)?.id ?? paid[0]?.id ?? 'basic'
  })
  const chosen = options.find((p) => p.id === choice)
  const offered = offer?.packageId ? paid.find((p) => p.id === offer.packageId) : undefined
  // What a package costs this page: its offer's price, or today's.
  const payFor = (pkg: Package) => specialPriceOf(offer, pkg) ?? priceOf(pkg)
  // The weekly offer taken while a plan runs (one started after it came): the plan then ends this much later.
  const extendsTo = weekly && !canBuyFor(page) && page.plan && chosen && !chosen.free ? addMonths(parseDate(page.plan.endsAt), chosen.months) : null
  const [starting, setStarting] = useState(false)

  /** A paid package: its order summary. The free plan: started here, with one tap. */
  const next = async () => {
    if (!chosen?.free) {
      navigate(`/plans/checkout/${choice}`)
      return
    }
    if (starting) return
    setStarting(true)
    // Started on every page of the account that can have it, this one among them.
    const pages = app.pages.filter(freeEligible).length
    const result = await activateFreePlan()
    setStarting(false)
    toast(freeMessage(t, result, pages))
  }

  const chosenSpecial = chosen ? specialPriceOf(offer, chosen) : null
  return (
    <div className="mt-5 flex flex-col gap-5">
      {weekly && <WeeklyOfferCard offer={weekly} extendsTo={extendsTo} onEnd={onOfferEnd} />}
      <PlanStatus page={page} info={info} />
      {offer && offered && <SpecialOfferCard page={page} offer={offer} pkg={offered} />}
      <section aria-labelledby="packages-title">
        <h2 id="packages-title" className="text-title-sm text-fg">
          {w.plans.choose}
        </h2>
        {/* A first visit waits for the prices. */}
        {status === 'loading' && <ScreenLoader label={t.common.loading} className="mt-3 rounded-card border border-line bg-surface py-10 shadow-card" />}
        {/* Room over the tiles for the badges on their top edge. */}
        <div
          hidden={status === 'loading'}
          role="radiogroup"
          aria-labelledby="packages-title"
          className={cx('mt-3 grid gap-2.5 pt-3', options.length >= 4 ? 'grid-cols-2 sm:grid-cols-4' : options.length === 3 ? 'grid-cols-3' : options.length === 2 ? 'grid-cols-2' : 'grid-cols-1')}
        >
          {options.map((pkg) => {
            const special = specialPriceOf(offer, pkg)
            return (
              <PackageTile
                key={pkg.id}
                pkg={pkg}
                // An admin's offer marks its package; the weekly one is on every package (its price says so).
                badge={special !== null && !weekly ? 'special' : badgeOf(pkg, paid)}
                special={special}
                selected={pkg.id === choice}
                onSelect={() => setChoice(pkg.id)}
              />
            )
          })}
        </div>
        {/* 20px under the tiles: room for the chosen one's ✓ on its bottom edge. */}
        {chosen && status !== 'loading' && (
          <div className="mt-5">
            <PackageSummary pkg={chosen} special={chosenSpecial} />
          </div>
        )}
        {/* In the flow, right under the chosen package: it scrolls with the page, never pinned over it. */}
        <button
          type="button"
          hidden={status === 'loading'}
          onClick={() => void next()}
          aria-busy={starting}
          data-qa="buy"
          className={buttonClass('primary', 'mt-4 w-full sm:w-auto sm:min-w-72')}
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
      <Included />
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
    <span data-qa="order-status" data-status={status} className={cx('inline-flex h-6 items-center gap-1 rounded-mark px-2 text-caption', STATUS_TONE[status])}>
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
    return <EmptyNote qa="history-empty" text={EMPTY.purchases} className="mt-5" />
  }
  const paid = purchases.filter((purchase) => statusOf(purchase) === 'paid')
  const figure = 'rounded-card border border-line bg-surface p-4 shadow-card'
  return (
    <div className="mt-5 flex flex-col gap-5">
      {/* The two figures, each a tile of its own: how many purchases, and what was paid in all. */}
      <dl data-qa="history-summary" className="grid grid-cols-2 gap-3">
        <div className={figure}>
          <dt className="text-caption text-fg-3">{w.history.count}</dt>
          <dd className="mt-1 text-title text-fg tabular-nums">{formatNumber(purchases.length)}</dd>
        </div>
        <div className={figure}>
          <dt className="text-caption text-fg-3">{w.history.total}</dt>
          <dd className="mt-1 text-title text-fg tabular-nums">
            <bdi>{t.common.price(formatNumber(paid.reduce((sum, purchase) => sum + purchase.amount, 0)))}</bdi>
          </dd>
        </div>
      </dl>
      {/* A timeline, newest first: a blue dot for each purchase on a line down the start side, and beside it the
          purchase as a card (its day over its package; its price over its state), which opens its summary. */}
      <ol data-qa="history" className="flex flex-col gap-3">
        {purchases.map((purchase, index) => {
          const name = t.packages[purchase.packageId]
          return (
            <li key={purchase.id} className="relative ps-7">
              {/* The dot's middle on the middle of the card's first line (its 1px edge, 14px in, half the 18px line:
                  24px down); the line runs from it to the next dot's, 12px of gap and 24px further on. */}
              {index < purchases.length - 1 && <span aria-hidden="true" className="absolute -bottom-[36px] start-[5px] top-[24px] w-0.5 bg-line" />}
              <span aria-hidden="true" data-round="" className="absolute start-0 top-[18px] size-3 rounded-pill bg-accent ring-4 ring-tint" />
              <Link
                to={`/plans/history/${purchase.id}`}
                data-qa="history-row"
                aria-label={w.history.open(name)}
                className={cx('flex items-center gap-3 rounded-card border border-line bg-surface px-4 py-3.5 shadow-card hover:border-line-strong active:bg-subtle', CARD_PRESS)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-caption text-fg-3">{t.formatDate(parseDate(purchase.date))}</span>
                  <span className="mt-0.5 block break-words text-body text-fg">{name}</span>
                </span>
                <span className="flex flex-col items-end gap-1.5">
                  <span className="text-body text-fg tabular-nums">
                    <bdi>{t.common.price(formatNumber(purchase.amount))}</bdi>
                  </span>
                  <StatusPill status={statusOf(purchase)} />
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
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
function CheckoutScreen({ page, packageId, onOfferEnd }: { page: Page; packageId: string; onOfferEnd: () => void }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  const { navigate, back } = useRouterActions()
  // Which way it is being bought: paid online with FastPay, or another way (and the demo: at once).
  const [paying, setPaying] = useState<'online' | 'other' | null>(null)
  const placed = useRef(false)
  const pkg = findPackage(packageId)
  const { packages } = usePackages()
  // The page's offer, if it serves this package (an admin's for it, or the weekly one): its price, and (while a
  // plan runs) its months on the end.
  const offer = offerFor(app, page.id)
  const special = specialPriceOf(offer, pkg)
  const weekly = special !== null && isWeeklyOffer(offer) ? offer : null
  const badge = pkg ? (special !== null && !weekly ? 'special' : badgeOf(pkg, paidPackages(packages))) : null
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

  // An offer's price: the usual price, then what is taken off it, then the total.
  const usual = priceOf(pkg)
  const off = special !== null ? usual - special : 0

  return (
    <div data-qa="checkout" className="max-w-[560px]">
      <ScreenHeader title={w.checkout.title} back={{ label: t.common.back, onClick: () => back('/plans') }} />
      <section className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
        {/* The weekly offer on this order: its name and the time it has left, on its blue band. */}
        {weekly && (
          <div data-qa="checkout-weekly" className="flex items-center gap-2.5 bg-accent px-4 py-2.5 text-label text-on-accent sm:px-5">
            <Tag size={18} className="shrink-0 text-on-accent" />
            <span className="min-w-0 flex-1">{w.weekly.title}</span>
            <CountdownText endsAt={weekly.endsAt} onEnd={onOfferEnd} className="text-label text-on-accent" />
          </div>
        )}
        {/* What is ordered: the package, its posts and length; its details and the price below. */}
        <div className="flex items-center gap-3 p-4 sm:px-5">
          <PackageIcon pkg={pkg} size={48} />
          <div className="min-w-0 flex-1">
            <p className="text-title-sm text-fg">
              <span className="sr-only">{w.checkout.package}: </span>
              {t.packages[pkg.id]}
            </p>
            <p className="text-caption text-fg-3">
              {limitText(t, pkg.postLimit)} · {lengthOf(t, pkg)}
            </p>
          </div>
          {/* The badge it wore in the list (an admin's offer, best package, lowest price); otherwise its offer or saving. */}
          {badge ? <PackageBadge kind={badge} t={t} /> : weekly ? null : <PackageTag pkg={pkg} t={t} />}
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
          {/* With an offer: the usual price, and what the offer takes off it (two rows of the list, one block). */}
          {special !== null && (
            <>
              <div data-qa="checkout-discount" className="flex items-center justify-between gap-3 border-t border-line px-4 pt-3 text-label sm:px-5">
                <dt className="text-fg-2">{w.weekly.listPrice}</dt>
                <dd className="text-fg tabular-nums">
                  <bdi>{t.common.price(formatNumber(usual))}</bdi>
                </dd>
              </div>
              <div data-qa="checkout-discount" className="flex items-center justify-between gap-3 px-4 pb-3 pt-2 text-label sm:px-5">
                <dt className="text-accent-text">{weekly ? w.weekly.discount(weekly.percent) : t.packages.special}</dt>
                <dd className="text-accent-text tabular-nums">
                  <bdi dir="ltr">−{t.common.price(formatNumber(off))}</bdi>
                </dd>
              </div>
            </>
          )}
          <div data-qa="checkout-total" className="flex items-center justify-between gap-3 border-t border-line bg-subtle px-4 py-4 sm:px-5">
            <dt className="text-body text-fg">{w.checkout.price}</dt>
            <dd className="text-end">
              <span className="block text-title text-fg tabular-nums">
                <bdi>{t.common.price(formatNumber(priceOf(shown)))}</bdi>
              </span>
              {/* A sale everyone has: the usual price crossed out (an offer's is set out in the lines above). */}
              {special === null && <WasPrice pkg={shown} t={t} className="block text-caption" />}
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
      {/* Pay, then Cancel: on a phone each its full width, Pay first. */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button type="button" onClick={() => void pay(main)} data-qa="pay" aria-busy={paying === main} className={buttonClass('primary', 'sm:min-w-56')}>
          {paying === main ? <LoaderMark size={22} inverse /> : online && <Wallet size={18} />}
          {paying === main ? words.paying : words.pay}
        </button>
        <button type="button" onClick={() => back('/plans')} disabled={paying !== null} data-qa="checkout-cancel" className={buttonClass('secondary', 'sm:min-w-32')}>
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
        <EmptyState icon={Receipt} title={w.receipt.notFound} body={w.receipt.notFoundBody} action={{ label: w.plans.historyTab, to: '/plans/history' }} />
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
            <p className="text-label text-fg">{__LIVE__ ? liveText[lang].ordered : w.checkout.success}</p>
            <p className="text-label text-fg-2">
              {__LIVE__ ? liveText[lang].orderedBody(page?.name ?? '') : page && info?.endsAt ? w.checkout.successBody(page.name, t.formatDate(parseDate(info.endsAt))) : ''}
            </p>
          </div>
        </div>
      )}
      <section className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
        {/* The purchase at a glance: the package's sign, what was paid, the package and its months, its state. */}
        <div className="flex flex-col items-center px-4 pb-5 pt-6 text-center">
          {pkg && <PackageIcon pkg={pkg} size={56} />}
          <p data-qa="receipt-amount" className="mt-3 text-display-sm text-fg tabular-nums">
            <bdi>{t.common.price(formatNumber(purchase.amount))}</bdi>
          </p>
          <p className="text-label text-fg-2">
            {t.packages[purchase.packageId]} · {t.common.months(purchase.months ?? pkg?.months ?? 1)}
          </p>
          <span className="mt-3">
            <StatusPill status={status} />
          </span>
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
