import { useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Clock, Info } from '../components/icons'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, CARD_PRESS, CheckBadge, RadioMark, ScreenHeader, Tabs } from '../components/ui'
import { findPackage, paidPackages, priceOf, saleOf, usePackages, type Package, type PackageId } from '../data/catalog'
import { canBuyFor, pendingOrder, placeOrder, planInfo, selectedPage, useApp, type Page, type PlanInfo, type Purchase } from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { liveText } from '../i18n/live'
import { plansText } from '../i18n/plans'
import { PendingOrder } from './LiveBits'
import { cx } from '../lib/cx'
import { PlanCard } from './Home'
import { PackageIcon, PackageIncludes, PackageTag, perPeriod, WasPrice } from './packages'

/**
 * Plans for the selected page. While its plan runs: the plan and a short note, nothing to buy (a new
 * package is chosen once it ends). Without a running plan: the packages as a list to choose from, and right
 * under it the one button that opens the order summary. Nothing on this screen stays pinned while the page
 * scrolls: everything moves together, in one flow.
 */
export function PlansScreen({ tab }: { tab: 'packages' | 'history' }) {
  const { lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  const { navigate } = useRouterActions()
  const page = selectedPage(app)
  if (!page) return null
  const info = planInfo(app, page)
  // Live: an order waiting for its payment holds the page, like a running plan.
  const waiting = __LIVE__ ? pendingOrder(app, page.id) : undefined

  return (
    <div data-qa="plans-screen">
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
        <History purchases={app.purchases} />
      )}
      {/* The checkout lives with Plans (the only place that opens it), in the same download. */}
      <CheckoutPanel />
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
      <div data-qa="plans-running" role="note" className="flex items-start gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
        <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-tint">
          <Clock size={20} className="text-icon" />
        </span>
        <div className="min-w-0">
          <p className="text-body text-fg">{w.plans.runningTitle}</p>
          <p className="mt-0.5 text-label text-fg-2">{info.endsAt ? w.plans.runningBody(t.formatDate(parseDate(info.endsAt))) : ''}</p>
        </div>
      </div>
    </div>
  )
}

/** A package as one choice in the list: the radio, its badge, name and limits, and its price. */
function PackageOption({ pkg, selected, onSelect }: { pkg: Package; selected: boolean; onSelect: () => void }) {
  const { t } = useSettings()
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-qa="package-option"
      data-package={pkg.id}
      onClick={onSelect}
      className={cx(
        'flex w-full items-center gap-3 rounded-card border bg-surface p-3.5 text-start sm:p-4',
        CARD_PRESS,
        // The chosen one: a 2px blue frame (1px border + 1px ring inside), so nothing shifts when it moves.
        selected ? 'border-accent ring-1 ring-inset ring-accent' : 'border-line shadow-card hover:border-line-strong active:bg-subtle',
      )}
    >
      <RadioMark selected={selected} />
      <PackageIcon pkg={pkg} size={40} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-body text-fg">{t.packages[pkg.id]}</span>
          <PackageTag pkg={pkg} t={t} />
        </span>
        <span className="mt-0.5 block text-caption text-fg-3">
          {t.packages.postLimit(pkg.postLimit)} · {t.common.months(pkg.months)}
        </span>
      </span>
      {/* The price over its period. During an offer: the offer price, the old one crossed out below. */}
      <span className="shrink-0 text-end">
        <span className="block text-title-sm text-fg tabular-nums">{formatNumber(priceOf(pkg))}</span>
        {saleOf(pkg) ? <WasPrice pkg={pkg} t={t} className="block text-caption" /> : <span className="block text-caption text-fg-3">{perPeriod(t, pkg.months)}</span>}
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
  const { openOverlay } = useRouterActions()
  const { packages, status } = usePackages()
  const paid = paidPackages(packages)
  // The package chosen on the landing page (?package=pro) comes first; then the recommended one.
  const [choice, setChoice] = useState<PackageId>(() => {
    const asked = new URLSearchParams(window.location.search).get('package')
    if (asked && asked !== 'free' && findPackage(asked)) return asked as PackageId
    return paid.find((p) => p.recommended)?.id ?? 'basic'
  })
  const chosen = findPackage(choice)

  return (
    <div className="mt-5 flex flex-col gap-6">
      <section aria-label={w.plans.current(page.name)}>
        <PlanCard page={page} info={info} showAction={false} />
      </section>
      <section aria-labelledby="packages-title">
        <h2 id="packages-title" className="mb-3 text-title-sm text-fg">
          {w.plans.choose}
        </h2>
        {/* A first visit waits for the prices. */}
        {status === 'loading' && <ScreenLoader label={t.common.loading} className="rounded-card border border-line bg-surface py-10" />}
        <div hidden={status === 'loading'} role="radiogroup" aria-labelledby="packages-title" className="flex flex-col gap-2.5">
          {paid.map((pkg) => (
            <PackageOption key={pkg.id} pkg={pkg} selected={pkg.id === choice} onSelect={() => setChoice(pkg.id)} />
          ))}
        </div>
        {/* In the flow, right under the choice: it scrolls with the list, never pinned over it. */}
        <button
          type="button"
          hidden={status === 'loading'}
          onClick={() => openOverlay('checkout', choice)}
          data-qa="buy"
          className={buttonClass('primary', 'mt-4 h-12 w-full text-body sm:w-auto sm:min-w-72')}
        >
          {w.plans.next}
          {chosen && (
            <span className="tabular-nums">
              · <bdi>{t.common.price(formatNumber(priceOf(chosen)))}</bdi>
            </span>
          )}
        </button>
      </section>
      <div>
        <PackageIncludes t={t} />
        <p className="mt-3 text-caption text-fg-3">{t.packages.freeNote}</p>
      </div>
    </div>
  )
}

