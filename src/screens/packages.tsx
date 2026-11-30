import type { ReactNode } from 'react'
import { Pill } from '../components/ui'
import { isUnlimited, lowestPriceId, packageSaving, perMonthOf, saleOf, type Package, type PackageId } from '../data/catalog'
import { formatNumber, type Messages } from '../i18n'
import { cx } from '../lib/cx'

/*
 * How a package looks, shared by the landing page, Plans and the price panel's preview, so a price or an
 * offer set in the panel shows the same everywhere.
 */

/*
 * Each package's badge, the way the world's apps mark their plans: a gift for the free month, a star for one
 * month, a crown for two, a diamond for three (the best value); the old Pro keeps its crown. Solid glyphs from
 * Font Awesome Free (CC BY 4.0, https://fontawesome.com/license/free; see THIRD_PARTY_NOTICES.md).
 */
const CROWN = {
  name: 'crown',
  viewBox: '0 0 576 512',
  d: 'M313 87.2c9.2-7.3 15-18.6 15-31.2 0-22.1-17.9-40-40-40s-40 17.9-40 40c0 12.6 5.9 23.9 15 31.2L194.6 194.8c-10 15.7-31.3 19.6-46.2 8.4L88.9 158.7c4.5-6.4 7.1-14.3 7.1-22.7 0-22.1-17.9-40-40-40s-40 17.9-40 40c0 21.8 17.5 39.6 39.2 40L87.8 393.5c4.7 31.3 31.6 54.5 63.3 54.5l273.8 0c31.7 0 58.6-23.2 63.3-54.5L520.8 176c21.7-.4 39.2-18.2 39.2-40 0-22.1-17.9-40-40-40s-40 17.9-40 40c0 8.4 2.6 16.3 7.1 22.7l-59.4 44.6c-14.9 11.2-36.2 7.3-46.2-8.4L313 87.2z',
}
const BADGES: Record<PackageId, { name: string; viewBox: string; d: string }> = {
  free: { name: 'gift', viewBox: '0 0 512 512', d: 'M321.5 68.8C329.1 55.9 342.9 48 357.8 48l2.2 0c22.1 0 40 17.9 40 40s-17.9 40-40 40l-73.3 0 34.8-59.2zm-131 0l34.8 59.2-73.3 0c-22.1 0-40-17.9-40-40s17.9-40 40-40l2.2 0c14.9 0 28.8 7.9 36.3 20.8zm89.6-24.3l-24.1 41-24.1-41C215.7 16.9 186.1 0 154.2 0L152 0c-48.6 0-88 39.4-88 88 0 14.4 3.5 28 9.6 40L32 128c-17.7 0-32 14.3-32 32l0 32c0 17.7 14.3 32 32 32l448 0c17.7 0 32-14.3 32-32l0-32c0-17.7-14.3-32-32-32l-41.6 0c6.1-12 9.6-25.6 9.6-40 0-48.6-39.4-88-88-88l-2.2 0c-31.9 0-61.5 16.9-77.7 44.4zM480 272l-200 0 0 208 136 0c35.3 0 64-28.7 64-64l0-144zm-248 0l-200 0 0 144c0 35.3 28.7 64 64 64l136 0 0-208z' },
  basic: { name: 'star', viewBox: '0 0 576 512', d: 'M309.5-18.9c-4.1-8-12.4-13.1-21.4-13.1s-17.3 5.1-21.4 13.1L193.1 125.3 33.2 150.7c-8.9 1.4-16.3 7.7-19.1 16.3s-.5 18 5.8 24.4l114.4 114.5-25.2 159.9c-1.4 8.9 2.3 17.9 9.6 23.2s16.9 6.1 25 2L288.1 417.6 432.4 491c8 4.1 17.7 3.3 25-2s11-14.2 9.6-23.2L441.7 305.9 556.1 191.4c6.4-6.4 8.6-15.8 5.8-24.4s-10.1-14.9-19.1-16.3L383 125.3 309.5-18.9z' },
  pro: CROWN,
  pro2: CROWN,
  pro3: { name: 'gem', viewBox: '0 0 512 512', d: 'M116.7 33.8c4.5-6.1 11.7-9.8 19.3-9.8l240 0c7.6 0 14.8 3.6 19.3 9.8l112 152c6.8 9.2 6.1 21.9-1.5 30.4l-232 256c-4.5 5-11 7.9-17.8 7.9s-13.2-2.9-17.8-7.9l-232-256c-7.7-8.5-8.3-21.2-1.5-30.4l112-152zm38.5 39.8c-3.3 2.5-4.2 7-2.1 10.5L210.5 179.8 63.3 192c-4.1 .3-7.3 3.8-7.3 8s3.2 7.6 7.3 8l192 16c.4 0 .9 0 1.3 0l192-16c4.1-.3 7.3-3.8 7.3-8s-3.2-7.6-7.3-8l-147.2-12.3 57.4-95.6c2.1-3.5 1.2-8.1-2.1-10.5s-7.9-2-10.7 1L256 172.2 165.9 74.6c-2.8-3-7.4-3.4-10.7-1z' },
}

