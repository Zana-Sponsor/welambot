import { useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, CheckBadge, RadioMark, ScreenHeader, Tabs } from '../components/ui'
import { findPackage, paidPackages, priceOf, saleOf, usePackages, type Package, type PackageId } from '../data/catalog'
import { buyPackage, paymentProvider, planInfo, selectedPage, useApp, type Purchase } from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { cx } from '../lib/cx'
import { PlanCard } from './Home'
import { PackageIncludes, PackageTag, perPeriod, WasPrice } from './packages'

/** Buy a package for the selected page, and see past purchases. */
export function PlansScreen({ tab }: { tab: 'packages' | 'history' }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate, openOverlay } = useRouterActions()
  const page = selectedPage(app)
  const { packages, status } = usePackages()
  const paid = paidPackages(packages)
  // The package chosen on the landing page (?package=pro) comes first; then a running paid plan, so
  // renewing is one tap.
  const [choice, setChoice] = useState<PackageId>(() => {
    const asked = new URLSearchParams(window.location.search).get('package')
    if (asked && asked !== 'free' && findPackage(asked)) return asked as PackageId
    const current = page?.plan?.packageId
    return current && current !== 'free' ? current : 'basic'
  })
  if (!page) return null
  const info = planInfo(app, page)
  const chosen = findPackage(choice)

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
        <div className="mt-5 flex flex-col gap-6">
          <section aria-label={t.plans.current(page.name)}>
            <PlanCard page={page} info={info} showAction={false} />
          </section>
          <section aria-labelledby="packages-title">
            <h2 id="packages-title" className="mb-3 text-title-sm text-fg">
              {t.plans.choose}
            </h2>
            {/* One list: choice mark, name and limit, price at the end. A first visit waits for the prices. */}
            {status === 'loading' && <ScreenLoader label={t.common.loading} className="border border-line bg-surface py-10" />}
            <div hidden={status === 'loading'} role="radiogroup" aria-labelledby="packages-title" className="divide-y divide-line border border-line bg-surface shadow-card">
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
                    className={cx('flex w-full items-center gap-3 px-4 py-4 text-start transition-colors duration-100', selected ? 'bg-tint' : 'hover:bg-subtle')}
                  >
                    <RadioMark selected={selected} />
                    <span className="min-w-0 flex-1">
                      <span className="flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="text-body text-fg">{t.packages[pkg.id]}</span>
                        <PackageTag pkg={pkg} t={t} />
                      </span>
                      <span className="mt-0.5 block text-caption text-fg-3">
                        {t.packages.postLimit(pkg.postLimit)} · {t.common.months(pkg.months)}
                      </span>
                    </span>
                    {/* The price over its currency, level with the name and the limit beside it. During an
                        offer: the offer price, and the old price crossed out in place of the currency. */}
                    <span className="shrink-0 text-end">
                      <span className="block text-title-sm text-fg tabular-nums">{formatNumber(priceOf(pkg))}</span>
                      {saleOf(pkg) ? (
                        <WasPrice pkg={pkg} t={t} className="mt-0.5 block text-caption" />
                      ) : (
                        <span className="mt-0.5 block text-caption text-fg-3">{perPeriod(t, pkg.months)}</span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>
            <PackageIncludes t={t} plain className="mt-6" />
            <p className="mt-3 text-caption text-fg-3">{t.packages.freeNote}</p>
            {/* On phones the buy button stays in reach while the packages scroll. */}
            <div className="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-line bg-bg px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
              <button type="button" onClick={() => openOverlay('checkout', choice)} data-qa="buy" className={buttonClass('primary', 'w-full md:w-auto md:min-w-64')}>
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
      ) : (
        <History purchases={app.purchases} />
      )}
    </div>
  )
}

