import { useEffect, useState, type FormEvent } from 'react'
import { useSettings } from '../app/settings'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { buttonClass, Field, inputClass, RadioMark, Switch, toast } from '../components/ui'
import { packageFromRow, setPackages, type Package, type PackageId } from '../data/catalog'
import { ApiError, currentUser, fetchPackageRows, savePackage, signIn, signOut, type PackagePatch, type PackageRow, type SignedInUser } from '../data/api'
import type { Messages } from '../i18n'
import { cx } from '../lib/cx'
import { PublicHeader } from '../shell/PublicHeader'
import { cardLines, PackageCard, PackageIcon } from './packages'

/*
 * The price panel (welambot.com/admin): a super admin signs in with e-mail and password and changes each
 * package's price, limit, length, the recommended package and offers. Saving goes to Welambot's server; the
 * landing page and Plans show the new prices on their next visit (and here, at once). The server itself
 * refuses changes from anyone who is not a super admin, whatever this page does. The sign-in is a cookie
 * scripts cannot read; this page only asks the server who is signed in.
 */

type Access = 'checking' | 'signed-out' | 'admin' | 'denied'

const accessOf = (user: SignedInUser | null): Access => (!user ? 'signed-out' : user.role === 'super_admin' ? 'admin' : 'denied')

export function AdminScreen() {
  const { t } = useSettings()
  const [user, setUser] = useState<SignedInUser | null>(null)
  const [access, setAccess] = useState<Access>('checking')

  useEffect(() => {
    let cancelled = false
    currentUser()
      .then((found) => {
        if (cancelled) return
        setUser(found)
        setAccess(accessOf(found))
      })
      .catch(() => {
        // The server cannot be reached: the form says so if a sign-in fails too.
        if (!cancelled) setAccess('signed-out')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const leave = () => {
    signOut().catch(() => undefined)
    setUser(null)
    setAccess('signed-out')
  }

  // A save was refused: signed out meanwhile (back to the form), or not allowed.
  const refused = () => {
    currentUser()
      .then((found) => {
        setUser(found)
        setAccess(found ? 'denied' : 'signed-out')
      })
      .catch(() => setAccess('denied'))
  }

  return (
    <div data-qa="admin" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 outline-none lg:px-8 lg:py-12">
        <h1 id="screen-title" tabIndex={-1} className="text-display-sm text-fg outline-none">
          {t.admin.title}
        </h1>
        <p className="mt-2 text-body text-fg-2">{t.admin.intro}</p>
        {access === 'checking' && <ScreenLoader label={t.common.loading} />}
        {access === 'signed-out' && (
          <SignInForm
            onSignedIn={(next) => {
              setUser(next)
              setAccess(accessOf(next))
            }}
          />
        )}
        {user && (access === 'admin' || access === 'denied') && (
          <>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-y border-line py-3">
              <p className="text-label text-fg-2">
                <bdi>{t.admin.signedInAs(user.email)}</bdi>
              </p>
              <button type="button" onClick={leave} data-qa="admin-sign-out" className={buttonClass('secondary')}>
                {t.admin.signOut}
              </button>
            </div>
            {access === 'denied' && (
              <p role="alert" data-qa="admin-denied" className="mt-6 bg-danger-tint px-4 py-3 text-label text-danger">
                <bdi>{t.admin.notAdmin(user.email)}</bdi>
              </p>
            )}
            {access === 'admin' && <PriceEditor onDenied={refused} />}
          </>
        )}
      </main>
    </div>
  )
}

function SignInForm({ onSignedIn }: { onSignedIn: (user: SignedInUser) => void }) {
  const { t } = useSettings()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      onSignedIn(await signIn(email.trim(), password))
    } catch (problem) {
      const status = problem instanceof ApiError ? problem.status : 0
      setError(status === 400 || status === 401 ? t.admin.wrong : status === 429 ? t.admin.tooMany : t.admin.offline)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} data-qa="admin-sign-in" className="mt-8 w-full max-w-[440px] border border-line bg-surface p-6 shadow-card sm:p-8">
      <h2 className="text-title text-fg">{t.admin.signInTitle}</h2>
      <div className="mt-5 flex flex-col gap-4">
        <Field label={t.admin.email}>
          {({ id }) => (
            <input id={id} type="email" dir="ltr" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={cx(inputClass(), 'h-12')} />
          )}
        </Field>
        <Field label={t.admin.password} error={error ?? undefined}>
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              type="password"
              dir="ltr"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              className={cx(inputClass(invalid), 'h-12')}
            />
          )}
        </Field>
      </div>
      <button type="submit" aria-busy={busy} data-qa="admin-sign-in-button" className={buttonClass('primary', 'mt-6 h-12 w-full text-body')}>
        {busy && <LoaderMark size={22} inverse />}
        {busy ? t.admin.signingIn : t.admin.signIn}
      </button>
    </form>
  )
}

/** What the form holds for one package: text as typed, so a half-typed number stays as it is. */
interface Draft {
  price: string
  postLimit: string
  months: string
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
    recommended: row.recommended,
    offer: row.sale_price !== null,
    salePrice: row.sale_price === null ? '' : String(row.sale_price),
    saleEnds: row.sale_ends_at ? localDay(row.sale_ends_at) : '',
  }
}

