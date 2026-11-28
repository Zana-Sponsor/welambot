import { useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, CheckBadge, Pill, RadioMark, ScreenHeader, Tabs } from '../components/ui'
import { findPackage, PAID_PACKAGES, packageSaving, type Package, type PackageId } from '../data/catalog'
import { buyPackage, planInfo, selectedPage, useApp, type Purchase } from '../data/store'
import { formatNumber, parseDate, type Messages } from '../i18n'
import { cx } from '../lib/cx'
import { PlanCard } from './Home'

/** What every package has, listed once under the cards instead of repeated on each. */
export function PackageIncludes({ t, className }: { t: Messages; className?: string }) {
  return (
    <div className={cx('rounded-card border border-line bg-surface p-5 shadow-card lg:p-6', className)}>
      <p className="text-title-sm text-fg">{t.packages.includes}</p>
      <ul className="mt-4 grid gap-x-8 gap-y-3 text-label text-fg-2 sm:grid-cols-2">
        {t.packages.features.map((feature) => (
          <li key={feature} className="flex items-start gap-3">
            <CheckBadge size={20} className="mt-px" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A large price with the currency and the period beside it in small type. */
export function PackagePrice({ pkg, t, large = false, className }: { pkg: Package; t: Messages; large?: boolean; className?: string }) {
  return (
    <p className={cx('flex flex-wrap items-baseline gap-x-1.5', className)}>
      <span className={cx('text-fg tabular-nums', large ? 'text-display' : 'text-display-sm')}>{pkg.free ? t.common.free : formatNumber(pkg.price)}</span>
      {!pkg.free && <span className="text-label text-fg-2">{t.common.currency}</span>}
      <span className="text-label text-fg-3">{pkg.free ? t.common.months(pkg.months) : t.plans.perMonths(pkg.months)}</span>
    </p>
  )
}

/** "Recommended" on the highlighted package; on longer packages, what they save. */
export function PackageTag({ pkg, t }: { pkg: Package; t: Messages }) {
  if (pkg.recommended) return <Pill tone="accent">{t.packages.recommended}</Pill>
  const saving = packageSaving(pkg)
  if (saving > 0) return <Pill tone="tint">{t.packages.save(t.common.price(formatNumber(saving)))}</Pill>
  return null
}

/** The one thing that differs between packages: how many posts reply at once. */
export function PackageLimit({ pkg, t, className }: { pkg: Package; t: Messages; className?: string }) {
  return (
    <p className={cx('flex items-center gap-2.5 text-label text-fg', className)}>
      <CheckBadge size={20} />
      {t.packages.postLimit(pkg.postLimit)}
    </p>
  )
}

/** Facebook and Instagram: the official marks when their files are added, the names always. */
export function PlatformLine({ t, className }: { t: Messages; className?: string }) {
  return (
    <p className={cx('flex items-center gap-2.5 text-label text-fg-2', className)}>
      <span className="inline-flex shrink-0 items-center gap-1.5 empty:hidden">
        <BrandMark brand="facebook" size={20} />
        <BrandMark brand="instagram" size={20} />
      </span>
      {t.packages.worksOn}
    </p>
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
                    className={cx(
                      'flex flex-col rounded-card border-2 p-4 text-start transition-colors duration-100',
                      selected ? 'border-accent bg-tint' : 'border-line bg-surface shadow-card hover:border-line-strong',
                    )}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="text-title-sm text-fg">{t.packages[pkg.id]}</span>
                        <PackageTag pkg={pkg} t={t} />
                      </span>
                      <RadioMark selected={selected} />
                    </span>
                    <PackagePrice pkg={pkg} t={t} className="mt-3" />
                    <PackageLimit pkg={pkg} t={t} className="mt-3" />
                  </button>
                )
              })}
            </div>
            <PackageIncludes t={t} className="mt-5" />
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
    return <p className="mt-5 rounded-card border border-dashed border-line-strong px-4 py-10 text-center text-label text-fg-2">{t.plans.historyEmpty}</p>
  }
  return (
    <ul data-qa="history" className="mt-5 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
      {purchases.map((purchase) => {
        const page = app.pages.find((p) => p.id === purchase.pageId)
        return (
          <li key={purchase.id} data-qa="history-row" className="flex items-center gap-3 px-4 py-3">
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
