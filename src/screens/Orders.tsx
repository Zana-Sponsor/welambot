import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, ORDER_FILTERS, ordersPath, usePanel, useRouterActions, type OrderFilter } from '../app/router'
import { useSettings } from '../app/settings'
import { FileText, ImageIcon, MessageCircle, ShoppingBag } from '../components/icons'
import { Copy, Download, MapPin, Phone } from '../components/shopIcons'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { Modal, PanelHeader } from '../components/Overlay'
import { PlanLock } from '../components/PlanLock'
import { Avatar, buttonClass, EmptyState, ScreenHeader, Switch, toast } from '../components/ui'
import { ORDER_FIELDS } from '../data/orderForm'
import { answerOf, deleteOrder, exportOrders, listOrders, OWNER_STATUSES, phoneIntl, phoneShown, saveFile, sendReceipt, setOrderStatus, type Counts, type ShopOrder, type Told } from '../data/shop'
import { hasActivePaidPlan, selectedPage, setNewOrders, useApp } from '../data/store'
import { formatNumber, type Lang } from '../i18n'
import { shopText, type ShopField, type ShopMessages, type ShopStatus } from '../i18n/shop'
import { cx } from '../lib/cx'
import { receiptImage, receiptPdf } from '../lib/receipt'

/*
 * The selected page's orders from its order form in Messenger: the ones sent (or one status, or those the
 * buyer left unfinished), each with the buyer's details, a call or WhatsApp in one tap, its status (the buyer is
 * told in Messenger while Messenger allows), and the list as an Excel sheet for the delivery company. A
 * download of its own, fetched ahead like Plans.
 */

const DETAILS_TITLE = 'order-title'
/** The three ways to reach the buyer: an icon over a word, so they fit three in a row on any phone. */
const TILE = 'inline-flex min-h-14 flex-col items-center justify-center gap-1 rounded-control border px-1 py-2 text-center text-caption transition-colors duration-100'

/** Each status's colours: new orders stand out, finished ones are quiet, refused ones warn. */
const STATUS_TONE: Record<ShopStatus, string> = {
  received: 'bg-accent text-on-accent',
  approved: 'bg-tint text-accent-text',
  shipped: 'bg-tint text-accent-text',
  delivered: 'bg-subtle text-fg-2',
  rejected: 'bg-danger-tint text-danger',
  cancelled: 'bg-subtle text-fg-3',
  incomplete: 'bg-warn-tint text-warn',
}

function StatusPill({ status, w }: { status: ShopStatus; w: ShopMessages }) {
  return (
    <span data-qa="order-status" data-status={status} className={cx('inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-mark px-2.5 text-caption', STATUS_TONE[status])}>
      {w.statuses[status]}
    </span>
  )
}

const when = (order: ShopOrder) => new Date(order.placedAt ?? order.createdAt)
const total = (counts: Counts) => OWNER_STATUSES.reduce((sum, status) => sum + (counts[status] ?? 0), 0)

/** One order in the list: who, what, where; the row opens it. */
function OrderRow({ order, w, onOpen }: { order: ShopOrder; w: ShopMessages; onOpen: () => void }) {
  const { t } = useSettings()
  const name = order.buyerName || w.buyer
  const field = order.step && order.step !== 'confirm' ? w.fields[order.step as ShopField] : null
  return (
    <li>
      <button type="button" onClick={onOpen} data-qa="order-row" data-order={order.id} className="flex w-full items-start gap-3 p-4 text-start transition-colors duration-100 hover:bg-subtle">
        <Avatar name={name} size={40} tone={order.status === 'received' ? 1 : 0} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-label text-fg">
              <bdi>{name}</bdi>
            </span>
            <StatusPill status={order.status} w={w} />
          </span>
          <span className="mt-0.5 block truncate text-label text-fg-2">
            <bdi>{order.product}</bdi>
            {order.quantity ? ` · ${w.quantity(order.quantity)}` : ''}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption text-fg-3">
            <span data-qa="order-code" dir="ltr" className="tabular-nums">
              #{order.code}
            </span>
            {order.city && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin size={14} className="shrink-0 text-icon" />
                <bdi className="truncate">{order.city}</bdi>
              </span>
            )}
            {order.phone && (
              <span dir="ltr" className="tabular-nums">
                {phoneShown(order.phone)}
              </span>
            )}
            {field && <span className="text-warn">{w.stepAt(field)}</span>}
            <span className="ms-auto tabular-nums">{t.formatDayTime(when(order))}</span>
          </span>
        </span>
      </button>
    </li>
  )
}

