import type { ReactNode } from 'react'
import { PACKAGE_GLYPHS } from '../components/glyphs'
import { Pill } from '../components/ui'
import { isUnlimited, lowestPriceId, packageSaving, perMonthOf, saleOf, type Package } from '../data/catalog'
import { formatNumber, type Messages } from '../i18n'
import { cx } from '../lib/cx'

/*
 * How a package looks, shared by the landing page, Plans and the price panel's preview, so a price or an
 * offer set in the panel shows the same everywhere.
 */

/** The package's badge in a rounded square tile (`size` px, 48 by default); solid blue on the recommended package. */
export function PackageIcon({ pkg, className, size = 48 }: { pkg: Package; className?: string; size?: number }) {
  const badge = PACKAGE_GLYPHS[pkg.id]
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

/** A list with a small blue dot before each line, the dot level with the line's middle. `quiet`: grey dots. */
export function DotList({ items, className, strongFirst = false, quiet = false }: { items: string[]; className?: string; strongFirst?: boolean; quiet?: boolean }) {
  return (
    <ul className={cx('text-label', className)}>
      {items.map((text, index) => (
        <li key={text} className={cx('flex items-start gap-2.5', strongFirst && index === 0 ? 'text-fg' : 'text-fg-2')}>
          {/* A 6px dot level with the middle of the words' ink, as the eye reads a line (measured on a 2.75x phone):
              English's and Arabic's ink is centred on the 22px line; Kurdish carries more ink above the middle
              (tall letters, the marks over them), so its dot rises 1px: within half a pixel of the ink's middle
              on the landing page's lists, words and numbers alike. */}
          <span aria-hidden="true" data-qa="bullet" data-round="" className={cx('mt-2 size-1.5 shrink-0 rounded-pill [&:lang(ckb)]:mt-[7px]', quiet ? 'bg-fg-3' : 'bg-accent dark:bg-icon')} />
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
        'inline-flex shrink-0 items-center whitespace-nowrap rounded-mark text-caption',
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
      <p className={cx('text-balance', plain ? 'text-label text-fg' : 'text-body text-fg')}>{t.packages.includes}</p>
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
      <span className={cx('text-fg tabular-nums', large ? 'text-display' : 'text-title')}>
        {formatNumber(sale ? sale.price : pkg.price)}
      </span>
      <span className="text-label text-fg-2">{perPeriod(t, pkg)}</span>
    </p>
  )
}

/** The price before the offer, crossed out (and said as "was" to screen readers). `small`: 12px, under a 16px price. */
export function WasPrice({ pkg, t, className, small = false }: { pkg: Package; t: Messages; className?: string; small?: boolean }) {
  if (!saleOf(pkg)) return null
  return (
    <s data-qa="was-price" className={cx(small ? 'text-caption' : 'text-label', 'text-fg-3 tabular-nums decoration-fg-3', className)}>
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
        <h3 className="mt-3 text-body text-fg">{t.packages[pkg.id]}</h3>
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