/** The package's badge in a rounded square tile (`size` px, 48 by default); solid blue on the recommended package. */
export function PackageIcon({ pkg, className, size = 48 }: { pkg: Package; className?: string; size?: number }) {
  const badge = BADGES[pkg.id]
  const glyph = size >= 48 ? 22 : 18
  return (
    <span
      aria-hidden="true"
      data-qa="package-icon"
      style={{ width: size, height: size }}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-control',
        pkg.recommended ? 'bg-accent text-on-accent' : 'bg-tint text-accent dark:text-icon',
        className,
      )}
    >
      <svg data-icon={badge.name} data-style="solid" width={glyph} height={glyph} viewBox={badge.viewBox} fill="currentColor" aria-hidden="true">
        <path d={badge.d} />
      </svg>
    </span>
  )
}

/** A list with a small blue dot before each line, the dot level with the line's middle. */
export function DotList({ items, className, strongFirst = false }: { items: string[]; className?: string; strongFirst?: boolean }) {
  return (
    <ul className={cx('text-label', className)}>
      {items.map((text, index) => (
        <li key={text} className={cx('flex items-start gap-2.5', strongFirst && index === 0 ? 'text-fg' : 'text-fg-2')}>
          {/* A 6px dot level with the middle of the words' ink, as the eye reads a line (measured on a 2.75x phone):
              English's and Arabic's ink is centred on the 22px line; Kurdish carries more ink above the middle
              (tall letters, the marks over them), so its dot rises 1px: within half a pixel of the ink's middle
              on the landing page's lists, words and numbers alike. */}
          <span aria-hidden="true" data-qa="bullet" data-round="" className="mt-2 size-1.5 shrink-0 rounded-pill bg-accent dark:bg-icon [&:lang(ckb)]:mt-[7px]" />
          <span>{text}</span>
        </li>
      ))}
    </ul>
  )
}

/** How many posts a package lets reply at once: "Unlimited posts and reels", or "10 active posts at a time". */
export function limitText(t: Messages, postLimit: number): string {
  return isUnlimited(postLimit) ? t.packages.unlimited : t.packages.postLimit(postLimit)
}

/** The same as a value beside its label (an order's summary, the panel): "Unlimited", or "150". */
export function limitValue(t: Messages, postLimit: number): string {
  return isUnlimited(postLimit) ? t.packages.unlimitedShort : formatNumber(postLimit)
}

/**
 * What is a package's own: how many posts reply at once, and for how long. What every package has is listed
 * once, under the cards (PackageIncludes), so the cards stay short and alike.
 */
export function PackageFeatures({ pkg, t, className }: { pkg: Package; t: Messages; className?: string }) {
  return (
    <div data-qa="package-features" className={className}>
      <DotList strongFirst items={[limitText(t, pkg.postLimit), lengthOf(t, pkg)]} className="mx-auto flex w-fit max-w-full flex-col gap-3" />
    </div>
  )
}

/** A package's length: the free plan's days (set by an admin), the others' months. */
export function lengthOf(t: Messages, pkg: Package): string {
  return pkg.free ? t.plan.days(pkg.days ?? pkg.months * 30) : t.common.months(pkg.months)
}

/** 'special': the package of a special offer an admin sent the page (Plans and its order summary only). */
export type BadgeKind = 'best' | 'lowest' | 'special'

