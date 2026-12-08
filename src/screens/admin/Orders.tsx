import { useEffect, useState, type FormEvent } from 'react'
import { useSettings } from '../../app/settings'
import { Plus, Receipt } from '../../components/icons'
import { buttonClass, Field, inputClass, Switch, TextArea, toast } from '../../components/ui'
import { ApiError, fetchPackageRows, type PackageRow } from '../../data/api'
import { getPackages, paidPackages } from '../../data/catalog'
import { cx } from '../../lib/cx'
import { OrderStatusPill } from './Accounts'
import { admin, PAYMENT_METHODS, type AdminPage, type Order, type OrderStatus, type PackageId, type PageNames, type PaymentMethod, type People } from './api'
import {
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
  SectionHeader,
  SelectField,
  useDates,
  useLoad,
  useMoney,
  usePaged,
  useProblem,
  When,
} from './kit'
import { PlanPill } from './Pages'
import { useAdminText } from './text'

/*
 * Orders: what customers ordered and what admins recorded. A waiting order is marked paid (the plan starts,
 * or its months are added) or cancelled; a paid one can be refunded (its months come off the plan). Each
 * change applies once, however often it is clicked. A new order takes today's price, or a lower amount
 * for a discount, and can be recorded as paid at once.
 */

type Filter = OrderStatus | 'all'

const initialFilter = (): Filter => {
  const status = new URLSearchParams(window.location.search).get('status')
  return status === 'pending' || status === 'paid' || status === 'cancelled' || status === 'refunded' ? status : 'all'
}

/** The packages an order can be added for: the paid ones on sale (the old Pro only while an admin sells it). */
const paidFor = (): PackageId[] => paidPackages(getPackages()).map((pkg) => pkg.id)

/** The months a package's name already says (two months, three months); the others: one. */
const NAMED_MONTHS: Partial<Record<PackageId, number>> = { pro2: 2, pro3: 3 }

/** "3 months", or "1 month · 2 months" when more than one period was bought. */
function useOrderName() {
  const { t } = useSettings()
  const a = useAdminText()
  return (order: Pick<Order, 'packageId' | 'months'>) => {
    const base = NAMED_MONTHS[order.packageId] ?? 1
    return order.months === base ? t.packages[order.packageId] : `${t.packages[order.packageId]} · ${a.orders.months(order.months)}`
  }
}

/** What a package costs today: the offer price while the offer runs. */
const priceToday = (row: PackageRow | undefined) => {
  if (!row) return 0
  const onSale = row.sale_price !== null && (!row.sale_ends_at || new Date(row.sale_ends_at) > new Date())
  return onSale ? (row.sale_price as number) : row.price
}