/** A detail of the order: its name, then its value (absent details are not shown). */
function Detail({ label, value, copy }: { label: string; value: string | null; copy?: () => void }) {
  if (!value) return null
  return (
    <div className="flex items-start gap-3 py-2.5">
      <dt className="w-24 shrink-0 text-label text-fg-3">{label}</dt>
      {/* Every value starts where the page reads from (a number or a Latin size too), in its own direction. */}
      <dd className="min-w-0 flex-1 whitespace-pre-line break-words text-start text-label text-fg">
        <bdi>{value}</bdi>
      </dd>
      {copy && (
        <button type="button" onClick={copy} aria-label={`${label}: ${value}`} className="-my-1.5 inline-flex size-control shrink-0 items-center justify-center rounded-control hover:bg-subtle">
          <Copy size={18} className="text-icon" />
        </button>
      )}
    </div>
  )
}

/** A receipt's file: shared on a phone (WhatsApp, Viber, a delivery company), else downloaded. */
function deliverFile(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type })
  const phone = window.matchMedia?.('(pointer: coarse)').matches
  if (phone && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    // Refused (no tap left to share with): downloaded instead; closed by the person: nothing.
    navigator.share({ files: [file] }).catch((error: unknown) => {
      if ((error as { name?: string } | null)?.name !== 'AbortError') saveFile(blob, name)
    })
    return
  }
  saveFile(blob, name)
}

type ReceiptFile = 'pdf' | 'image'

/**
 * The order's receipt files, made ahead while the order is open (a phone shares a file only right after a tap):
 * the PDF in the owner's language, the picture in the buyer's.
 */
function useReceipts(order: ShopOrder, pageName: string, lang: Lang) {
  const make = useCallback(
    (kind: ReceiptFile) => (kind === 'pdf' ? receiptPdf({ order, pageName, lang }) : receiptImage({ order, pageName, lang: order.lang })),
    [order, pageName, lang],
  )
  // The files made for this order as it is now (made for an older version of it: made again).
  const [made, setMade] = useState<{ by: typeof make | null; pdf?: Blob; image?: Blob }>({ by: null })
  useEffect(() => {
    if (order.status === 'incomplete') return
    let gone = false
    const start = window.setTimeout(() => {
      void (async () => {
        try {
          const pdf = await make('pdf')
          if (gone) return
          setMade({ by: make, pdf })
          const image = await make('image')
          if (!gone) setMade({ by: make, pdf, image })
        } catch {
          // Made when tapped instead.
        }
      })()
    }, 250)
    return () => {
      gone = true
      window.clearTimeout(start)
    }
  }, [make, order.status])
  const ready: { pdf?: Blob; image?: Blob } = made.by === make ? made : {}
  return { ready, make }
}

