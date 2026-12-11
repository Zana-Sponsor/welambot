import { useEffect, useState } from 'react'
import { useSettings } from '../../app/settings'
import { LoaderMark } from '../../components/Loader'
import { RowsSkeleton } from '../../components/RowsSkeleton'
import { buttonClass, Field, inputClass, Pill, RadioMark, Switch, toast } from '../../components/ui'
import { isUnlimited, packageFromRow, setPackages, UNLIMITED_POSTS, type Package, type PackageId } from '../../data/catalog'
import { fetchPackageRows, savePackage, type PackagePatch, type PackageRow } from '../../data/api'
import { formatNumber } from '../../i18n'
import { cx } from '../../lib/cx'
import { badgeOf, cardLines, PackageCard, perMonthText } from '../packages'
import { SectionHeader, useConsole } from './kit'
import { useAdminCore, type AdminCore } from './core-text'
import { useAdminText } from './text'

/*
 * Packages and prices: each package's price, length and post limit (or none), whether customers can buy it,
 * the recommended package, and offers (a lower price until a date: the discounts, set with one tap or typed).
 * Saving goes to Welambot's server; the landing page and Plans show the new prices on their next visit (and
 * here, at once). The server checks every rule again.
 */

export function PackagesSection() {
  const core = useAdminCore()
  const a = useAdminText()
  const { signedOut } = useConsole()
  return (
    <>
      <SectionHeader title={a.sections.packages} intro={core.intro} />
      <PriceEditor onDenied={signedOut} />
    </>
  )
}

/** What the form holds for one package: text as typed, so a half-typed number stays as it is. */
interface Draft {
  price: string
  /** The limit as typed; kept while `unlimited` is on, for when it is turned off. */
  postLimit: string
  unlimited: boolean
  months: string
  /** Customers can have it: the free plan offered, a paid package available to buy. */
  enabled: boolean
  /** The free plan's days. */
  days: string
  recommended: boolean
  offer: boolean
  salePrice: string
  /** yyyy-mm-dd, or empty: the offer runs until it is turned off. */
  saleEnds: string
}