export function OrdersSection() {
  const a = useAdminText()
  const money = useMoney()
  const orderName = useOrderName()
  const [filter, setFilter] = useState<Filter>(initialFilter)
  const [open, setOpen] = useState<Order | null>(null)
  const [adding, setAdding] = useState(false)
  const [names, setNames] = useState<{ people: People; pages: PageNames }>({ people: {}, pages: {} })
  const list = usePaged(async (before) => {
    const page = await admin.orders({ before, ...(filter === 'all' ? {} : { status: filter }) })
    setNames((current) => ({ people: { ...current.people, ...page.people }, pages: { ...current.pages, ...page.pages } }))
    return { items: page.orders, next: page.next, people: page.people }
  }, filter)

  const replace = (order: Order) => {
    list.setItems((items) => items.map((item) => (item.id === order.id ? order : item)))
    setOpen(order)
  }

  return (
    <>
      <SectionHeader
        title={a.sections.orders}
        action={
          <button type="button" onClick={() => setAdding(true)} data-qa="admin-add-order" className={buttonClass('primary')}>
            <Plus size={18} />
            {a.orders.add}
          </button>
        }
      />
      <div className="mb-4">
        <FilterChips
          label={a.orders.status}
          value={filter}
          onChange={setFilter}
          qa="admin-filter"
          options={(['all', 'pending', 'paid', 'cancelled', 'refunded'] as const).map((value) => ({ value, label: a.orders.filters[value] }))}
        />
      </div>
      <ListState loading={list.state === 'loading'} error={list.state === 'failed' ? list.error : null} empty={list.items.length === 0} emptyText={a.common.noResults} emptyBody={a.common.noResultsBody} onRetry={list.reload} icon={Receipt}>
        <DataTable
          label={a.sections.orders}
          qa="admin-orders"
          rows={list.items}
          rowKey={(order) => order.id}
          onOpen={setOpen}
          title={(order) => <bdi>{names.pages[order.pageId]?.name ?? '—'}</bdi>}
          sub={(order) => (
            <>
              {orderName(order)} · <bdi>{personName(names.people, order.userId, a)}</bdi>
            </>
          )}
          aside={(order) => (
            <>
              <bdi className="text-label tabular-nums text-fg">{money(order.amount)}</bdi>
              <OrderStatusPill status={order.status} />
            </>
          )}
          columns={[
            {
              key: 'page',
              header: a.orders.page,
              cell: (order) => (
                <span className="block min-w-0">
                  <span className="block break-words">
                    <bdi>{names.pages[order.pageId]?.name ?? '—'}</bdi>
                  </span>
                  <span className="block break-words text-caption text-fg-2">
                    <bdi>{personName(names.people, order.userId, a)}</bdi>
                  </span>
                </span>
              ),
            },
            { key: 'package', header: a.orders.package, cell: (order) => orderName(order) },
            { key: 'amount', header: a.orders.amount, numeric: true, cell: (order) => <bdi>{money(order.amount)}</bdi> },
            { key: 'method', header: a.orders.method, cell: (order) => a.methods[order.method] },
            { key: 'status', header: a.orders.status, cell: (order) => <OrderStatusPill status={order.status} /> },
            { key: 'date', header: a.orders.date, cell: (order) => <When iso={order.createdAt} className="text-fg-2" /> },
          ]}
        />
        <LoadMore next={list.next} busy={list.state === 'more'} onMore={list.more} />
      </ListState>
      <OrderDialog order={open} names={names} onClose={() => setOpen(null)} onChanged={replace} />
      <NewOrderDialog
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(order, page) => {
          setAdding(false)
          if (page) setNames((current) => ({ ...current, pages: { ...current.pages, [page.id]: { name: page.name, platform: page.platform, ownerId: page.ownerId } } }))
          if (filter === 'all' || filter === order.status) list.setItems((items) => [order, ...items])
          setOpen(order)
        }}
      />
    </>
  )
}

type Ask = 'paid' | 'cancelled' | 'refunded' | null