/** One order: its code, the buyer's details, calling them, the receipt, its status, deleting it. */
function OrderDetails({ order, w, onChanged, onDeleted, onClose }: { order: ShopOrder; w: ShopMessages; onChanged: (order: ShopOrder) => void; onDeleted: (id: string) => void; onClose: () => void }) {
  const { t, lang } = useSettings()
  const app = useApp()
  const pageName = app.pages.find((page) => page.id === order.pageId)?.name ?? ''
  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState<ShopStatus | 'delete' | null>(null)
  const [making, setMaking] = useState<ReceiptFile | null>(null)
  const [confirming, setConfirming] = useState(false)
  const receipts = useReceipts(order, pageName, lang)
  const copy = (value: string) => {
    void navigator.clipboard?.writeText(value).then(
      () => toast(w.copied),
      () => undefined,
    )
  }
  const file = async (kind: ReceiptFile) => {
    const name = `welambot-${order.code}.${kind === 'pdf' ? 'pdf' : 'png'}`
    const ready = receipts.ready[kind]
    // Ready: shared or saved within the tap.
    if (ready) return deliverFile(ready, name)
    if (making) return
    setMaking(kind)
    try {
      deliverFile(await receipts.make(kind), name)
    } catch {
      toast(w.receiptFailed)
    } finally {
      setMaking(null)
    }
  }
  const change = async (status: ShopStatus) => {
    if (busy || status === order.status) return
    setBusy(status)
    try {
      const { order: saved, told } = await setOrderStatus(order.id, status, notify)
      let shown = { ...order, ...saved }
      // Approved, and the buyer is told: the receipt goes too, as a PDF in the buyer's own language (sent now, or
      // waiting with the news).
      let receipt: Told = 'off'
      if (status === 'approved' && notify && told !== 'off' && told !== 'failed') {
        try {
          const pdf = await receiptPdf({ order: shown, pageName, lang: order.lang })
          const sent = await sendReceipt(order.id, pdf)
          receipt = sent.told
          shown = { ...shown, ...sent.order }
        } catch {
          // The status and its message went; the receipt did not.
        }
      }
      onChanged(shown)
      toast(told === 'queued' ? w.queued : told === 'sent' ? (receipt === 'sent' ? w.toldReceipt : w.told) : notify && told !== 'off' ? w.notTold : w.changed(w.statuses[status]))
    } catch {
      toast(w.saveFailed)
    } finally {
      setBusy(null)
    }
  }
  const remove = async () => {
    setBusy('delete')
    try {
      await deleteOrder(order.id)
      onDeleted(order.id)
      toast(w.deleted)
      onClose()
    } catch {
      toast(w.saveFailed)
      setBusy(null)
    }
  }
  const name = order.buyerName || w.buyer
  const sent = order.status !== 'incomplete'
  return (
    <>
      <PanelHeader id={DETAILS_TITLE} title={name} onClose={onClose} closeLabel={w.close} />
      <div data-qa="order-details" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2">
          <StatusPill status={order.status} w={w} />
          <span className="text-caption text-fg-3 tabular-nums">
            {order.placedAt ? w.placedAt : w.startedAt}: {t.formatDayTime(when(order))}
          </span>
        </div>
        <div data-qa="order-code-card" className="mt-4 flex items-center gap-3 rounded-control bg-subtle py-1.5 pe-1.5 ps-4">
          <span className="min-w-0 flex-1 text-label text-fg-3">{w.code}</span>
          <span data-qa="order-code-value" dir="ltr" className="text-body text-fg tabular-nums">
            {order.code}
          </span>
          <button type="button" onClick={() => copy(order.code)} aria-label={`${w.code}: ${order.code}`} data-qa="order-code-copy" className="inline-flex size-control shrink-0 items-center justify-center rounded-control hover:bg-tint">
            <Copy size={18} className="text-icon" />
          </button>
        </div>
        {order.phone && (
          <div className="mt-4 grid grid-cols-3 gap-2">
            <a href={`tel:${phoneIntl(order.phone)}`} data-qa="order-call" className={cx(TILE, 'border-accent bg-accent text-on-accent hover:bg-accent-hover')}>
              <Phone size={20} />
              {w.call}
            </a>
            <a href={`https://wa.me/${phoneIntl(order.phone).slice(1)}`} target="_blank" rel="noopener noreferrer" data-qa="order-whatsapp" className={cx(TILE, 'border-line-strong bg-surface text-fg hover:bg-subtle')}>
              <MessageCircle size={20} className="text-icon" />
              {w.whatsapp}
            </a>
            <button type="button" onClick={() => copy(order.phone ?? '')} data-qa="order-copy" className={cx(TILE, 'border-line-strong bg-surface text-fg hover:bg-subtle')}>
              <Copy size={20} className="text-icon" />
              {w.copy}
            </button>
          </div>
        )}
        <dl className="mt-4 divide-y divide-line rounded-card border border-line bg-surface px-4 shadow-card">
          <Detail label={w.fields.phone} value={order.phone ? phoneShown(order.phone) : null} />
          <Detail label={w.product} value={order.product} />
          <Detail label={w.price} value={order.price || null} />
          {ORDER_FIELDS.filter((field) => field !== 'notes' && order.steps.includes(field)).map((field) => (
            <Detail key={field} label={w.fields[field]} value={field === 'quantity' ? (order.quantity ? formatNumber(order.quantity) : null) : answerOf(order, field)} />
          ))}
          <Detail label={w.fields.city} value={order.city} />
          <Detail label={w.fields.address} value={order.address} copy={order.address ? () => copy([order.city, order.address].filter(Boolean).join('، ')) : undefined} />
          {order.steps.includes('notes') && <Detail label={w.fields.notes} value={order.notes} />}
        </dl>
        {sent && (
          <section aria-labelledby="order-receipt-title" className="mt-5">
            <h3 id="order-receipt-title" className="text-label text-fg">
              {w.receipt}
            </h3>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(['pdf', 'image'] as const).map((kind) => {
                const Icon = kind === 'pdf' ? FileText : ImageIcon
                return (
                  <button key={kind} type="button" onClick={() => void file(kind)} disabled={making !== null} data-qa="order-receipt" data-kind={kind} className={buttonClass('secondary', 'w-full')}>
                    <Icon size={18} className="text-icon" />
                    {making === kind ? w.receiptMaking : kind === 'pdf' ? w.receiptPdf : w.receiptImage}
                  </button>
                )
              })}
            </div>
          </section>
        )}
        <section aria-labelledby="order-status-title" className="mt-5">
          <h3 id="order-status-title" className="text-label text-fg">
            {w.statusTitle}
          </h3>
          <div role="group" aria-labelledby="order-status-title" className="mt-2 grid grid-cols-2 gap-2 min-[420px]:grid-cols-3">
            {OWNER_STATUSES.map((status) => {
              const current = order.status === status
              return (
                <button
                  key={status}
                  type="button"
                  aria-pressed={current}
                  disabled={busy !== null}
                  onClick={() => void change(status)}
                  data-qa="order-set-status"
                  data-status={status}
                  className={cx(
                    'inline-flex h-control items-center justify-center rounded-control border px-2 text-label transition-colors duration-100 disabled:opacity-60',
                    current ? 'border-accent bg-tint text-accent-text' : 'border-line-strong text-fg hover:bg-subtle',
                  )}
                >
                  <span className="truncate">{busy === status ? '…' : w.statuses[status]}</span>
                </button>
              )
            })}
          </div>
          <div className="mt-3 flex items-center gap-3 rounded-control bg-subtle p-3">
            <div className="min-w-0 flex-1">
              <p className="text-label text-fg">{w.notify}</p>
              <p className="text-caption text-fg-3">{order.canTell ? w.notifyHint : w.notifyClosed}</p>
            </div>
            <Switch checked={notify} onChange={() => setNotify((value) => !value)} label={w.notify} qa="order-notify" />
          </div>
          {order.waiting > 0 && (
            <p data-qa="order-waiting" className="mt-2 flex items-center gap-1.5 text-caption text-fg-3">
              <MessageCircle size={14} className="shrink-0 text-icon" />
              {w.waiting}
            </p>
          )}
        </section>
        <div className="mt-6 border-t border-line pt-4">
          {confirming ? (
            <div role="alertdialog" aria-labelledby="order-delete-title" className="rounded-card border border-danger p-4">
              <p id="order-delete-title" className="text-label text-fg">
                {w.deleteTitle}
              </p>
              <p className="mt-0.5 text-caption text-fg-3">{w.deleteBody}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => void remove()} disabled={busy !== null} data-qa="order-delete-confirm" className={buttonClass('destructive')}>
                  {w.deleteOrder}
                </button>
                <button type="button" onClick={() => setConfirming(false)} className={buttonClass('secondary')}>
                  {w.keep}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} data-qa="order-delete" className={buttonClass('danger')}>
              {w.deleteOrder}
            </button>
          )}
        </div>
      </div>
    </>
  )
}

