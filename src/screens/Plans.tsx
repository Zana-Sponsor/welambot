import { useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, CheckBadge, ScreenHeader, Tabs } from '../components/ui'
import { findPackage, PAID_PACKAGES, type Package, type PackageId } from '../data/catalog'
import { buyPackage, planInfo, selectedPage, useApp, type Purchase } from '../data/store'
import { formatNumber, parseDate, type Messages } from '../i18n'
import { cx } from '../lib/cx'
import { PlanCard } from './Home'

/** What every package has, listed once under the cards instead of repeated on each. */
export function PackageIncludes({ t, className }: { t: Messages; className?: string }) {
  return (
    <div className={className}>
      <p className="text-label text-fg">{t.packages.includes}</p>
      <ul className="mt-3 grid gap-x-6 gap-y-2 text-label text-fg-2 sm:grid-cols-2">
        {t.packages.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2">
            <CheckBadge size={16} className="mt-[3px]" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Price, period and the one thing that differs between packages: how many posts reply at once. */
export function PackageSummary({ pkg, t }: { pkg: Package; t: Messages }) {
  return (
    <>
      <span className="block text-display-sm text-fg tabular-nums">
        {pkg.free ? t.common.free : t.common.price(formatNumber(pkg.price))}
        <span className="ms-1.5 text-label text-fg-3">{pkg.free ? t.common.months(pkg.months) : t.plans.perMonths(pkg.months)}</span>
      </span>
      <span className="mt-3 flex items-center gap-2 text-label text-fg">
        <CheckBadge size={16} />
        {t.packages.postLimit(pkg.postLimit)}
      </span>
    </>
  )
}

/** Buy a package for the selected page, and see past purchases. */
export function PlansScreen({ tab }: { tab: 'packages' | 'history' }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate, openOverlay } = useRouterActions()
  const page = selectedPage(app)
  // A running paid plan is preselected, so renewing is one tap.
  const [choice, setChoice] = useState<PackageId>(() => {
    const current = page?.plan?.packageId
    return current && current !== 'free' ? current : 'basic'
  })
  if (!page) return null
  const info = planInfo(app, page)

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
            <div role="radiogroup" aria-labelledby="packages-title" className="grid gap-3 md:grid-cols-3">
              {PAID_PACKAGES.map((pkg) => {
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
                    className={cx('flex flex-col border p-4 text-start transition-colors duration-100', selected ? 'border-accent bg-tint' : 'border-line bg-surface hover:bg-subtle')}
                  >
                    <span className="mb-2 flex items-start justify-between gap-3">
                      <span className="text-title-sm text-fg">{t.packages[pkg.id]}</span>
                      {selected ? <CheckBadge size={20} qa="selected" /> : <span aria-hidden="true" className="size-5 shrink-0 border border-line-strong" />}
                    </span>
                    <PackageSummary pkg={pkg} t={t} />
                  </button>
                )
              })}
            </div>
            <PackageIncludes t={t} className="mt-5 border border-line bg-surface p-4" />
            <p className="mt-3 text-caption text-fg-3">{t.packages.freeNote}</p>
            {/* On phones the buy button stays in reach while the packages scroll. */}
            <div className="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-line bg-bg px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
              <button type="button" onClick={() => openOverlay('checkout', choice)} data-qa="buy" className={buttonClass('primary', 'w-full md:w-auto md:min-w-64')}>
                <bdi>{t.plans.buyFor(page.name)}</bdi>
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
    return <p className="mt-5 border border-dashed border-line-strong px-4 py-10 text-center text-label text-fg-2">{t.plans.historyEmpty}</p>
  }
  return (
    <ul data-qa="history" className="mt-5 border-x border-t border-line">
      {purchases.map((purchase) => {
        const page = app.pages.find((p) => p.id === purchase.pageId)
        return (
          <li key={purchase.id} data-qa="history-row" className="flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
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
  if (!page) return null
  const info = planInfo(app, page)

  const pay = () => {
    if (buyPackage(pkg.id, page.id)) setDone(true)
  }
  const rows: [string, string][] = [
    [t.checkout.package, t.packages[pkg.id]],
    [t.checkout.page, page.name],
    [t.checkout.duration, t.common.months(pkg.months)],
    [t.checkout.limit, formatNumber(pkg.postLimit)],
    [t.checkout.price, t.common.price(formatNumber(pkg.price))],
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
            <dl className="border-x border-t border-line">
              {rows.map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 text-label">
                  <dt className="text-fg-2">{label}</dt>
                  <dd className="min-w-0 truncate text-fg tabular-nums">
                    <bdi>{value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 bg-subtle px-4 py-3 text-caption text-fg-2">{t.checkout.note}</p>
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
            <button type="button" onClick={pay} data-qa="pay" className={buttonClass('primary', 'flex-1')}>
              {t.checkout.pay}
            </button>
            <button type="button" onClick={onDone} className={buttonClass('secondary')}>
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