function OrderDialog({ order, names, onClose, onChanged }: { order: Order | null; names: { people: People; pages: PageNames }; onClose: () => void; onChanged: (order: Order) => void }) {
  const { t } = useSettings()
  const a = useAdminText()
  const money = useMoney()
  const dates = useDates()
  const problem = useProblem()
  const orderName = useOrderName()
  const [ask, setAsk] = useState<Ask>(null)
  const [page, setPage] = useState<AdminPage | null>(null)
  const pageName = order ? (names.pages[order.pageId]?.name ?? '—') : ''
  // Paid online: its refund goes back to the FastPay account that paid, unless the admin says otherwise.
  const payer = order?.fastpay?.paidId ? (order.fastpay.payer ?? null) : null
  const [toFastpay, setToFastpay] = useState(true)
  useEffect(() => {
    if (ask === 'refunded') setToFastpay(true)
  }, [ask])

  const change = async (status: OrderStatus, done: string) => {
    if (!order) return
    try {
      const result = await admin.setOrderStatus(order.id, status, undefined, status === 'refunded' && payer !== null && toFastpay)
      setPage(result.page)
      onChanged(result.order)
      toast(done)
      setAsk(null)
    } catch (error) {
      // FastPay's own words when it does not send a refund back.
      const reason = error instanceof ApiError && error.code === 'refund_failed' && typeof error.details.reason === 'string' && error.details.reason ? ` (${error.details.reason})` : ''
      toast(`${problem(error)}${reason}`)
      setAsk(null)
    }
  }

  return (
    <FormDialog
      open={order !== null}
      onClose={() => {
        setPage(null)
        onClose()
      }}
      title={order ? `${orderName(order)} · ${pageName}` : a.sections.orders}
      qa="admin-order"
    >
      {order && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusPill status={order.status} />
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label={a.orders.page}>
              <bdi>{pageName}</bdi>
            </Fact>
            <Fact label={a.orders.customer}>
              <bdi>{personName(names.people, order.userId, a)}</bdi>
            </Fact>
            <Fact label={a.orders.package}>{orderName(order)}</Fact>
            <Fact label={a.orders.amount}>
              <bdi>{money(order.amount)}</bdi>
              {/* Ordered with a special offer an admin sent the page. */}
              {order.specialOfferId && <span className="block text-caption text-accent-text">{t.packages.special}</span>}
            </Fact>
            <Fact label={a.orders.method}>{a.methods[order.method]}</Fact>
            <Fact label={a.orders.date}>{dates.dateTime(order.createdAt)}</Fact>
            {order.paidAt && <Fact label={a.orders.filters.paid}>{dates.dateTime(order.paidAt)}</Fact>}
            <Fact label={a.orders.recordedBy}>
              <bdi>{order.createdBy === order.userId ? a.orders.customer : personName(names.people, order.createdBy, a)}</bdi>
            </Fact>
            {/* Paid (or tried) online: what to look for in FastPay's merchant panel (a refund is made there). */}
            {order.fastpay && order.fastpay.attempts.length > 0 && (
              <div className="col-span-2">
                <Fact label={a.orders.fastpay}>
                  <span data-qa="order-fastpay" className="block break-all">
                    <bdi>{order.fastpay.transactionId ?? order.fastpay.paidId ?? order.fastpay.attempts.at(-1)}</bdi>
                  </span>
                  <span className="block text-caption text-fg-3">
                    {order.fastpay.paidId ? a.orders.fastpayPaid(order.fastpay.paidId) : a.orders.fastpayTried(order.fastpay.attempts.length)}
                  </span>
                  {order.fastpay.payer && (
                    <span data-qa="order-fastpay-payer" className="block text-caption text-fg-3">
                      <bdi>{a.orders.fastpayPayer(order.fastpay.payer)}</bdi>
                    </span>
                  )}
                  {order.fastpay.refundId && (
                    <span data-qa="order-fastpay-refund" className="block text-caption text-fg-3">
                      <bdi>{a.orders.fastpayRefunded(order.fastpay.refundId)}</bdi>
                    </span>
                  )}
                </Fact>
              </div>
            )}
            {order.note && (
              <div className="col-span-2">
                <Fact label={a.orders.note}>
                  <bdi>{order.note}</bdi>
                </Fact>
              </div>
            )}
          </dl>
          {page && (
            <div className="flex flex-wrap items-center gap-2 rounded-control border border-line bg-subtle px-3 py-2.5">
              <span className="text-label text-fg-2">{a.pages.plan}:</span>
              <PlanPill page={page} />
            </div>
          )}
          {(order.status === 'pending' || order.status === 'paid') && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              {order.status === 'pending' && (
                <>
                  <button type="button" onClick={() => setAsk('paid')} data-qa="order-mark-paid" className={buttonClass('primary')}>
                    {a.orders.markPaid}
                  </button>
                  <button type="button" onClick={() => setAsk('cancelled')} data-qa="order-cancel" className={buttonClass('danger')}>
                    {a.orders.cancel}
                  </button>
                </>
              )}
              {order.status === 'paid' && (
                <button type="button" onClick={() => setAsk('refunded')} data-qa="order-refund" className={buttonClass('danger')}>
                  {a.orders.refund}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {order && (
        <>
          <Confirm
            open={ask === 'paid'}
            title={a.orders.paidTitle}
            body={a.orders.paidBody(t.packages[order.packageId], pageName)}
            confirm={a.orders.markPaid}
            onClose={() => setAsk(null)}
            onConfirm={() => change('paid', a.orders.paid)}
          />
          <Confirm
            open={ask === 'cancelled'}
            title={a.orders.cancelTitle}
            body={a.orders.cancelBody}
            confirm={a.orders.cancel}
            variant="destructive"
            onClose={() => setAsk(null)}
            onConfirm={() => change('cancelled', a.orders.cancelled)}
          />
          <Confirm
            open={ask === 'refunded'}
            title={a.orders.refundTitle}
            body={payer ? a.orders.refundFastpayBody : a.orders.refundBody}
            confirm={a.orders.refund}
            variant="destructive"
            onClose={() => setAsk(null)}
            onConfirm={() => change('refunded', a.orders.refunded)}
          >
            {/* Paid online: the money goes back to that FastPay account (or, switched off, the order is only marked). */}
            {payer && (
              <div data-qa="refund-to-fastpay" className="flex items-center gap-3 rounded-control border border-line px-3.5 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-label text-fg">{a.orders.toFastpay}</span>
                  <span className="block text-caption text-fg-2">
                    <bdi>{a.orders.toFastpayHint(payer)}</bdi>
                  </span>
                </span>
                <Switch checked={toFastpay} onChange={() => setToFastpay((value) => !value)} label={a.orders.toFastpay} qa="refund-to-fastpay-switch" />
              </div>
            )}
          </Confirm>
        </>
      )}
    </FormDialog>
  )
}

function NewOrderDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (order: Order, page: AdminPage | null) => void }) {
  const { t } = useSettings()
  const a = useAdminText()
  const money = useMoney()
  const problem = useProblem()
  const packages = useLoad(() => (open ? fetchPackageRows() : Promise.resolve([] as PackageRow[])), open ? 'open' : 'closed')
  const [page, setPage] = useState<AdminPage | null>(null)
  // The first package on sale (the one-month one, unless an admin took it off).
  const [packageId, setPackageId] = useState<PackageId>(() => paidFor()[0] ?? 'basic')
  const [quantity, setQuantity] = useState('1')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('fib')
  const [note, setNote] = useState('')
  const [paid, setPaid] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formId = 'admin-new-order'

  const count = Math.min(12, Math.max(1, Number(quantity) || 1))
  const listPrice = method === 'gift' ? 0 : priceToday(packages.data?.find((row) => row.id === packageId)) * count

  const reset = () => {
    setPage(null)
    setPackageId(paidFor()[0] ?? 'basic')
    setQuantity('1')
    setAmount('')
    setMethod('fib')
    setNote('')
    setPaid(false)
    setError(null)
    setBusy(false)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!page) {
      setError(a.fieldInvalid(a.orders.page))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await admin.createOrder({
        pageId: page.id,
        packageId,
        quantity: count,
        method,
        paid,
        ...(amount.trim() ? { amount: Number(amount) } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      toast(paid ? a.orders.paid : a.orders.created)
      reset()
      onCreated(result.order, result.page ?? page)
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
      title={a.orders.add}
      qa="admin-new-order"
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass('secondary')}>
            {a.common.cancel}
          </button>
          <BusyButton busy={busy} form={formId} qa="new-order-create">
            {paid ? a.orders.markPaid : a.common.create}
          </BusyButton>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <PagePicker label={a.orders.page} value={page} onChange={setPage} qa="new-order-page" />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label={a.orders.package} value={packageId} onChange={setPackageId} qa="new-order-package" options={paidFor().map((id) => ({ value: id, label: t.packages[id] }))} />
          <Field label={a.orders.quantity}>
            {({ id }) => (
              <input
                id={id}
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={quantity}
                data-qa="new-order-quantity"
                onChange={(e) => setQuantity(e.target.value.replace(/[^\d]/g, '').slice(0, 2))}
                className={cx(inputClass(), 'h-control tabular-nums rtl:text-right')}
              />
            )}
          </Field>
        </div>
        <SelectField label={a.orders.method} value={method} onChange={setMethod} qa="new-order-method" options={PAYMENT_METHODS.map((value) => ({ value, label: a.methods[value] }))} />
        <Field label={`${a.orders.amount} (${t.common.currency})`} hint={a.orders.amountHint(money(listPrice))}>
          {({ id, describedBy }) => (
            <input
              id={id}
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={amount}
              placeholder={String(listPrice)}
              aria-describedby={describedBy}
              data-qa="new-order-amount"
              onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, '').slice(0, 9))}
              className={cx(inputClass(), 'h-control tabular-nums rtl:text-right')}
            />
          )}
        </Field>
        <Field label={`${a.orders.note} (${a.common.optional})`}>
          {({ id }) => <TextArea id={id} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <div className="flex items-center gap-3 rounded-control border border-line px-3.5 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-label text-fg">{a.orders.paidNow}</span>
            <span className="block text-caption text-fg-2">{a.orders.paidNowHint}</span>
          </span>
          <Switch checked={paid} onChange={() => setPaid((v) => !v)} label={a.orders.paidNow} qa="new-order-paid" />
        </div>
        <FormError text={error} />
      </form>
    </FormDialog>
  )
}