function History({ purchases }: { purchases: Purchase[] }) {
  const { t } = useSettings()
  const app = useApp()
  if (purchases.length === 0) {
    return <p className="mt-5 rounded-card border border-dashed border-line-strong px-4 py-10 text-center text-label text-fg-2">{t.plans.historyEmpty}</p>
  }
  return (
    <ul data-qa="history" className="mt-5 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
      {purchases.map((purchase) => {
        const page = app.pages.find((p) => p.id === purchase.pageId)
        return (
          <li key={purchase.id} data-qa="history-row" className="flex items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="truncate text-body text-fg">
                {t.packages[purchase.packageId]} · <bdi>{page?.name ?? ''}</bdi>
              </p>
              <p className="text-caption text-fg-3">{t.formatDate(parseDate(purchase.date))}</p>
            </div>
            <div className="text-end">
              <p className="text-label text-fg tabular-nums">{t.common.price(formatNumber(purchase.amount))}</p>
              <p className="inline-flex items-center gap-1 text-caption text-accent-text">
                <CheckBadge size={12} />
                {t.plans.paid}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

const CHECKOUT_TITLE = 'checkout-title'

function CheckoutContent({ pkg, pageId, onDone }: { pkg: Package; pageId: string; onDone: () => void }) {
  const { t } = useSettings()
  const app = useApp()
  const page = app.pages.find((p) => p.id === pageId)
  const [done, setDone] = useState(false)
  const [paying, setPaying] = useState(false)
  if (!page) return null
  const info = planInfo(app, page)

  const pay = async () => {
    if (paying) return
    setPaying(true)
    await paymentProvider()
    if (buyPackage(pkg.id, page.id)) setDone(true)
    setPaying(false)
  }
  const rows: [string, string][] = [
    [t.checkout.package, t.packages[pkg.id]],
    [t.checkout.page, page.name],
    [t.checkout.duration, t.common.months(pkg.months)],
    [t.checkout.limit, formatNumber(pkg.postLimit)],
    [t.checkout.price, t.common.price(formatNumber(priceOf(pkg)))],
  ]

  return (
    <>
      <PanelHeader id={CHECKOUT_TITLE} title={done ? t.checkout.success : t.checkout.title} onClose={onDone} closeLabel={t.common.close} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {done ? (
          <div data-qa="checkout-success" role="status" className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckBadge size={40} />
            <p className="text-title-sm text-fg">{t.checkout.success}</p>
            {info.endsAt && <p className="text-label text-fg-2">{t.checkout.successBody(page.name, t.formatDate(parseDate(info.endsAt)))}</p>}
          </div>
        ) : (
          <>
            <dl className="divide-y divide-line overflow-hidden rounded-card border border-line">
              {rows.map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-4 py-3 text-label">
                  <dt className="text-fg-2">{label}</dt>
                  <dd className="min-w-0 truncate text-fg tabular-nums">
                    <bdi>{value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 rounded-control bg-subtle px-4 py-3 text-caption text-fg-2">{t.checkout.note}</p>
          </>
        )}
      </div>
      <div className="flex gap-3 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        {done ? (
          <button type="button" onClick={onDone} data-qa="checkout-done" className={buttonClass('primary', 'flex-1')}>
            {t.common.done}
          </button>
        ) : (
          <>
            <button type="button" onClick={pay} data-qa="pay" aria-busy={paying} className={buttonClass('primary', 'flex-1')}>
              {paying && <LoaderMark size={22} inverse />}
              {paying ? t.checkout.paying : t.checkout.pay}
            </button>
            <button type="button" onClick={onDone} disabled={paying} className={buttonClass('secondary')}>
              {t.common.cancel}
            </button>
          </>
        )}
      </div>
    </>
  )
}

/** Order summary and (for now) a demo payment for the selected package. */
export function CheckoutPanel() {
  const { open, param, id } = usePanel('checkout')
  const { closeOverlay } = useRouterActions()
  const app = useApp()
  const page = selectedPage(app)
  const pkg = findPackage(param)
  const valid = Boolean(pkg && !pkg.free && page)

  useEffect(() => {
    if (open && !valid) closeOverlay()
  }, [open, valid, closeOverlay])

  return (
    <Modal open={open && valid} onClose={closeOverlay} labelledBy={CHECKOUT_TITLE} qa="checkout">
      {pkg && page && <CheckoutContent key={id} pkg={pkg} pageId={page.id} onDone={closeOverlay} />}
    </Modal>
  )
}