function localDay(iso: string): string {
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function draftOf(row: PackageRow): Draft {
  const unlimited = isUnlimited(row.post_limit)
  return {
    price: String(row.price),
    postLimit: unlimited ? '' : String(row.post_limit),
    unlimited,
    months: String(row.months),
    enabled: row.enabled,
    days: String(row.days ?? 30),
    recommended: row.recommended,
    offer: row.sale_price !== null,
    salePrice: row.sale_price === null ? '' : String(row.sale_price),
    saleEnds: row.sale_ends_at ? localDay(row.sale_ends_at) : '',
  }
}

const whole = (text: string) => (/^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : NaN)

/** The changes to save for one package, or the first problem with what was typed. */
function patchOf(row: PackageRow, draft: Draft, core: AdminCore): { patch: PackagePatch; error: string | null } {
  const free = row.id === 'free'
  const price = free ? 0 : whole(draft.price)
  const postLimit = draft.unlimited ? UNLIMITED_POSTS : whole(draft.postLimit)
  const months = whole(draft.months)
  const days = whole(draft.days)
  const salePrice = draft.offer && !free ? whole(draft.salePrice) : null
  if (Number.isNaN(price) || (!free && price < 1)) return { patch: {}, error: core.invalid(core.price) }
  if (Number.isNaN(postLimit) || postLimit < 1 || postLimit > UNLIMITED_POSTS) return { patch: {}, error: core.invalid(core.postLimit) }
  // The free plan is counted in days (1 to 365), the others in months (1 to 24).
  if (free && (Number.isNaN(days) || days < 1 || days > 365)) return { patch: {}, error: core.invalid(core.days) }
  if (!free && (Number.isNaN(months) || months < 1 || months > 24)) return { patch: {}, error: core.invalid(core.months) }
  if (salePrice !== null && Number.isNaN(salePrice)) return { patch: {}, error: core.invalid(core.salePrice) }
  if (salePrice !== null && salePrice >= price) return { patch: {}, error: core.saleTooHigh }
  const patch: PackagePatch = {}
  if (price !== row.price) patch.price = price
  if (postLimit !== row.post_limit) patch.post_limit = postLimit
  if (!free && months !== row.months) patch.months = months
  if (free && days !== row.days) patch.days = days
  if (draft.enabled !== row.enabled) patch.enabled = draft.enabled
  // Only a package customers can buy is recommended.
  const recommended = !free && draft.enabled && draft.recommended
  if (recommended !== row.recommended) patch.recommended = recommended
  if (salePrice !== row.sale_price) patch.sale_price = salePrice
  // An offer ends at the end of its last day, in this device's time zone.
  const endsBefore = row.sale_ends_at ? localDay(row.sale_ends_at) : ''
  const endsNow = salePrice !== null ? draft.saleEnds : ''
  if (endsNow !== endsBefore) patch.sale_ends_at = endsNow ? new Date(`${endsNow}T23:59:59`).toISOString() : null
  return { patch, error: null }
}

/** The package the preview shows: what is typed, where it reads as a number. */
function previewOf(row: PackageRow, draft: Draft): Package {
  const base = packageFromRow(row) as Package
  const number = (text: string, fallback: number) => (Number.isNaN(whole(text)) ? fallback : whole(text))
  const free = row.id === 'free'
  const price = free ? 0 : number(draft.price, row.price)
  const salePrice = draft.offer && !free ? number(draft.salePrice, NaN) : NaN
  return {
    ...base,
    price,
    postLimit: draft.unlimited ? UNLIMITED_POSTS : number(draft.postLimit, row.post_limit),
    months: number(draft.months, row.months),
    enabled: draft.enabled,
    days: free ? number(draft.days, row.days ?? 30) : null,
    recommended: !free && draft.enabled && draft.recommended ? true : undefined,
    salePrice: Number.isNaN(salePrice) ? null : salePrice,
    saleEndsAt: Number.isNaN(salePrice) || !draft.saleEnds ? null : new Date(`${draft.saleEnds}T23:59:59`).toISOString(),
  }
}

/** A price with a discount, rounded to a quarter of a thousand dinars (the smallest note), still below the price. */
function discounted(price: number, percent: number): number {
  const exact = (price * (100 - percent)) / 100
  const rounded = Math.round(exact / 250) * 250
  return rounded > 0 && rounded < price ? rounded : Math.max(1, Math.floor(exact))
}

/**
 * An offer price in one tap: 10 to 25% off, and a longer package for the price of one month less (from the
 * one-month package's price, `monthlyPrice`). Also for a special offer to one page (Pages).
 */
export function quickPrices(price: number, months: number, monthlyPrice: number | null, core: AdminCore): { label: string; value: number }[] {
  if (Number.isNaN(price) || price <= 1) return []
  const choices = [10, 15, 20, 25].map((percent) => ({ label: `${percent}%`, value: discounted(price, percent) }))
  if (monthlyPrice !== null && months >= 2 && monthlyPrice * (months - 1) < price) choices.push({ label: core.priceOfMonths(months - 1), value: monthlyPrice * (months - 1) })
  return choices
}

/** The quick choices as chips under their label; the one in use is pressed. */
export function QuickPrices({ id, choices, value, onPick }: { id: string; choices: { label: string; value: number }[]; value: number; onPick: (value: number) => void }) {
  const core = useAdminCore()
  if (choices.length === 0) return null
  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} className="text-label text-fg">
        {core.quick}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {choices.map((choice) => {
          const pressed = choice.value === value
          return (
            <button
              key={choice.label}
              type="button"
              aria-pressed={pressed}
              data-qa="admin-quick"
              data-value={choice.value}
              data-round=""
              onClick={() => onPick(choice.value)}
              className={cx(
                'inline-flex h-control shrink-0 items-center rounded-control border px-4 text-label tabular-nums transition-colors duration-100',
                pressed ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-surface text-fg hover:bg-subtle',
              )}
            >
              {choice.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * What an offer comes to, as tokens that wrap cleanly: how much off, how much less, what a month comes to, and
 * until when (`ends`: yyyy-mm-dd; empty: until it is turned off).
 */
export function OfferSummary({ price, sale, perMonth, ends }: { price: number; sale: number; perMonth: string | null; ends: string }) {
  const { t } = useSettings()
  const core = useAdminCore()
  return (
    <p data-qa="admin-offer-summary" className="flex flex-wrap gap-2 rounded-control bg-subtle p-3">
      <Pill tone="accent">{t.packages.sale(Math.round((1 - sale / price) * 100))}</Pill>
      <Pill>
        <bdi className="tabular-nums">{core.less(t.common.price(formatNumber(price - sale)))}</bdi>
      </Pill>
      {perMonth && (
        <Pill>
          <bdi className="tabular-nums">{perMonth}</bdi>
        </Pill>
      )}
      <Pill>{ends ? t.packages.saleUntil(t.formatDate(new Date(`${ends}T23:59:59`))) : core.noEnd}</Pill>
    </p>
  )
}

/** Saving order: what is made available first and what is taken off last (something stays on sale between the
 * steps); a new recommendation last, after the one it replaces is cleared. */
const saveRank = (patch: PackagePatch) => (patch.recommended === true ? 3 : patch.enabled === false ? 2 : patch.enabled === true ? 0 : 1)

function PriceEditor({ onDenied }: { onDenied: () => void }) {
  const { t } = useSettings()
  const core = useAdminCore()
  const [rows, setRows] = useState<PackageRow[] | null>(null)
  const [drafts, setDrafts] = useState<Partial<Record<string, Draft>>>({})
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchPackageRows()
      .then((fresh) => {
        if (cancelled) return
        setRows(fresh)
        setDrafts(Object.fromEntries(fresh.map((row) => [row.id, draftOf(row)])))
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (failed) {
    return (
      <p role="alert" className="mt-6 rounded-card bg-danger-tint px-4 py-3 text-label text-danger">
        {core.offline}
      </p>
    )
  }
  if (!rows) return <RowsSkeleton label={t.common.loading} count={4} qa="admin-loading" />

  const draftFor = (id: string) => drafts[id] as Draft
  const edit = (id: string, change: Partial<Draft>) => setDrafts((all) => ({ ...all, [id]: { ...(all[id] as Draft), ...change } }))
  // One recommended package at most: choosing one clears the others.
  const recommend = (id: string) =>
    setDrafts((all) => Object.fromEntries(Object.entries(all).map(([key, draft]) => [key, { ...(draft as Draft), recommended: key === id ? !(draft as Draft).recommended : false }])))

  const checks = rows.map((row) => ({ row, ...patchOf(row, draftFor(row.id), core) }))
  const problems = checks.filter((check) => check.error)
  const changes = checks.filter((check) => !check.error && Object.keys(check.patch).length > 0)
  // Customers can always buy something.
  const general = rows.some((row) => row.id !== 'free' && draftFor(row.id).enabled) ? null : core.lastAvailable
  // As the site shows them: the free plan while it is offered, the others while they can be bought.
  const preview = rows.map((row) => previewOf(row, draftFor(row.id))).filter((pkg) => pkg.enabled !== false)
  // The one-month package on sale, as typed: "for the price of 2 months" counts from it.
  const monthly = rows.find((row) => row.id !== 'free' && draftFor(row.id).enabled && whole(draftFor(row.id).months) === 1)

  const save = async () => {
    if (busy) return
    if (problems.length > 0 || general) return
    if (changes.length === 0) {
      toast(core.noChanges)
      return
    }
    setBusy(true)
    try {
      const saved = new Map(rows.map((row) => [row.id, row]))
      const ordered = [...changes].sort((a, b) => saveRank(a.patch) - saveRank(b.patch))
      for (const { row, patch } of ordered) {
        const result = await savePackage(row.id, patch)
        if (!result) {
          onDenied()
          return
        }
        saved.set(row.id, result)
      }
      const next = rows.map((row) => saved.get(row.id) as PackageRow)
      setRows(next)
      setDrafts(Object.fromEntries(next.map((row) => [row.id, draftOf(row)])))
      setPackages(next.map(packageFromRow).filter((p): p is Package => p !== null))
      toast(core.saved)
    } catch {
      toast(core.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-qa="price-editor" className="mt-6">
      <ul className="grid gap-4 lg:grid-cols-2">
        {checks.map(({ row, error }) => {
          const draft = draftFor(row.id)
          const base = monthly && monthly.id !== row.id && draftFor(monthly.id).unlimited === draft.unlimited ? whole(draftFor(monthly.id).price) : NaN
          return (
            <PackageEditor
              key={row.id}
              row={row}
              draft={draft}
              error={error}
              monthlyPrice={Number.isNaN(base) ? null : base}
              onChange={(change) => edit(row.id, change)}
              onRecommend={() => recommend(row.id)}
            />
          )
        })}
      </ul>
      <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-bg px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] lg:-mx-8 lg:px-8">
        <button type="button" onClick={save} aria-busy={busy} disabled={problems.length > 0 || Boolean(general)} data-qa="admin-save" className={buttonClass('primary', 'min-w-48')}>
          {busy && <LoaderMark size={22} inverse />}
          {busy ? core.saving : t.common.save}
        </button>
        {general && (
          <p role="alert" data-qa="admin-general-error" className="text-caption text-danger">
            {general}
          </p>
        )}
      </div>
      <section aria-labelledby="preview-title" className="mt-10">
        <h2 id="preview-title" className="text-title-sm text-fg">
          {core.preview}
        </h2>
        <ul className={cx('mt-5 grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:gap-x-5', preview.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4')}>
          {preview.map((pkg) => (
            <PackageCard
              key={pkg.id}
              pkg={pkg}
              t={t}
              lines={cardLines(preview)}
              badge={badgeOf(pkg, preview)}
              preview
              action={
                <span aria-hidden="true" className={buttonClass(pkg.recommended ? 'primary' : 'secondary', 'pointer-events-none mt-6 w-full')}>
                  {pkg.free ? t.landing.startFree : t.landing.start}
                </span>
              }
            />
          ))}
        </ul>
      </section>
    </div>
  )
}

/** A setting with its switch: the title, a line under it, and the switch at the row's end. */
function SwitchRow({ title, hint, checked, onChange, label, qa, className }: { title: string; hint: string; checked: boolean; onChange: () => void; label?: string; qa: string; className?: string }) {
  return (
    <div className={cx('flex items-center gap-3', className)}>
      <div className="min-w-0 flex-1">
        <p className="text-label text-fg">{title}</p>
        <p className="mt-0.5 text-caption text-fg-2">{hint}</p>
      </div>
      <Switch checked={checked} onChange={onChange} label={label ?? title} qa={qa} />
    </div>
  )
}

function PackageEditor({
  row,
  draft,
  error,
  monthlyPrice,
  onChange,
  onRecommend,
}: {
  row: PackageRow
  draft: Draft
  error: string | null
  /** The one-month package's price as typed (null: none on sale), for "for the price of N months". */
  monthlyPrice: number | null
  onChange: (change: Partial<Draft>) => void
  onRecommend: () => void
}) {
  const { t } = useSettings()
  const core = useAdminCore()
  const free = row.id === 'free'
  const name = t.packages[row.id as PackageId]
  const number = (label: string, value: string, key: 'price' | 'postLimit' | 'months' | 'days' | 'salePrice', qa: string) => (
    <Field label={label}>
      {({ id }) => (
        <input
          id={id}
          type="text"
          inputMode="numeric"
          dir="ltr"
          value={value}
          data-qa={qa}
          onChange={(e) => onChange({ [key]: e.target.value.replace(/[^\d]/g, '') })}
          className={cx(inputClass(), 'h-control tabular-nums rtl:text-right')}
        />
      )}
    </Field>
  )

  // The offer: one tap sets a discount (10 to 25% off, or a longer package for the price of one month less),
  // and what it comes to shows under it.
  const price = whole(draft.price)
  const months = whole(draft.months)
  const sale = whole(draft.salePrice)
  const quick = quickPrices(price, months, monthlyPrice, core)
  const offerPreview = previewOf(row, draft)
  const perMonth = perMonthText(t, offerPreview)
  const offerValid = !Number.isNaN(price) && !Number.isNaN(sale) && sale < price

  return (
    <li data-qa="package-editor" data-package={row.id} data-available={draft.enabled} className="rounded-card border border-line bg-surface p-5 shadow-card">
      {/* Its name and, for a paid one on sale, whether it is the recommended one (no icon: the landing page has those). */}
      <div className="flex min-h-control items-center gap-3">
        <h3 className="min-w-0 flex-1 text-body text-fg">{name}</h3>
        {!free && draft.enabled && (
          <button type="button" role="checkbox" aria-checked={draft.recommended} onClick={onRecommend} data-qa="admin-recommended" className="-me-2 inline-flex min-h-control items-center gap-2 px-2 text-label text-fg">
            <RadioMark selected={draft.recommended} />
            {core.recommended}
          </button>
        )}
      </div>
      {/* Whether customers can have it: the free plan (started with a button, once per page), or a paid
          package (off: hidden and not sold; the plans made with it go on until they end). */}
      {free ? (
        <SwitchRow title={core.freeOn} hint={core.freeOnHint} checked={draft.enabled} onChange={() => onChange({ enabled: !draft.enabled })} qa="admin-free-on" className="mt-4 border-t border-line pt-3" />
      ) : (
        <SwitchRow
          title={core.available}
          hint={draft.enabled ? core.availableHint : core.unavailableHint}
          checked={draft.enabled}
          // Off, it can no longer be the recommended one.
          onChange={() => onChange(draft.enabled ? { enabled: false, recommended: false } : { enabled: true })}
          label={`${core.available}: ${name}`}
          qa="admin-available"
          className="mt-4 border-t border-line pt-3"
        />
      )}
      {(free || draft.enabled) && (
        <>
          {/* Inputs level across the row even when a label takes two lines. */}
          <div className={cx('mt-4 grid grid-cols-2 items-end gap-4 border-t border-line pt-4', !free && !draft.unlimited && 'sm:grid-cols-3')}>
            {free ? number(core.days, draft.days, 'days', 'admin-days') : number(core.price, draft.price, 'price', 'admin-price')}
            {!free && number(core.months, draft.months, 'months', 'admin-months')}
            {!draft.unlimited && number(core.postLimit, draft.postLimit, 'postLimit', 'admin-limit')}
          </div>
          <SwitchRow
            title={core.unlimited}
            hint={core.unlimitedHint}
            checked={draft.unlimited}
            onChange={() => onChange({ unlimited: !draft.unlimited })}
            label={`${core.unlimited}: ${name}`}
            qa="admin-unlimited"
            className="mt-4 border-t border-line pt-3"
          />
          {!free && (
            <div className="mt-3 border-t border-line pt-3">
              <SwitchRow title={core.offer} hint={core.offerHint} checked={draft.offer} onChange={() => onChange({ offer: !draft.offer })} label={`${core.offer}: ${name}`} qa="admin-offer" />
              {draft.offer && (
                <div className="mt-4 flex flex-col gap-4">
                  <QuickPrices id={`quick-${row.id}`} choices={quick} value={sale} onPick={(value) => onChange({ salePrice: String(value) })} />
                  <div className="grid items-end gap-4 sm:grid-cols-2">
                    {number(core.salePrice, draft.salePrice, 'salePrice', 'admin-sale-price')}
                    <Field label={core.saleEnds}>
                      {({ id }) => (
                        <input
                          id={id}
                          type="date"
                          dir="ltr"
                          min={localDay(new Date().toISOString())}
                          value={draft.saleEnds}
                          data-qa="admin-sale-ends"
                          onChange={(e) => onChange({ saleEnds: e.target.value })}
                          className={cx(inputClass(), 'h-control rtl:text-right')}
                        />
                      )}
                    </Field>
                  </div>
                  {offerValid && <OfferSummary price={price} sale={sale} perMonth={perMonth} ends={draft.saleEnds} />}
                </div>
              )}
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" data-qa="admin-error" className="mt-3 text-caption text-danger">
          {error}
        </p>
      )}
    </li>
  )
}