/**
 * The badge a package wears, as the world's apps mark their plans: the recommended package is the best
 * package; the one with the lowest price for what it gives is marked as such (when it is another one).
 */
export function badgeOf(pkg: Package, packages: readonly Package[]): BadgeKind | null {
  if (pkg.free) return null
  if (pkg.recommended) return 'best'
  return lowestPriceId(packages) === pkg.id ? 'lowest' : null
}

/** "Best package" or "Special offer" (solid), or "Lowest price" (tinted). `sm`: in a line of text (24px); otherwise 28px. */
export function PackageBadge({ kind, t, small = false, className }: { kind: BadgeKind; t: Messages; small?: boolean; className?: string }) {
  return (
    <span
      data-qa="package-badge"
      data-badge={kind}
      className={cx(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded-pill text-caption',
        small ? 'h-6 px-2.5' : 'h-7 px-3',
        kind === 'lowest' ? 'bg-tint text-accent-text' : 'bg-accent text-on-accent',
        className,
      )}
    >
      {kind === 'best' ? t.packages.best : kind === 'special' ? t.packages.special : t.packages.lowest}
    </span>
  )
}

/** What every package has, listed once under the package choice. `plain`: no box. */
/** Under the landing's four cards (columns=4) the shared features sit on one row from lg, spread across the card. */
export function PackageIncludes({ t, className, plain = false, columns = 2 }: { t: Messages; className?: string; plain?: boolean; columns?: 2 | 4 }) {
  return (
    <div data-qa="package-includes" className={cx(!plain && 'rounded-card border border-line bg-surface p-5 shadow-card lg:p-6', className)}>
      <p className={cx('text-balance', plain ? 'text-label text-fg' : 'text-title-sm text-fg')}>{t.packages.includes}</p>
      <DotList items={[t.packages.worksOn, ...t.packages.features]} className={cx('grid gap-x-8 gap-y-3 sm:grid-cols-2', columns === 4 && 'lg:grid-flow-col lg:grid-cols-none lg:justify-between lg:gap-x-6', plain ? 'mt-3' : 'mt-4')} />
    </div>
  )
}

/** "IQD/month", "IQD/3 months", "IQD/30 days": the currency and the period after a price, the way world apps write it. */
export function perPeriod(t: Messages, pkg: Package): string {
  if (pkg.free) return `${t.common.currency}/${lengthOf(t, pkg)}`
  return `${t.common.currency}/${pkg.months === 1 ? t.plans.month : t.common.months(pkg.months)}`
}

/** A large price, then "IQD/month" in small type (0 for the free month). During an offer: the offer price. */
export function PackagePrice({ pkg, t, large = false, className }: { pkg: Package; t: Messages; large?: boolean; className?: string }) {
  const sale = saleOf(pkg)
  return (
    <p className={cx('flex flex-wrap items-baseline gap-x-1', className)}>
      <span className={cx('text-fg tabular-nums', large ? 'text-display' : 'text-display-sm')}>
        {formatNumber(sale ? sale.price : pkg.price)}
      </span>
      <span className="text-label text-fg-2">{perPeriod(t, pkg)}</span>
    </p>
  )
}

/** The price before the offer, crossed out (and said as "was" to screen readers). */
export function WasPrice({ pkg, t, className }: { pkg: Package; t: Messages; className?: string }) {
  if (!saleOf(pkg)) return null
  return (
    <s data-qa="was-price" className={cx('text-label text-fg-3 tabular-nums decoration-fg-3', className)}>
      <span className="sr-only">{t.packages.was}: </span>
      {formatNumber(pkg.price)} {t.common.currency}
    </s>
  )
}

/** Under a card's price: its offer ("20% off"), or what a longer package saves against paying month by month. */
export function PackageTag({ pkg, t }: { pkg: Package; t: Messages }) {
  const sale = saleOf(pkg)
  if (sale) return <Pill tone="accent">{t.packages.sale(sale.percent)}</Pill>
  const saving = packageSaving(pkg)
  if (saving > 0) return <Pill tone="tint">{t.packages.save(t.common.price(formatNumber(saving)))}</Pill>
  return null
}