export function OrdersScreen({ filter }: { filter: OrderFilter }) {
  const { t, lang } = useSettings()
  const w = shopText[lang]
  const app = useApp()
  const page = selectedPage(app)
  const { navigate, openOverlay, closeOverlay } = useRouterActions()
  const details = usePanel('order')
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [orders, setOrders] = useState<ShopOrder[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [counts, setCounts] = useState<Counts>({})
  const [more, setMore] = useState(false)
  const [exporting, setExporting] = useState(false)
  const asked = useRef(0)
  // The order open in its panel: kept in the list when the list comes again.
  const openId = useRef<string | null>(null)
  const pageId = page?.id ?? ''
  const instagram = page?.platform === 'instagram'

  // `quiet`: the list as it is stays in view meanwhile (a new order came while it is open); failing, it stays.
  const load = useCallback(
    async (quiet = false) => {
      if (!pageId || instagram) return
      const call = (asked.current += 1)
      if (!quiet) setState('loading')
      try {
        const found = await listOrders(pageId, filter)
        if (call !== asked.current) return
        // Quiet, the orders already shown below the first page stay, and so does the one open in its panel.
        const kept = (order: ShopOrder) => !found.orders.some((fresh) => fresh.id === order.id) && (found.next !== null || order.id === openId.current)
        setOrders((list) => (quiet ? [...found.orders, ...list.filter(kept)] : found.orders))
        if (!quiet) setNext(found.next)
        setCounts(found.counts)
        setState('ready')
        setNewOrders(pageId, found.counts.received ?? 0)
      } catch {
        if (call === asked.current && !quiet) setState('error')
      }
    },
    [pageId, filter, instagram],
  )

  useEffect(() => {
    void load()
  }, [load])

  // A buyer's order arrived while the list is open (the real-time line says so at once; else the minute's
  // check): it comes into the list.
  const fresh = app.newOrders[pageId] ?? 0
  const shown = counts.received ?? 0
  useEffect(() => {
    if (state === 'ready' && fresh !== shown) void load(true)
  }, [fresh, shown, state, load])

  // An order changed on another device (the real-time line): the list again, quietly.
  const elsewhere = app.ordersChanged ?? 0
  const seenElsewhere = useRef(elsewhere)
  useEffect(() => {
    if (elsewhere === seenElsewhere.current) return
    seenElsewhere.current = elsewhere
    if (state === 'ready') void load(true)
  }, [elsewhere, state, load])

  useEffect(() => {
    openId.current = details.open ? (details.param ?? null) : null
  }, [details.open, details.param])

  // An order whose status left this list stays in view while it is open; closed, it goes.
  useEffect(() => {
    if (!details.open) setOrders((list) => list.filter((order) => filter === 'all' || order.status === filter))
  }, [details.open, filter])

  const loadMore = async () => {
    if (!next || more) return
    setMore(true)
    try {
      const found = await listOrders(pageId, filter, next)
      setOrders((list) => [...list, ...found.orders.filter((order) => !list.some((kept) => kept.id === order.id))])
      setNext(found.next)
    } catch {
      toast(w.failed)
    } finally {
      setMore(false)
    }
  }

  const download = async () => {
    if (exporting) return
    setExporting(true)
    try {
      await exportOrders(pageId, filter, lang)
      toast(w.exported)
    } catch {
      toast(w.exportFailed)
    } finally {
      setExporting(false)
    }
  }

  // A status changed: the list and the counts follow (an order that left this list's status leaves it).
  const changed = (saved: ShopOrder) => {
    const before = orders.find((order) => order.id === saved.id)
    setOrders((list) => list.map((order) => (order.id === saved.id ? saved : order)).filter((order) => filter === 'all' || order.status === filter || order.id === details.param))
    if (before && before.status !== saved.status) {
      const nextCounts = { ...counts, [before.status]: Math.max(0, (counts[before.status] ?? 1) - 1), [saved.status]: (counts[saved.status] ?? 0) + 1 }
      setCounts(nextCounts)
      setNewOrders(pageId, nextCounts.received ?? 0)
    }
  }
  const deleted = (id: string) => {
    const gone = orders.find((order) => order.id === id)
    setOrders((list) => list.filter((order) => order.id !== id))
    if (gone) {
      const nextCounts = { ...counts, [gone.status]: Math.max(0, (counts[gone.status] ?? 1) - 1) }
      setCounts(nextCounts)
      setNewOrders(pageId, nextCounts.received ?? 0)
    }
  }

  const open = orders.find((order) => order.id === details.param)
  const paid = page ? hasActivePaidPlan(page) : false
  const nothing = state === 'ready' && total(counts) === 0 && !counts.incomplete

  const header = (
    <ScreenHeader
      title={t.nav.orders}
      sub={<span className="text-label text-fg-3">{w.ordersHint}</span>}
      action={
        !instagram && total(counts) > 0 ? (
          <button type="button" onClick={() => void download()} disabled={exporting} aria-busy={exporting} data-qa="orders-export" className={buttonClass('secondary')}>
            {exporting ? <LoaderMark size={18} /> : <Download size={18} className="text-icon" />}
            {exporting ? w.exporting : w.exportExcel}
          </button>
        ) : undefined
      }
    />
  )

  if (instagram) {
    return (
      <div data-qa="orders-screen" className="max-w-[880px]">
        {header}
        <EmptyState icon={ShoppingBag} title={w.instagramTitle} body={w.instagramBody} />
      </div>
    )
  }

  return (
    <div data-qa="orders-screen" className="max-w-[880px]">
      {header}
      {nothing && !paid ? (
        <PlanLock qa="orders-lock" title={w.freeTitle} body={w.freeBody} action={w.freeAction} />
      ) : nothing ? (
        <EmptyState icon={ShoppingBag} title={w.emptyTitle} body={w.emptyBody} action={{ label: w.emptyAction, to: '/templates', qa: 'orders-setup' }} />
      ) : (
        <>
          <nav aria-label={t.nav.orders} data-qa="order-filters" className="-mx-4 mb-4 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0">
            <ul className="flex w-max gap-2">
              {ORDER_FILTERS.map((name) => {
                const count = name === 'all' ? total(counts) : (counts[name] ?? 0)
                const current = name === filter
                if (name !== 'all' && name !== filter && count === 0) return null
                return (
                  <li key={name}>
                    <Link
                      to={ordersPath(name)}
                      aria-current={current ? 'page' : undefined}
                      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                        // Another list of the same screen: in place of this one in the history.
                        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                        event.preventDefault()
                        navigate(ordersPath(name), { replace: true })
                      }}
                      data-qa="order-filter"
                      data-filter={name}
                      className={cx(
                        'inline-flex h-control items-center gap-2 whitespace-nowrap rounded-control border px-4 text-label transition-colors duration-100',
                        current ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-surface text-fg hover:bg-subtle',
                      )}
                    >
                      {name === 'all' ? w.all : w.statuses[name]}
                      <span className={cx('tabular-nums', current ? 'text-on-accent' : 'text-fg-3')}>{formatNumber(count)}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </nav>
          {state === 'loading' ? (
            <ScreenLoader label={t.common.loading} />
          ) : state === 'error' ? (
            <EmptyState icon={ShoppingBag} title={w.failed} body={w.failedBody} action={{ label: w.retry, onClick: () => void load(), qa: 'orders-retry' }} />
          ) : orders.length === 0 ? (
            <EmptyState icon={ShoppingBag} title={w.emptyFilter} body={w.emptyFilterBody} action={{ label: w.showAll, to: '/orders', qa: 'orders-show-all' }} />
          ) : (
            <>
              <ul data-qa="orders-list" className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
                {orders.map((order) => (
                  <OrderRow key={order.id} order={order} w={w} onOpen={() => openOverlay('order', order.id)} />
                ))}
              </ul>
              {next && (
                <div className="mt-4 flex justify-center">
                  <button type="button" onClick={() => void loadMore()} disabled={more} aria-busy={more} data-qa="orders-more" className={buttonClass('secondary', 'min-w-40')}>
                    {more && <LoaderMark size={20} />}
                    {more ? t.common.loading : w.loadMore}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      <Modal open={details.open && Boolean(open)} onClose={closeOverlay} labelledBy={DETAILS_TITLE} qa="order">
        {open && <OrderDetails key={open.id} order={open} w={w} onChanged={changed} onDeleted={deleted} onClose={closeOverlay} />}
      </Modal>
    </div>
  )
}
