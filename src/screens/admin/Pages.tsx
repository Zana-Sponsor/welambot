import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useSettings } from '../../app/settings'
import { ScreenLoader } from '../../components/Loader'
import { ExternalLink, Plus, Tag } from '../../components/icons'
import { buttonClass, Field, inputClass, Segmented, TextArea, toast } from '../../components/ui'
import { cx } from '../../lib/cx'
import { getPackages, isUnlimited, onSale, paidPackages } from '../../data/catalog'
import { formatNumber } from '../../i18n'
import { perMonthText } from '../packages'
import { admin, PACKAGE_IDS, type AdminPage, type AdminUser, type PackageId, type Platform, type PlanState, type SpecialOffer } from './api'
import { useAdminCore } from './core-text'
import { OfferSummary, QuickPrices, quickPrices } from './Packages'
import {
  AccountPicker,
  BusyButton,
  Confirm,
  DataTable,
  Fact,
  FilterChips,
  FormDialog,
  FormError,
  ListState,
  LoadMore,
  PagePicker,
  personName,
  SearchBox,
  SectionHeader,
  SelectField,
  StatusPill,
  useDates,
  useLoad,
  useMoney,
  usePaged,
  useProblem,
  When,
} from './kit'
import { useAdminText } from './text'

/*
 * Pages: every Facebook page and Instagram account on Welambot, with its owner and plan. A page opens
 * with its plan and orders; a super admin can activate a plan (more of the same package adds months to
 * its end), set its end date, remove it, move it to another page, block the page or give it to another
 * account. Until pages connect through Facebook, an admin adds them here for a customer.
 */

type Filter = 'all' | PlanState | 'blocked'

const initialFilter = (): Filter => {
  const plan = new URLSearchParams(window.location.search).get('plan')
  return plan === 'active' || plan === 'expired' || plan === 'none' ? plan : 'all'
}

export function PagesSection() {
  const a = useAdminText()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>(initialFilter)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const list = usePaged(async (before) => {
    const page = await admin.pages({ q, before, ...(filter === 'blocked' ? { status: 'blocked' } : filter === 'all' ? {} : { plan: filter }) })
    return { items: page.pages, next: page.next, people: page.people }
  }, `${q}|${filter}`)

  const replace = (page: AdminPage) => list.setItems((items) => items.map((item) => (item.id === page.id ? page : item)))

  return (
    <>
      <SectionHeader
        title={a.sections.pages}
        action={
          <button type="button" onClick={() => setAdding(true)} data-qa="admin-add-page" className={buttonClass('primary')}>
            <Plus size={18} />
            {a.pages.add}
          </button>
        }
      />
      <div className="mb-4 flex flex-col gap-3">
        <SearchBox label={a.pages.searchLabel} value={q} onChange={setQ} qa="admin-search" />
        <FilterChips
          label={a.pages.plan}
          value={filter}
          onChange={setFilter}
          qa="admin-filter"
          options={(['all', 'active', 'expired', 'none', 'blocked'] as const).map((value) => ({ value, label: a.pages.filters[value] }))}
        />
      </div>
      <ListState loading={list.state === 'loading'} error={list.state === 'failed' ? list.error : null} empty={list.items.length === 0} emptyText={a.common.noResults} emptyBody={a.common.noResultsBody} onRetry={list.reload}>
        <DataTable
          label={a.sections.pages}
          qa="admin-pages"
          rows={list.items}
          rowKey={(page) => page.id}
          onOpen={(page) => setOpen(page.id)}
          title={(page) => <bdi>{page.name}</bdi>}
          sub={(page) => (
            <>
              {a.platforms[page.platform]} · <bdi>{personName(list.people, page.ownerId, a)}</bdi>
            </>
          )}
          columns={[
            {
              key: 'page',
              header: a.pages.page,
              cell: (page) => (
                <span className="block min-w-0">
                  <span className="block break-words">
                    <bdi>{page.name}</bdi>
                  </span>
                  <span className="block break-words text-caption text-fg-2">{a.platforms[page.platform]}</span>
                </span>
              ),
            },
            { key: 'owner', header: a.pages.owner, cell: (page) => <bdi>{personName(list.people, page.ownerId, a)}</bdi> },
            { key: 'plan', header: a.pages.plan, cell: (page) => <PlanPill page={page} /> },
            { key: 'status', header: a.pages.status, cell: (page) => <PageStatusPill page={page} /> },
            { key: 'created', header: a.accounts.joined, cell: (page) => <When iso={page.createdAt} className="text-fg-2" /> },
          ]}
        />
        <LoadMore next={list.next} busy={list.state === 'more'} onMore={list.more} />
      </ListState>
      <PageDialog id={open} onClose={() => setOpen(null)} onChanged={replace} onOpenPage={setOpen} />
      <NewPageDialog
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(page) => {
          setAdding(false)
          list.setItems((items) => [page, ...items])
          setOpen(page.id)
        }}
      />
    </>
  )
}

