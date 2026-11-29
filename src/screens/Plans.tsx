import { useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Clock } from '../components/icons'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, CheckBadge, PRESS, ScreenHeader, Tabs } from '../components/ui'
import { findPackage, paidPackages, priceOf, saleOf, usePackages, type Package, type PackageId } from '../data/catalog'
import { canBuyFor, pendingOrder, placeOrder, planInfo, selectedPage, useApp, type Page, type PlanInfo, type Purchase } from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { liveText } from '../i18n/live'
import { PendingOrder } from './LiveBits'
import { cx } from '../lib/cx'
import { PlanCard } from './Home'
import { PackageIcon, PackageIncludes, PackageTag, perPeriod, WasPrice } from './packages'

/**
 * Plans for the selected page. While its plan runs: the plan and a short note, nothing to buy (a new
 * package is chosen once it ends). Without a running plan: the packages as cards, one chosen, and the one
 * button that opens the checkout.
 */
export function PlansScreen({ tab }: { tab: 'packages' | 'history' }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate } = useRouterActions()
  const page = selectedPage(app)
  if (!page) return null
  const info = planInfo(app, page)
  // Live: an order waiting for its payment holds the page, like a running plan.
  const waiting = __LIVE__ ? pendingOrder(app, page.id) : undefined

  return (
    <div data-qa="plans-screen">
      <ScreenHeader title={t.plans.title} />
      <Tabs
        value={tab}
        onChange={(value) => navigate(value === 'packages' ? '/plans' : '/plans/history', { replace: true })}
        label={t.plans.title}
        qa="plans-tabs"
        options={[
          { value: 'packages', label: t.plans.packagesTab },
          { value: 'history', label: t.plans.historyTab },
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
  const { t } = useSettings()
  return (
    <div className="mt-5 flex flex-col gap-4">
      <section aria-label={t.plans.current(page.name)}>
        <PlanCard page={page} info={info} showAction={false} />
      </section>
      <div data-qa="plans-running" role="note" className="flex items-start gap-3.5 rounded-card border border-line bg-surface p-4 shadow-card">
        <span aria-hidden="true" className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-tint">
          <Clock size={20} className="text-icon" />
        </span>
        <div className="min-w-0">
          <p className="text-body text-fg">{t.plans.runningTitle}</p>
          <p className="mt-0.5 text-label text-fg-2">{info.endsAt ? t.plans.runningBody(t.formatDate(parseDate(info.endsAt))) : ''}</p>
        </div>
      </div>
    </div>
  )
}

/** No plan running: the packages as cards, the chosen one ringed in blue, and the button that buys it. */
function ChoosePackage({ page, info }: { page: Page; info: PlanInfo }) {
  const { t } = useSettings()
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
      <section aria-label={t.plans.current(page.name)}>
        <PlanCard page={page} info={info} showAction={false} />
      </section>
      <section aria-labelledby="packages-title">
        <h2 id="packages-title" className="mb-3 text-title-sm text-fg">
          {t.plans.choose}
        </h2>
        {/* A first visit waits for the prices. */}
        {status === 'loading' && <ScreenLoader label={t.common.loading} className="rounded-card border border-line bg-surface py-10" />}
        <div hidden={status === 'loading'} role="radiogroup" aria-labelledby="packages-title" className="flex flex-col gap-3">
          {paid.map((pkg) => {
            const selected = pkg.id === choice
            return (
              <button
                key={pkg.id}
                type="button"
                role="radio"
                aria-checked={selected}
                data-qa="package-option"
                data-package={pkg.id}
                onClick={() => setChoice(pkg.id)}
                className={cx(
                  'flex w-full items-center gap-3 rounded-card border bg-surface p-4 text-start shadow-card',
                  PRESS,
                  selected ? 'border-accent ring-1 ring-inset ring-accent' : 'border-line hover:border-line-strong',
                )}
              >
                {/* The badge, with the blue ✓ on its corner when chosen. */}
                <span className="relative shrink-0">
                  <PackageIcon pkg={pkg} size={44} />
                  {selected && <CheckBadge size={20} qa="selected" className="absolute -end-1.5 -top-1.5 ring-2 ring-surface" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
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
                  {saleOf(pkg) ? <WasPrice pkg={pkg} t={t} className="mt-0.5 block text-caption" /> : <span className="mt-0.5 block text-caption text-fg-3">{perPeriod(t, pkg.months)}</span>}
                </span>
              </button>
            )
          })}
        </div>
        <PackageIncludes t={t} className="mt-5" />
        <p className="mt-3 text-caption text-fg-3">{t.packages.freeNote}</p>
        {/* On phones the button stays in reach while the packages scroll. */}
        <div className="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-line bg-canvas px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
          <button type="button" onClick={() => openOverlay('checkout', choice)} data-qa="buy" className={buttonClass('primary', 'h-12 w-full text-body md:w-auto md:min-w-72')}>
            <bdi>{t.plans.buyFor(page.name)}</bdi>
            {chosen && (
              <span className="tabular-nums">
                · <bdi>{t.common.price(formatNumber(priceOf(chosen)))}</bdi>
              </span>
            )}
          </button>
        </div>
      </section>
    </div>
  )
}

function History({ purchases }: { purchases: Purchase[] }) {
  const { t } = useSettings()
  const app = useApp()
  if (purchases.length === 0) {
    return <p className="mt-5 rounded-card border border-dashed border-line-strong bg-surface px-4 py-10 text-center text-label text-fg-2">{t.plans.historyEmpty}</p>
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
                  {t.plans.paid}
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
        note: t.checkout.note,
        pay: t.checkout.pay,
        paying: t.checkout.paying,
        success: t.checkout.success,
        body: info.endsAt ? t.checkout.successBody(page.name, t.formatDate(parseDate(info.endsAt))) : '',
      }

  const pay = async () => {
    if (paying) return
    setPaying(true)
    if (await placeOrder(pkg.id, page.id)) setDone(true)
    setPaying(false)
  }
  const rows: [string, string][] = [
    [t.checkout.page, page.name],
    [t.checkout.duration, t.common.months(pkg.months)],
    [t.checkout.limit, formatNumber(pkg.postLimit)],
  ]

  return (
    <>
      <PanelHeader id={CHECKOUT_TITLE} title={done ? words.success : t.checkout.title} onClose={onDone} closeLabel={t.common.close} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {done ? (
          <div data-qa="checkout-success" role="status" className="flex flex-col items-center gap-3 py-8 text-center">
            <CheckBadge size={56} className="animate-pop" />
            <p className="text-title text-fg">{words.success}</p>
            {words.body && <p className="max-w-[360px] text-label text-fg-2">{words.body}</p>}
          </div>
        ) : (
          <>
            {/* The package as one line: its badge, its name, and the price to pay. */}
            <div className="flex items-center gap-3 rounded-card bg-tint p-4">
              <PackageIcon pkg={pkg} size={44} />
              <p className="min-w-0 flex-1 text-body text-fg">
                <span className="sr-only">{t.checkout.package}: </span>
                {t.packages[pkg.id]}
              </p>
              <p className="shrink-0 text-title text-fg tabular-nums">
                <span className="sr-only">{t.checkout.price}: </span>
                <bdi>{t.common.price(formatNumber(priceOf(pkg)))}</bdi>
              </p>
            </div>
            <dl className="mt-3 divide-y divide-line overflow-hidden rounded-card border border-line">
              {rows.map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-4 py-3 text-label">
                  <dt className="text-fg-2">{label}</dt>
                  <dd className="min-w-0 break-words text-end text-fg tabular-nums">
                    <bdi>{value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 rounded-control bg-subtle px-4 py-3 text-caption text-fg-2">{words.note}</p>
          </>
        )}
      </div>
      <div className="flex gap-3 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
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
            <button type="button" onClick={onDone} disabled={paying} className={buttonClass('secondary', 'h-12')}>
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