function History({ purchases }: { purchases: Purchase[] }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  if (purchases.length === 0) {
    return <p className="mt-5 rounded-card border border-dashed border-line-strong bg-surface px-4 py-10 text-center text-label text-fg-2">{w.plans.historyEmpty}</p>
  }
  return (
    <ul data-qa="history" className="mt-5 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
      {purchases.map((purchase) => {
        const page = app.pages.find((p) => p.id === purchase.pageId)
        const pkg = findPackage(purchase.packageId)
        return (
          <li key={purchase.id} data-qa="history-row" className="flex items-center gap-3 p-4">
            {pkg && <PackageIcon pkg={pkg} size={40} />}
            <div className="min-w-0 flex-1">
              <p className="break-words text-body text-fg">
                {t.packages[purchase.packageId]} · <bdi>{page?.name ?? ''}</bdi>
              </p>
              <p className="text-caption text-fg-3">{t.formatDate(parseDate(purchase.date))}</p>
            </div>
            <div className="text-end">
              <p className="text-label text-fg tabular-nums">{t.common.price(formatNumber(purchase.amount))}</p>
              {__LIVE__ && purchase.status && purchase.status !== 'paid' ? (
                <LiveStatus status={purchase.status} />
              ) : (
                <p className="inline-flex items-center gap-1 text-caption text-accent-text">
                  <CheckBadge size={12} />
                  {w.plans.paid}
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Live: an order still waiting for its payment, or paid back. */
function LiveStatus({ status }: { status: 'pending' | 'refunded' }) {
  const { lang } = useSettings()
  const l = liveText[lang]
  return (
    <p data-qa="order-status" className={cx('inline-flex items-center gap-1 text-caption', status === 'pending' ? 'text-warn' : 'text-fg-3')}>
      {status === 'pending' && <Clock size={12} />}
      {status === 'pending' ? l.pending : l.refunded}
    </p>
  )
}

const CHECKOUT_TITLE = 'checkout-title'

function CheckoutContent({ pkg, pageId, onDone }: { pkg: Package; pageId: string; onDone: () => void }) {
  const { t, lang } = useSettings()
  const w = plansText[lang]
  const app = useApp()
  const page = app.pages.find((p) => p.id === pageId)
  const [done, setDone] = useState(false)
  const [paying, setPaying] = useState(false)
  if (!page) return null
  const info = planInfo(app, page)
  // Live, this sends an order that Welambot activates once paid; the demo pays at once.
  const words = __LIVE__
    ? (() => {
        const l = liveText[lang]
        return { note: l.checkoutNote, pay: l.order, paying: l.ordering, success: l.ordered, body: l.orderedBody(page.name) }
      })()
    : {
        note: w.checkout.note,
        pay: w.checkout.pay,
        paying: w.checkout.paying,
        success: w.checkout.success,
        body: info.endsAt ? w.checkout.successBody(page.name, t.formatDate(parseDate(info.endsAt))) : '',
      }

  const pay = async () => {
    if (paying) return
    setPaying(true)
    if (await placeOrder(pkg.id, page.id)) setDone(true)
    setPaying(false)
  }
  const rows: [string, string][] = [
    [w.checkout.page, page.name],
    [w.checkout.duration, t.common.months(pkg.months)],
    [w.checkout.limit, formatNumber(pkg.postLimit)],
  ]

  return (
    <>
      <PanelHeader id={CHECKOUT_TITLE} title={done ? words.success : w.checkout.title} onClose={onDone} closeLabel={t.common.close} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
        {done ? (
          <div data-qa="checkout-success" role="status" className="flex flex-col items-center gap-3 py-8 text-center">
            <CheckBadge size={56} className="animate-pop" />
            <p className="text-title text-fg">{words.success}</p>
            {words.body && <p className="max-w-[360px] text-label text-fg-2">{words.body}</p>}
          </div>
        ) : (
          <>
            {/* What is ordered: the package; its details and the total below. */}
            <div className="flex items-center gap-3">
              <PackageIcon pkg={pkg} size={48} />
              <p className="min-w-0 flex-1 text-title-sm text-fg">
                <span className="sr-only">{w.checkout.package}: </span>
                {t.packages[pkg.id]}
              </p>
              <PackageTag pkg={pkg} t={t} />
            </div>
            <dl className="mt-4 overflow-hidden rounded-card border border-line">
              {rows.map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 text-label">
                  <dt className="text-fg-2">{label}</dt>
                  <dd className="min-w-0 break-words text-end text-fg tabular-nums">
                    <bdi>{value}</bdi>
                  </dd>
                </div>
              ))}
              <div data-qa="checkout-total" className="flex items-center justify-between gap-3 bg-subtle px-4 py-3.5">
                <dt className="text-body text-fg">{w.checkout.price}</dt>
                <dd className="text-end">
                  <span className="block text-title text-fg tabular-nums">
                    <bdi>{t.common.price(formatNumber(priceOf(pkg)))}</bdi>
                  </span>
                  <WasPrice pkg={pkg} t={t} className="block text-caption" />
                </dd>
              </div>
            </dl>
            <p className="mt-3 flex items-start gap-2.5 text-caption text-fg-2">
              <Info size={16} className="mt-px shrink-0 text-icon" />
              <span>{words.note}</span>
            </p>
          </>
        )}
      </div>
      <div className="flex gap-3 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))] sm:px-5">
        {done ? (
          <button type="button" onClick={onDone} data-qa="checkout-done" className={buttonClass('primary', 'h-12 flex-1 text-body')}>
            {t.common.done}
          </button>
        ) : (
          <>
            <button type="button" onClick={pay} data-qa="pay" aria-busy={paying} className={buttonClass('primary', 'h-12 flex-1 text-body')}>
              {paying && <LoaderMark size={22} inverse />}
              {paying ? words.paying : words.pay}
            </button>
            <button type="button" onClick={onDone} disabled={paying} data-qa="checkout-cancel" className={buttonClass('secondary', 'h-12 min-w-24')}>
              {t.common.cancel}
            </button>
          </>
        )}
      </div>
    </>
  )
}

/** Order summary and (for now) a demo payment for the chosen package; only for a page without a running plan. */
export function CheckoutPanel() {
  const { open, param, id } = usePanel('checkout')
  const { closeOverlay } = useRouterActions()
  const app = useApp()
  const page = selectedPage(app)
  const pkg = findPackage(param)
  // Once open, the panel stays for the success screen even though the page now has a running plan.
  const [startedFor, setStartedFor] = useState<string | null>(null)
  const allowed = Boolean(page && ((canBuyFor(page) && !(__LIVE__ && pendingOrder(app, page.id))) || startedFor === id))
  const valid = Boolean(pkg && !pkg.free && page && allowed)

  useEffect(() => {
    if (open && valid && startedFor !== id) setStartedFor(id)
  }, [open, valid, startedFor, id])

  useEffect(() => {
    if (open && !valid) closeOverlay()
  }, [open, valid, closeOverlay])

  return (
    <Modal open={open && valid} onClose={closeOverlay} labelledBy={CHECKOUT_TITLE} qa="checkout">
      {pkg && page && <CheckoutContent key={id} pkg={pkg} pageId={page.id} onDone={closeOverlay} />}
    </Modal>
  )
}