/** The plan in a few words: the package and the days left, expired, or none. */
export function PlanPill({ page }: { page: Pick<AdminPage, 'plan'> }) {
  const { t } = useSettings()
  const a = useAdminText()
  if (!page.plan) return <StatusPill tone="neutral">{a.status.noPlan}</StatusPill>
  if (page.plan.state === 'expired')
    return (
      <StatusPill tone="neutral" qa="plan-pill">
        {t.packages[page.plan.packageId]} · {a.status.expired}
      </StatusPill>
    )
  return (
    <StatusPill tone={page.plan.daysLeft <= 3 ? 'warn' : 'good'} qa="plan-pill">
      {t.packages[page.plan.packageId]} · {a.pages.daysLeft(page.plan.daysLeft)}
    </StatusPill>
  )
}

function PageStatusPill({ page }: { page: Pick<AdminPage, 'status'> }) {
  const a = useAdminText()
  return page.status === 'active' ? <StatusPill tone="good">{a.status.active}</StatusPill> : <StatusPill tone="bad">{a.status.blocked}</StatusPill>
}

type Panel = 'activate' | 'transfer' | 'owner' | 'edit' | 'offer' | null
type Ask = 'remove' | 'block' | 'unblock' | 'withdraw' | null

function PageDialog({ id, onClose, onChanged, onOpenPage }: { id: string | null; onClose: () => void; onChanged: (page: AdminPage) => void; onOpenPage: (id: string) => void }) {
  const { t } = useSettings()
  const a = useAdminText()
  const problem = useProblem()
  const money = useMoney()
  const dates = useDates()
  const details = useLoad(() => (id ? admin.page(id) : Promise.resolve(null)), id ?? '')
  const [panel, setPanel] = useState<Panel>(null)
  const [ask, setAsk] = useState<Ask>(null)
  // While another page loads, the last one is not shown under its title.
  const page = details.data?.page.id === id ? details.data.page : null
  const offer = (page && details.data?.offer) || null
  const setOffer = (next: SpecialOffer | null) => details.setData((current) => (current ? { ...current, offer: next } : current))

  useEffect(() => {
    setPanel(null)
    setAsk(null)
  }, [id])

  const apply = (next: AdminPage) => {
    details.setData((current) => (current ? { ...current, page: next } : current))
    onChanged(next)
  }

  const run = async (work: () => Promise<{ page: AdminPage }>, done: string) => {
    try {
      const result = await work()
      apply(result.page)
      toast(done)
      setAsk(null)
      setPanel(null)
    } catch (error) {
      toast(problem(error))
    }
  }

  return (
    <FormDialog open={id !== null} onClose={onClose} title={page?.name ?? a.sections.pages} qa="admin-page">
      {!page && !details.error && <ScreenLoader label={a.common.loading} />}
      {details.error && <FormError text={details.error} />}
      {page && details.data && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <PlanPill page={page} />
            <PageStatusPill page={page} />
            <StatusPill tone="neutral" icon={null}>
              {a.platforms[page.platform]}
            </StatusPill>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label={a.pages.owner}>
              <bdi>{details.data.owner?.name ?? a.common.unknown}</bdi>
              {details.data.owner?.email && (
                <span className="block text-caption text-fg-2">
                  <bdi>{details.data.owner.email}</bdi>
                </span>
              )}
            </Fact>
            <Fact label={a.pages.url}>
              {page.url ? (
                <a href={page.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-control items-center gap-1.5 text-accent-text hover:underline">
                  <ExternalLink size={16} className="shrink-0 text-icon" />
                  {a.pages.open}
                </a>
              ) : (
                '—'
              )}
            </Fact>
            {page.plan && (
              <>
                <Fact label={a.pages.plan}>
                  {t.packages[page.plan.packageId]} · {isUnlimited(page.plan.postLimit) ? t.packages.unlimitedShort : a.pages.posts(page.plan.postLimit)}
                </Fact>
                <Fact label={page.plan.state === 'active' ? a.pages.daysLeft(page.plan.daysLeft) : a.status.expired}>
                  {page.plan.state === 'active' ? a.pages.until(dates.day(page.plan.endsAt)) : a.pages.endedOn(dates.day(page.plan.endsAt))}
                </Fact>
                <Fact label={a.pages.source}>{a.sources[page.plan.source]}</Fact>
              </>
            )}
          </dl>

          {/* The special offer this page has now: what, at what price, until when, and the admin's words. */}
          {offer && (
            <div data-qa="page-offer" className="flex items-start gap-3 rounded-control border border-accent bg-surface p-3">
              <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-accent text-on-accent">
                <Tag size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-caption text-fg-2">{a.pages.offerNow}</p>
                <p className="text-label text-fg">
                  {typeof offer.percent === 'number' && offer.percent > 0
                    ? a.pages.weeklyLine(offer.percent, dates.dateTime(offer.endsAt))
                    : a.pages.offerLine(offer.packageId ? t.packages[offer.packageId] : '', money(offer.price ?? 0), dates.day(offer.endsAt))}
                </p>
                {offer.note && (
                  <p dir="auto" className="mt-0.5 whitespace-pre-line text-caption text-fg-2">
                    {offer.note}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <button type="button" onClick={() => setPanel(panel === 'activate' ? null : 'activate')} aria-expanded={panel === 'activate'} data-qa="page-activate" className={buttonClass('primary')}>
              {a.pages.activate}
            </button>
            {page.plan && (
              <button type="button" onClick={() => setAsk('remove')} data-qa="page-remove-plan" className={buttonClass('danger')}>
                {a.pages.removePlan}
              </button>
            )}
            {page.plan?.state === 'active' && page.plan.packageId !== 'free' && (
              <button type="button" onClick={() => setPanel(panel === 'transfer' ? null : 'transfer')} aria-expanded={panel === 'transfer'} data-qa="page-transfer" className={buttonClass('secondary')}>
                {a.pages.transfer}
              </button>
            )}
            {page.status === 'active' && (
              <button type="button" onClick={() => setPanel(panel === 'offer' ? null : 'offer')} aria-expanded={panel === 'offer'} data-qa="page-offer-send" className={buttonClass('secondary')}>
                {a.pages.offer}
              </button>
            )}
            {offer && (
              <button type="button" onClick={() => setAsk('withdraw')} data-qa="page-offer-withdraw" className={buttonClass('secondary')}>
                {a.pages.withdraw}
              </button>
            )}
            <button type="button" onClick={() => setPanel(panel === 'edit' ? null : 'edit')} aria-expanded={panel === 'edit'} data-qa="page-edit" className={buttonClass('secondary')}>
              {a.common.change}
            </button>
            <button type="button" onClick={() => setPanel(panel === 'owner' ? null : 'owner')} aria-expanded={panel === 'owner'} data-qa="page-owner" className={buttonClass('secondary')}>
              {a.pages.changeOwner}
            </button>
            {page.status === 'active' ? (
              <button type="button" onClick={() => setAsk('block')} data-qa="page-block" className={buttonClass('danger')}>
                {a.pages.block}
              </button>
            ) : (
              <button type="button" onClick={() => setAsk('unblock')} data-qa="page-unblock" className={buttonClass('secondary')}>
                {a.pages.unblock}
              </button>
            )}
          </div>

          {panel === 'activate' && <ActivatePlan page={page} onCancel={() => setPanel(null)} onDone={(next) => run(async () => ({ page: next }), a.pages.activated)} />}
          {panel === 'transfer' && (
            <TransferPlan
              page={page}
              onCancel={() => setPanel(null)}
              onDone={(from, to) => {
                apply(from)
                onChanged(to)
                toast(a.pages.transferred)
                setPanel(null)
                onOpenPage(to.id)
              }}
            />
          )}
          {panel === 'edit' && <EditPage page={page} onCancel={() => setPanel(null)} onDone={(next) => run(async () => ({ page: next }), a.pages.saved)} />}
          {panel === 'offer' && (
            <SendOffer
              page={page}
              current={offer}
              onCancel={() => setPanel(null)}
              onDone={(sent) => {
                setOffer(sent)
                toast(a.pages.offerSent)
                setPanel(null)
              }}
            />
          )}
          {panel === 'owner' && <ChangeOwner page={page} onCancel={() => setPanel(null)} onDone={(next) => run(async () => ({ page: next }), a.pages.ownerChanged)} />}

          <section aria-label={a.pages.orders}>
            <h3 className="text-label text-fg-2">{a.pages.orders}</h3>
            {details.data.orders.length === 0 ? (
              <p className="mt-2 text-label text-fg-3">{a.accounts.noOrders}</p>
            ) : (
              <ul className="mt-2 flex flex-col divide-y divide-line rounded-control border border-line">
                {details.data.orders.map((order) => (
                  <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block break-words text-label text-fg">
                        {t.packages[order.packageId]} · <bdi>{money(order.amount)}</bdi>
                      </span>
                      <span className="block text-caption text-fg-3">
                        {a.methods[order.method]} · {dates.day(order.createdAt)}
                      </span>
                    </span>
                    <StatusPill tone={order.status === 'paid' ? 'good' : order.status === 'pending' ? 'warn' : order.status === 'refunded' ? 'bad' : 'neutral'}>{a.status.order[order.status]}</StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {page && (
        <>
          <Confirm
            open={ask === 'remove'}
            title={a.pages.removeTitle}
            body={a.pages.removeBody}
            confirm={a.pages.removePlan}
            variant="destructive"
            onClose={() => setAsk(null)}
            onConfirm={() => run(() => admin.removePlan(page.id), a.pages.removed)}
          />
          <Confirm
            open={ask === 'block'}
            title={a.pages.blockTitle(page.name)}
            body={a.pages.blockBody}
            confirm={a.pages.block}
            variant="destructive"
            onClose={() => setAsk(null)}
            onConfirm={() => run(() => admin.updatePage(page.id, { status: 'blocked' }), a.pages.saved)}
          />
          <Confirm
            open={ask === 'withdraw'}
            title={a.pages.withdrawTitle}
            body={a.pages.withdrawBody}
            confirm={a.pages.withdraw}
            variant="destructive"
            onClose={() => setAsk(null)}
            onConfirm={async () => {
              try {
                await admin.withdrawOffer(page.id)
                setOffer(null)
                toast(a.pages.withdrawn)
                setAsk(null)
              } catch (error) {
                toast(problem(error))
              }
            }}
          />
          <Confirm
            open={ask === 'unblock'}
            title={a.pages.unblock}
            body={a.accounts.unblockBody}
            confirm={a.pages.unblock}
            onClose={() => setAsk(null)}
            onConfirm={() => run(() => admin.updatePage(page.id, { status: 'active' }), a.pages.saved)}
          />
        </>
      )}
    </FormDialog>
  )
}

function SubForm({ title, hint, onSubmit, busy, error, submit, onCancel, children, qa }: { title: string; hint?: string; onSubmit: (event: FormEvent) => void; busy: boolean; error: string | null; submit: string; onCancel: () => void; children: ReactNode; qa?: string }) {
  const a = useAdminText()
  return (
    <form onSubmit={onSubmit} data-qa={qa} className="flex flex-col gap-4 rounded-control border border-line bg-subtle p-4">
      <div>
        <h3 className="text-body text-fg">{title}</h3>
        {hint && <p className="mt-1 text-label text-fg-2">{hint}</p>}
      </div>
      {children}
      <FormError text={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className={buttonClass('secondary')}>
          {a.common.cancel}
        </button>
        <BusyButton busy={busy} qa={qa ? `${qa}-submit` : undefined}>
          {submit}
        </BusyButton>
      </div>
    </form>
  )
}

function useSubmit<T>(work: () => Promise<T>, onDone: (value: T) => void) {
  const problem = useProblem()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      onDone(await work())
    } catch (failure) {
      setError(problem(failure))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, submit, setError }
}

/** A package's own length in months (one, two or three), as the form starts with it. */
const monthsOf = (id: PackageId) => getPackages().find((pkg) => pkg.id === id)?.months ?? 1

function ActivatePlan({ page, onCancel, onDone }: { page: AdminPage; onCancel: () => void; onDone: (page: AdminPage) => void }) {
  const { t } = useSettings()
  const a = useAdminText()
  const [packageId, setPackageId] = useState<PackageId>(page.plan?.packageId ?? 'basic')
  const [months, setMonths] = useState(String(monthsOf(packageId)))
  // What can be given: the packages on sale and the free plan (and the page's own package, if no longer sold).
  const choices = PACKAGE_IDS.filter((id) => id === 'free' || id === page.plan?.packageId || getPackages().some((pkg) => pkg.id === id && onSale(pkg)))
  const [endsAt, setEndsAt] = useState('')
  // The free plan lasts the days set under Packages (or until the date given here).
  const free = packageId === 'free'
  const action = useSubmit(async () => {
    const whole = Number(months)
    const length = endsAt ? { endsAt: new Date(`${endsAt}T23:59:59`).toISOString() } : free ? {} : { months: Number.isInteger(whole) && whole > 0 ? whole : 1 }
    return (await admin.activatePlan(page.id, { packageId, ...length })).page
  }, onDone)

  return (
    <SubForm title={a.pages.activate} hint={a.pages.activateHint} onSubmit={action.submit} busy={action.busy} error={action.error} submit={a.pages.activate} onCancel={onCancel} qa="activate-form">
      <SelectField
        label={a.pages.package}
        value={packageId}
        qa="activate-package"
        onChange={(value) => {
          setPackageId(value)
          setMonths(String(monthsOf(value)))
        }}
        options={choices.map((id) => ({ value: id, label: t.packages[id] }))}
      />
      <div className={cx('grid gap-4', !free && 'sm:grid-cols-2')}>
        {!free && (
          <Field label={a.pages.months}>
            {({ id }) => (
              <input
                id={id}
                type="text"
                inputMode="numeric"
                dir="ltr"
                disabled={Boolean(endsAt)}
                value={months}
                data-qa="activate-months"
                onChange={(e) => setMonths(e.target.value.replace(/[^\d]/g, '').slice(0, 2))}
                className={cx(inputClass(), 'h-control tabular-nums rtl:text-right disabled:opacity-45')}
              />
            )}
          </Field>
        )}
        <Field label={`${a.pages.endsAt} (${a.common.optional})`} hint={a.pages.endsAtHint}>
          {({ id, describedBy }) => <input id={id} type="date" dir="ltr" value={endsAt} aria-describedby={describedBy} data-qa="activate-ends" onChange={(e) => setEndsAt(e.target.value)} className={cx(inputClass(), 'h-control rtl:text-right')} />}
        </Field>
      </div>
    </SubForm>
  )
}

/** yyyy-mm-dd some days from now, in this device's time (a date field's value). */
function dayIn(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * Sends the page a special offer: a package on sale, its price (one tap or typed, below the package's price),
 * until a day (a week at first), and words for the customer; what it comes to shows under it. The page's
 * owner is told; another offer to the page replaces the one before.
 */
function SendOffer({ page, current, onCancel, onDone }: { page: AdminPage; current: SpecialOffer | null; onCancel: () => void; onDone: (offer: SpecialOffer) => void }) {
  const { t } = useSettings()
  const a = useAdminText()
  const core = useAdminCore()
  const dates = useDates()
  const sold = paidPackages(getPackages())
  const [packageId, setPackageId] = useState<PackageId>(() => sold.find((pkg) => pkg.recommended)?.id ?? sold[0]?.id ?? 'basic')
  const [price, setPrice] = useState('')
  const [ends, setEnds] = useState(() => dayIn(7))
  const [note, setNote] = useState('')
  const pkg = sold.find((item) => item.id === packageId)
  const sale = /^\d{1,9}$/.test(price) ? Number(price) : NaN
  // "For the price of N months" counts from the one-month package's price.
  const monthly = sold.find((item) => item.months === 1 && item.postLimit === pkg?.postLimit)?.price ?? null
  const choices = pkg ? quickPrices(pkg.price, pkg.months, monthly, core) : []
  // What is wrong before sending (the server checks again).
  const wrong = !pkg
    ? a.errors.package_off
    : Number.isNaN(sale) || sale < 1
      ? a.fieldInvalid(a.fields.price ?? a.pages.offerPrice)
      : sale >= pkg.price
        ? a.errors.offer_too_high
        : !ends
          ? a.fieldInvalid(a.fields.endsAt ?? a.pages.offerEnds)
          : null
  const action = useSubmit(async () => {
    if (!pkg) throw new Error('package_off')
    return (await admin.sendOffer(page.id, { packageId, price: sale, endsAt: new Date(`${ends}T23:59:59`).toISOString(), ...(note.trim() ? { note: note.trim() } : {}) })).offer
  }, onDone)
  const submit = (event: FormEvent) => {
    if (wrong) {
      event.preventDefault()
      action.setError(wrong)
      return
    }
    void action.submit(event)
  }
  return (
    <SubForm title={a.pages.offer} hint={a.pages.offerHint} onSubmit={submit} busy={action.busy} error={action.error} submit={a.pages.offerSend} onCancel={onCancel} qa="offer-form">
      {(current || page.plan?.state === 'active') && (
        <ul className="flex flex-col gap-1.5 text-label text-fg-2">
          {current && <li data-qa="offer-replaces">{a.pages.offerReplaces}</li>}
          {page.plan?.state === 'active' && <li data-qa="offer-running">{a.pages.offerRunning(dates.day(page.plan.endsAt))}</li>}
        </ul>
      )}
      <SelectField
        label={a.pages.package}
        value={packageId}
        qa="offer-package"
        onChange={(value) => {
          setPackageId(value)
          setPrice('')
        }}
        options={sold.map((item) => ({ value: item.id, label: `${t.packages[item.id]} · ${t.common.price(formatNumber(item.price))}` }))}
      />
      <QuickPrices id={`offer-quick-${page.id}`} choices={choices} value={sale} onPick={(value) => setPrice(String(value))} />
      {/* Inputs level across the row even when a label takes two lines. */}
      <div className="grid items-end gap-4 sm:grid-cols-2">
        <Field label={a.pages.offerPrice}>
          {({ id }) => (
            <input
              id={id}
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={price}
              data-qa="offer-price"
              onChange={(e) => {
                setPrice(e.target.value.replace(/[^\d]/g, '').slice(0, 9))
                action.setError(null)
              }}
              className={cx(inputClass(), 'h-control tabular-nums rtl:text-right')}
            />
          )}
        </Field>
        <Field label={a.pages.offerEnds}>
          {({ id }) => <input id={id} type="date" dir="ltr" required min={dayIn(0)} max={dayIn(365)} value={ends} data-qa="offer-ends" onChange={(e) => setEnds(e.target.value)} className={cx(inputClass(), 'h-control rtl:text-right')} />}
        </Field>
      </div>
      {pkg && !wrong && <OfferSummary price={pkg.price} sale={sale} perMonth={perMonthText(t, { ...pkg, salePrice: sale, saleEndsAt: null })} ends={ends} />}
      <Field label={`${a.pages.offerNote} (${a.common.optional})`} hint={a.pages.offerNoteHint}>
        {({ id, describedBy }) => (
          <TextArea id={id} dir="auto" maxLength={300} value={note} aria-describedby={describedBy} data-qa="offer-note" onChange={(e) => setNote(e.target.value)} />
        )}
      </Field>
    </SubForm>
  )
}

function TransferPlan({ page, onCancel, onDone }: { page: AdminPage; onCancel: () => void; onDone: (from: AdminPage, to: AdminPage) => void }) {
  const a = useAdminText()
  const [target, setTarget] = useState<AdminPage | null>(null)
  const action = useSubmit(
    async () => {
      if (!target) throw new Error('no target')
      return admin.transferPlan(page.id, target.id)
    },
    ({ from, to }) => onDone(from, to),
  )
  return (
    <SubForm title={a.pages.transfer} hint={a.pages.transferHint} onSubmit={action.submit} busy={action.busy} error={action.error} submit={a.pages.transfer} onCancel={onCancel} qa="transfer-form">
      <PagePicker label={a.pages.transferTo} value={target} onChange={setTarget} exclude={page.id} qa="transfer-target" />
    </SubForm>
  )
}

function EditPage({ page, onCancel, onDone }: { page: AdminPage; onCancel: () => void; onDone: (page: AdminPage) => void }) {
  const a = useAdminText()
  const [name, setName] = useState(page.name)
  const [url, setUrl] = useState(page.url ?? '')
  const action = useSubmit(async () => (await admin.updatePage(page.id, { name: name.trim(), url: url.trim() || null })).page, onDone)
  return (
    <SubForm title={a.common.change} onSubmit={action.submit} busy={action.busy} error={action.error} submit={a.common.save} onCancel={onCancel} qa="page-edit-form">
      <Field label={a.pages.name}>{({ id }) => <input id={id} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={cx(inputClass(), 'h-control')} />}</Field>
      <Field label={`${a.pages.url} (${a.common.optional})`} hint={a.pages.urlHint}>
        {({ id, describedBy }) => <input id={id} type="url" dir="ltr" maxLength={300} value={url} aria-describedby={describedBy} onChange={(e) => setUrl(e.target.value)} className={cx(inputClass(), 'h-control')} />}
      </Field>
    </SubForm>
  )
}

function ChangeOwner({ page, onCancel, onDone }: { page: AdminPage; onCancel: () => void; onDone: (page: AdminPage) => void }) {
  const a = useAdminText()
  const [owner, setOwner] = useState<AdminUser | null>(null)
  const action = useSubmit(async () => {
    if (!owner) throw new Error('no owner')
    return (await admin.updatePage(page.id, { ownerId: owner.id })).page
  }, onDone)
  return (
    <SubForm title={a.pages.changeOwner} onSubmit={action.submit} busy={action.busy} error={action.error} submit={a.pages.changeOwner} onCancel={onCancel} qa="owner-form">
      <AccountPicker label={a.pages.owner} value={owner} onChange={setOwner} qa="owner-picker" />
    </SubForm>
  )
}

function NewPageDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (page: AdminPage) => void }) {
  const a = useAdminText()
  const problem = useProblem()
  const [owner, setOwner] = useState<AdminUser | null>(null)
  const [platform, setPlatform] = useState<Platform>('facebook')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formId = 'admin-new-page'

  const reset = () => {
    setOwner(null)
    setPlatform('facebook')
    setName('')
    setUrl('')
    setError(null)
    setBusy(false)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!owner) {
      setError(a.fieldInvalid(a.pages.owner))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { page } = await admin.createPage({ ownerId: owner.id, platform, name: name.trim(), ...(url.trim() ? { url: url.trim() } : {}) })
      toast(a.pages.created)
      reset()
      onCreated(page)
    } catch (failure) {
      setError(problem(failure))
      setBusy(false)
    }
  }

  return (
    <FormDialog
      open={open}
      onClose={() => {
        reset()
        onClose()
      }}
      title={a.pages.add}
      qa="admin-new-page"
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass('secondary')}>
            {a.common.cancel}
          </button>
          <BusyButton busy={busy} form={formId} qa="new-page-create">
            {a.common.create}
          </BusyButton>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <AccountPicker label={a.pages.owner} value={owner} onChange={setOwner} qa="new-page-owner" />
        <Segmented
          name="new-page-platform"
          legend={a.pages.platform}
          value={platform}
          onChange={setPlatform}
          options={[
            { value: 'facebook', label: a.platforms.facebook },
            { value: 'instagram', label: a.platforms.instagram },
          ]}
        />
        <Field label={a.pages.name}>{({ id }) => <input id={id} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} data-qa="new-page-name" className={cx(inputClass(), 'h-control')} />}</Field>
        <Field label={`${a.pages.url} (${a.common.optional})`} hint={a.pages.urlHint}>
          {({ id, describedBy }) => <input id={id} type="url" dir="ltr" maxLength={300} value={url} aria-describedby={describedBy} onChange={(e) => setUrl(e.target.value)} data-qa="new-page-url" className={cx(inputClass(), 'h-control')} />}
        </Field>
        <FormError text={error} />
      </form>
    </FormDialog>
  )
}