const whole = (text: string) => (/^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : NaN)

/** The changes to save for one package, or the first problem with what was typed. */
function patchOf(row: PackageRow, draft: Draft, t: Messages): { patch: PackagePatch; error: string | null } {
  const free = row.id === 'free'
  const price = free ? 0 : whole(draft.price)
  const postLimit = whole(draft.postLimit)
  const months = whole(draft.months)
  const salePrice = draft.offer && !free ? whole(draft.salePrice) : null
  if (Number.isNaN(price) || (!free && price < 1)) return { patch: {}, error: t.admin.invalid(t.admin.price) }
  if (Number.isNaN(postLimit) || postLimit < 1) return { patch: {}, error: t.admin.invalid(t.admin.postLimit) }
  if (Number.isNaN(months) || months < 1 || months > 24) return { patch: {}, error: t.admin.invalid(t.admin.months) }
  if (salePrice !== null && (Number.isNaN(salePrice) || salePrice >= price)) return { patch: {}, error: t.admin.saleTooHigh }
  const patch: PackagePatch = {}
  if (price !== row.price) patch.price = price
  if (postLimit !== row.post_limit) patch.post_limit = postLimit
  if (months !== row.months) patch.months = months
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
    recommended: row.id !== 'free' && draft.recommended ? true : undefined,
    salePrice: Number.isNaN(salePrice) ? null : salePrice,
    saleEndsAt: Number.isNaN(salePrice) || !draft.saleEnds ? null : new Date(`${draft.saleEnds}T23:59:59`).toISOString(),
  }
}

function PriceEditor({ onDenied }: { onDenied: () => void }) {
  const { t } = useSettings()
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
      <p role="alert" className="mt-6 bg-danger-tint px-4 py-3 text-label text-danger">
        {t.admin.offline}
      </p>
    )
  }
  if (!rows) return <ScreenLoader label={t.common.loading} />

  const edit = (id: string, change: Partial<Draft>) => setDrafts((all) => ({ ...all, [id]: { ...(all[id] as Draft), ...change } }))
  // One recommended package at most: choosing one clears the others.
  const recommend = (id: string) =>
    setDrafts((all) => Object.fromEntries(Object.entries(all).map(([key, draft]) => [key, { ...(draft as Draft), recommended: key === id ? !(draft as Draft).recommended : false }])))

  const checks = rows.map((row) => ({ row, ...patchOf(row, drafts[row.id] as Draft, t) }))
  const problems = checks.filter((check) => check.error)
  const changes = checks.filter((check) => !check.error && Object.keys(check.patch).length > 0)
  const preview = rows.map((row) => previewOf(row, drafts[row.id] as Draft))

  const save = async () => {
    if (busy) return
    if (problems.length > 0) return
    if (changes.length === 0) {
      toast(t.admin.noChanges)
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
      toast(t.admin.saved)
    } catch {
      toast(t.admin.failed)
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
          {busy ? t.admin.saving : t.common.save}
        </button>
      </div>
      <section aria-labelledby="preview-title" className="mt-10">
        <h2 id="preview-title" className="text-title text-fg">
          {t.admin.preview}
        </h2>
        <ul className="mt-5 grid gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-x-5">
          {preview.map((pkg) => (
            <PackageCard
              key={pkg.id}
              pkg={pkg}
              t={t}
              lines={cardLines(preview)}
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
  const free = row.id === 'free'
  const pkg = packageFromRow(row) as Package
  const number = (label: string, value: string, key: 'price' | 'postLimit' | 'months' | 'salePrice', qa: string) => (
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
    <li data-qa="package-editor" data-package={row.id} className="border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-center gap-3">
        <PackageIcon pkg={{ ...pkg, recommended: !free && draft.recommended ? true : undefined }} />
        <h3 className="min-w-0 flex-1 text-title-sm text-fg">{t.packages[row.id as PackageId]}</h3>
        {!free && (
          <button type="button" role="checkbox" aria-checked={draft.recommended} onClick={onRecommend} data-qa="admin-recommended" className="-me-2 inline-flex min-h-11 items-center gap-2 px-2 text-label text-fg">
            <RadioMark selected={draft.recommended} />
            {t.admin.recommended}
          </button>
        )}
      </div>
      <div className={cx('mt-4 grid gap-4', free ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')}>
        {!free && number(t.admin.price, draft.price, 'price', 'admin-price')}
        {number(t.admin.postLimit, draft.postLimit, 'postLimit', 'admin-limit')}
        {number(t.admin.months, draft.months, 'months', 'admin-months')}
      </div>
      {!free && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-body text-fg">{t.admin.offer}</p>
            <Switch checked={draft.offer} onChange={() => onChange({ offer: !draft.offer })} label={`${t.admin.offer}: ${t.packages[row.id as PackageId]}`} qa="admin-offer" />
          </div>
          {draft.offer && (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {number(t.admin.salePrice, draft.salePrice, 'salePrice', 'admin-sale-price')}
              <Field label={t.admin.saleEnds}>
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
