import { useEffect, useState } from 'react'
import { useSettings } from '../../app/settings'
import { LoaderMark, ScreenLoader } from '../../components/Loader'
import { buttonClass, Field, inputClass, RadioMark, Switch, toast } from '../../components/ui'
import { packageFromRow, setPackages, type Package, type PackageId } from '../../data/catalog'
import { fetchPackageRows, savePackage, type PackagePatch, type PackageRow } from '../../data/api'
import { cx } from '../../lib/cx'
import { badgeOf, cardLines, PackageCard, PackageIcon } from '../packages'
import { SectionHeader, useConsole } from './kit'
import { useAdminCore, type AdminCore } from './core-text'
import { useAdminText } from './text'

/*
 * Packages and prices: each package's price, post limit and length, the recommended package, and offers
 * (a lower price until a date: the discounts). Saving goes to Welambot's server; the landing page and Plans
 * show the new prices on their next visit (and here, at once). The server checks every rule again.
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
  postLimit: string
  months: string
  /** The free plan: offered or not, and its days. */
  enabled: boolean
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
  return {
    price: String(row.price),
    postLimit: String(row.post_limit),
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
  const postLimit = whole(draft.postLimit)
  const months = whole(draft.months)
  const days = whole(draft.days)
  const salePrice = draft.offer && !free ? whole(draft.salePrice) : null
  if (Number.isNaN(price) || (!free && price < 1)) return { patch: {}, error: core.invalid(core.price) }
  if (Number.isNaN(postLimit) || postLimit < 1) return { patch: {}, error: core.invalid(core.postLimit) }
  // The free plan is counted in days (1 to 365), the others in months (1 to 24).
  if (free && (Number.isNaN(days) || days < 1 || days > 365)) return { patch: {}, error: core.invalid(core.days) }
  if (!free && (Number.isNaN(months) || months < 1 || months > 24)) return { patch: {}, error: core.invalid(core.months) }
  if (salePrice !== null && (Number.isNaN(salePrice) || salePrice >= price)) return { patch: {}, error: core.saleTooHigh }
  const patch: PackagePatch = {}
  if (price !== row.price) patch.price = price
  if (postLimit !== row.post_limit) patch.post_limit = postLimit
  if (!free && months !== row.months) patch.months = months
  if (free && days !== row.days) patch.days = days
  if (free && draft.enabled !== row.enabled) patch.enabled = draft.enabled
  const recommended = !free && draft.recommended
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
  const price = row.id === 'free' ? 0 : number(draft.price, row.price)
  const salePrice = draft.offer && row.id !== 'free' ? number(draft.salePrice, NaN) : NaN
  return {
    ...base,
    price,
    postLimit: number(draft.postLimit, row.post_limit),
    months: number(draft.months, row.months),
    enabled: row.id === 'free' ? draft.enabled : true,
    days: row.id === 'free' ? number(draft.days, row.days ?? 30) : null,
    recommended: row.id !== 'free' && draft.recommended ? true : undefined,
    salePrice: Number.isNaN(salePrice) ? null : salePrice,
    saleEndsAt: Number.isNaN(salePrice) || !draft.saleEnds ? null : new Date(`${draft.saleEnds}T23:59:59`).toISOString(),
  }
}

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
  if (!rows) return <ScreenLoader label={t.common.loading} />

  const edit = (id: string, change: Partial<Draft>) => setDrafts((all) => ({ ...all, [id]: { ...(all[id] as Draft), ...change } }))
  // One recommended package at most: choosing one clears the others.
  const recommend = (id: string) =>
    setDrafts((all) => Object.fromEntries(Object.entries(all).map(([key, draft]) => [key, { ...(draft as Draft), recommended: key === id ? !(draft as Draft).recommended : false }])))

  const checks = rows.map((row) => ({ row, ...patchOf(row, drafts[row.id] as Draft, core) }))
  const problems = checks.filter((check) => check.error)
  const changes = checks.filter((check) => !check.error && Object.keys(check.patch).length > 0)
  // As the site shows them: the free plan only while it is offered.
  const preview = rows.map((row) => previewOf(row, drafts[row.id] as Draft)).filter((pkg) => !pkg.free || pkg.enabled !== false)

  const save = async () => {
    if (busy) return
    if (problems.length > 0) return
    if (changes.length === 0) {
      toast(core.noChanges)
      return
    }
    setBusy(true)
    try {
      const saved = new Map(rows.map((row) => [row.id, row]))
      // Clearing a recommendation first, so the database never holds two at once.
      const ordered = [...changes].sort((a, b) => Number(a.patch.recommended === true) - Number(b.patch.recommended === true))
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
        {checks.map(({ row, error }) => (
          <PackageEditor
            key={row.id}
            row={row}
            draft={drafts[row.id] as Draft}
            error={error}
            onChange={(change) => edit(row.id, change)}
            onRecommend={() => recommend(row.id)}
          />
        ))}
      </ul>
      <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex flex-wrap items-center gap-3 border-t border-line bg-bg px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] lg:-mx-8 lg:px-8">
        <button type="button" onClick={save} aria-busy={busy} disabled={problems.length > 0} data-qa="admin-save" className={buttonClass('primary', 'min-w-48')}>
          {busy && <LoaderMark size={22} inverse />}
          {busy ? core.saving : t.common.save}
        </button>
      </div>
      <section aria-labelledby="preview-title" className="mt-10">
        <h2 id="preview-title" className="text-title text-fg">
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
                <span aria-hidden="true" className={buttonClass(pkg.recommended ? 'primary' : 'secondary', 'pointer-events-none mt-6 h-12 w-full text-body')}>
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

function PackageEditor({
  row,
  draft,
  error,
  onChange,
  onRecommend,
}: {
  row: PackageRow
  draft: Draft
  error: string | null
  onChange: (change: Partial<Draft>) => void
  onRecommend: () => void
}) {
  const { t } = useSettings()
  const core = useAdminCore()
  const free = row.id === 'free'
  const pkg = packageFromRow(row) as Package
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
          className={cx(inputClass(), 'h-12 tabular-nums rtl:text-right')}
        />
      )}
    </Field>
  )
  return (
    <li data-qa="package-editor" data-package={row.id} className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-center gap-3">
        <PackageIcon pkg={{ ...pkg, recommended: !free && draft.recommended ? true : undefined }} />
        <h3 className="min-w-0 flex-1 text-title-sm text-fg">{t.packages[row.id as PackageId]}</h3>
        {!free && (
          <button type="button" role="checkbox" aria-checked={draft.recommended} onClick={onRecommend} data-qa="admin-recommended" className="-me-2 inline-flex min-h-11 items-center gap-2 px-2 text-label text-fg">
            <RadioMark selected={draft.recommended} />
            {core.recommended}
          </button>
        )}
      </div>
      {/* The free plan: offered or not (customers start it with a button, once per page), and its days. */}
      {free && (
        <div className="mt-4 flex items-center gap-3 border-b border-line pb-4">
          <div className="min-w-0 flex-1">
            <p className="text-body text-fg">{core.freeOn}</p>
            <p className="mt-0.5 text-caption text-fg-2">{core.freeOnHint}</p>
          </div>
          <Switch checked={draft.enabled} onChange={() => onChange({ enabled: !draft.enabled })} label={core.freeOn} qa="admin-free-on" />
        </div>
      )}
      {/* Inputs level across the row even when a label takes two lines. */}
      <div className={cx('mt-4 grid items-end gap-4', free ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')}>
        {!free && number(core.price, draft.price, 'price', 'admin-price')}
        {number(core.postLimit, draft.postLimit, 'postLimit', 'admin-limit')}
        {free ? number(core.days, draft.days, 'days', 'admin-days') : number(core.months, draft.months, 'months', 'admin-months')}
      </div>
      {!free && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-body text-fg">{core.offer}</p>
            <Switch checked={draft.offer} onChange={() => onChange({ offer: !draft.offer })} label={`${core.offer}: ${t.packages[row.id as PackageId]}`} qa="admin-offer" />
          </div>
          {draft.offer && (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {number(core.salePrice, draft.salePrice, 'salePrice', 'admin-sale-price')}
              <Field label={core.saleEnds}>
                {({ id }) => (
                  <input
                    id={id}
                    type="date"
                    dir="ltr"
                    value={draft.saleEnds}
                    data-qa="admin-sale-ends"
                    onChange={(e) => onChange({ saleEnds: e.target.value })}
                    className={cx(inputClass(), 'h-12 rtl:text-right')}
                  />
                )}
              </Field>
            </div>
          )}
        </div>
      )}
      {error && (
        <p role="alert" data-qa="admin-error" className="mt-3 text-caption text-danger">
          {error}
        </p>
      )}
    </li>
  )
}