/** "11,700 IQD a month": what a longer package comes to a month (its offer price while an offer runs). */
export function perMonthText(t: Messages, pkg: Package): string | null {
  const monthly = perMonthOf(pkg)
  return monthly === null ? null : t.packages.perMonth(t.common.price(formatNumber(monthly)))
}

/** Which of the optional lines under the price any card in the row uses, so every card keeps room for them. */
export interface CardLines {
  /** A longer package in the row says what it comes to a month. */
  perMonth: boolean
  tag: boolean
  until: boolean
  /** A card in the row wears a badge on its top edge: every card leaves the same room under it. */
  badge: boolean
}

export function cardLines(packages: readonly Package[]): CardLines {
  return {
    perMonth: packages.some((p) => perMonthOf(p) !== null),
    tag: packages.some((p) => saleOf(p) || packageSaving(p, packages) > 0),
    until: packages.some((p) => Boolean(saleOf(p)?.endsAt)),
    badge: packages.some((p) => badgeOf(p, packages) !== null),
  }
}

/**
 * A package as a card: the sign, name and price centred; under the price, what a longer package comes to a
 * month, then its offer or saving; then every feature with a dot; then the action. "Best package" / "Lowest price" sit on the card's top edge, centred,
 * as the world's apps show them. Cards in one row keep the same lines (`lines`), so their prices, features
 * and buttons line up.
 */
export function PackageCard({
  pkg,
  t,
  lines,
  action,
  badge = null,
  preview = false,
}: {
  pkg: Package
  t: Messages
  lines: CardLines
  action: ReactNode
  badge?: BadgeKind | null
  preview?: boolean
}) {
  const sale = saleOf(pkg)
  const hasTag = Boolean(sale) || packageSaving(pkg) > 0
  const monthly = perMonthText(t, pkg)
  return (
    <li
      data-qa={preview ? 'preview-package' : 'landing-package'}
      data-package={pkg.id}
      className={cx(
        'relative flex flex-col rounded-card bg-surface px-5 pb-5 lg:px-6 lg:pb-6',
        // Room under the badge (half of it is inside the card): on every card of a row that has one, so the
        // cards stay level; stacked on phones, only the card that wears it.
        badge ? 'pt-8' : lines.badge ? 'pt-5 sm:pt-8' : 'pt-5 lg:pt-6',
        // A 2px frame drawn inside a 1px border, so the content sits where it does on the other cards.
        pkg.recommended ? 'border border-accent shadow-raised ring-1 ring-inset ring-accent' : 'border border-line shadow-card',
      )}
    >
      {badge && <PackageBadge kind={badge} t={t} className="absolute inset-x-0 top-0 mx-auto w-fit -translate-y-1/2" />}
      <div className="flex flex-col items-center text-center">
        <PackageIcon pkg={pkg} />
        <h3 className="mt-3 text-title-sm text-fg">{t.packages[pkg.id]}</h3>
        <PackagePrice pkg={pkg} t={t} large className="mt-3 justify-center" />
        {/* Kept even when empty while another card in the row uses it (so prices and lines stay level);
            on phones, where the cards stack, an empty one takes no room. */}
        {lines.perMonth && (
          <p data-qa="per-month" className={cx('min-h-[22px] text-label text-accent-text tabular-nums', !monthly && 'max-sm:hidden')}>
            {monthly ?? ''}
          </p>
        )}
        {lines.tag && (
          <div data-qa="price-tag" className={cx('mt-2 flex min-h-7 flex-wrap items-center justify-center gap-x-2 gap-y-1', !hasTag && 'max-sm:hidden')}>
            <PackageTag pkg={pkg} t={t} />
            <WasPrice pkg={pkg} t={t} />
          </div>
        )}
        {lines.until && (
          <p className={cx('mt-1 min-h-5 text-caption text-fg-3', !sale?.endsAt && 'max-sm:hidden')}>{sale?.endsAt ? t.packages.saleUntil(t.formatDate(new Date(sale.endsAt))) : ''}</p>
        )}
      </div>
      {/* Everything the package gives; the button stays at the bottom, level across the row. */}
      <PackageFeatures pkg={pkg} t={t} className="mt-5 flex-1 border-t border-line pt-5" />
      {action}
    </li>
  )
}
