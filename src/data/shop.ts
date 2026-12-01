import type { OrderFilter } from '../app/router'
import type { Lang } from '../i18n'
import type { ShopStatus } from '../i18n/shop'
import { API_URL, apiCall, ApiError } from './api'
import type { OrderCategory } from './demo'

/*
 * The Orders screen's data: buyers' orders from a page's order form in Messenger. Live, Welambot's server keeps
 * them (each page's own, for its owner); the demo keeps a few in this browser, to try every button. Part of the
 * Orders screen's download.
 */

export interface ShopOrder {
  id: string
  pageId: string
  buyerName: string
  /** The language the buyer was asked in. */
  lang: 'ckb' | 'ar'
  category: OrderCategory
  product: string
  price: string
  phone: string | null
  city: string | null
  address: string | null
  size: string | null
  color: string | null
  quantity: number | null
  notes: string | null
  status: ShopStatus
  /** While the buyer fills it: the question waiting for an answer. */
  step: string | null
  steps: string[]
  placedAt: string | null
  createdAt: string
  /** Whether Messenger still lets the page tell the buyer about a change (24 hours after their last message). */
  canTell: boolean
}

export type Counts = Partial<Record<ShopStatus, number>>

export interface OrderPage {
  orders: ShopOrder[]
  next: string | null
  counts: Counts
}

/** What became of telling the buyer: sent, outside Messenger's 24 hours, refused, or nothing to tell. */
export type Told = 'sent' | 'window' | 'failed' | 'off'

/** The statuses an owner sets. */
export const OWNER_STATUSES: readonly ShopStatus[] = ['received', 'approved', 'shipped', 'delivered', 'rejected', 'cancelled']

const statusOf = (filter: OrderFilter) => (filter === 'all' ? 'placed' : filter)

/** 07501234567 as 0750 123 4567. */
export const phoneShown = (phone: string) => (/^07\d{9}$/.test(phone) ? `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}` : phone)
/** For calling and WhatsApp: +9647501234567. */
export const phoneIntl = (phone: string) => `+964${phone.slice(1)}`

/** Saves a file the browser has made. */
function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

const today = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

// ------------------------------------------------------------------ the demo's orders

const DEMO_KEY = 'welambot.demo.orders.v1'
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

function seed(): ShopOrder[] {
  const base = { pageId: 'p1', lang: 'ckb' as const, category: 'clothing' as const, product: 'جانتای چەرمی دەستکرد', price: '35,000 دینار', size: null, steps: ['phone', 'city', 'address', 'color', 'quantity', 'notes', 'confirm'], step: null }
  return [
    { ...base, id: 'so_d1', buyerName: 'سارا ئەحمەد', phone: '07501234567', city: 'هەولێر', address: 'گەڕەکی ئازادی، نزیک مزگەوتی گەورە', color: 'قاوەیی', quantity: 1, notes: null, status: 'received', placedAt: ago(25), createdAt: ago(29), canTell: true },
    { ...base, id: 'so_d2', buyerName: 'علی حەسەن', phone: '07701234567', city: 'سلێمانی', address: 'شەقامی سالم، نزیک پارکی ئازادی', color: 'ڕەش', quantity: 2, notes: 'تکایە ئێوارە بیگەیەنن', status: 'received', placedAt: ago(130), createdAt: ago(136), canTell: true },
    { ...base, id: 'so_d3', buyerName: 'ڕێژنە کەریم', phone: '07511234567', city: 'دهۆک', address: 'مالتا، شەقامی نەورۆز', color: 'قاوەیی', quantity: 1, notes: null, status: 'approved', placedAt: ago(26 * 60), createdAt: ago(26 * 60 + 5), canTell: false },
    { ...base, id: 'so_d4', lang: 'ar', buyerName: 'محمد عبدالله', phone: '07801234567', city: 'کەرکووک', address: 'حي العروبة، قرب جامع النور', color: 'ڕەش', quantity: 1, notes: null, status: 'shipped', placedAt: ago(2 * 24 * 60), createdAt: ago(2 * 24 * 60 + 7), canTell: false },
    { ...base, id: 'so_d5', buyerName: 'شیلان عومەر', phone: '07501112233', city: 'هەولێر', address: 'ئەنکاوە، نزیک قوتابخانەی ئاشتی', color: 'قاوەیی', quantity: 3, notes: null, status: 'delivered', placedAt: ago(4 * 24 * 60), createdAt: ago(4 * 24 * 60 + 6), canTell: false },
    { ...base, id: 'so_d6', buyerName: 'هێمن', phone: '07504567890', city: null, address: null, color: null, quantity: null, notes: null, status: 'incomplete', step: 'city', placedAt: null, createdAt: ago(180), canTell: true },
  ]
}

function demoOrders(): ShopOrder[] {
  try {
    const raw = window.localStorage.getItem(DEMO_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : null
    if (Array.isArray(list)) return list as ShopOrder[]
  } catch {
    // Unreadable: the seed again.
  }
  return seed()
}

function keepDemo(orders: ShopOrder[]) {
  try {
    window.localStorage.setItem(DEMO_KEY, JSON.stringify(orders))
  } catch {
    // Private mode: the demo still works for this visit.
  }
}

function countsOf(orders: readonly ShopOrder[]): Counts {
  const counts: Counts = {}
  for (const order of orders) counts[order.status] = (counts[order.status] ?? 0) + 1
  return counts
}

const pause = () => new Promise((resolve) => window.setTimeout(resolve, 120))

// ------------------------------------------------------------------ what the screen calls

export async function listOrders(pageId: string, filter: OrderFilter, before: string | null = null): Promise<OrderPage> {
  if (__LIVE__) {
    const query = new URLSearchParams({ pageId, status: statusOf(filter), limit: '30', ...(before ? { before } : {}) })
    return apiCall<OrderPage>(`/v1/my/shop-orders?${query}`)
  }
  await pause()
  const all = demoOrders().filter((order) => order.pageId === pageId)
  const wanted = all
    .filter((order) => (filter === 'all' ? order.status !== 'incomplete' : order.status === filter))
    .filter((order) => !before || order.createdAt < before)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const orders = wanted.slice(0, 30)
  return { orders, next: wanted.length > 30 ? (orders.at(-1)?.createdAt ?? null) : null, counts: countsOf(all) }
}

export async function setOrderStatus(id: string, status: ShopStatus, notify: boolean): Promise<{ order: ShopOrder; told: Told }> {
  if (__LIVE__) return apiCall(`/v1/my/shop-orders/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status, notify } })
  await pause()
  const orders = demoOrders()
  const order = orders.find((entry) => entry.id === id)
  if (!order) throw new ApiError(404, 'not_found')
  const told: Told = !notify || status === 'received' ? 'off' : order.canTell ? 'sent' : 'window'
  const changed = { ...order, status, step: null }
  keepDemo(orders.map((entry) => (entry.id === id ? changed : entry)))
  return { order: changed, told }
}

export async function deleteOrder(id: string): Promise<void> {
  if (__LIVE__) {
    await apiCall(`/v1/my/shop-orders/${encodeURIComponent(id)}`, { method: 'DELETE' })
    return
  }
  await pause()
  keepDemo(demoOrders().filter((entry) => entry.id !== id))
}

/**
 * The list as a file for the delivery company: live, the server's Excel sheet (in the app's language); the
 * demo, a CSV that Excel opens.
 */
export async function exportOrders(pageId: string, filter: OrderFilter, lang: Lang): Promise<void> {
  if (__LIVE__) {
    const query = new URLSearchParams({ pageId, status: statusOf(filter), lang })
    let response: Response
    try {
      response = await fetch(`${API_URL}/v1/my/shop-orders/export?${query}`, { credentials: 'include' })
    } catch {
      throw new ApiError(0, 'offline')
    }
    if (!response.ok) throw new ApiError(response.status, 'export_failed')
    saveFile(await response.blob(), `welambot-orders-${today()}.xlsx`)
    return
  }
  const rows = demoOrders()
    .filter((order) => order.pageId === pageId && (filter === 'all' ? order.status !== 'incomplete' : order.status === filter))
    .sort((a, b) => (a.placedAt ?? a.createdAt).localeCompare(b.placedAt ?? b.createdAt))
  const cell = (value: string | number | null) => `"${String(value ?? '').replace(/"/g, '""')}"`
  const lines = [
    ['#', 'Date', 'Buyer', 'Mobile', 'City', 'Address', 'Product', 'Price', 'Size', 'Colour', 'Quantity', 'Note', 'Status'],
    ...rows.map((order, index) => [index + 1, order.placedAt ?? order.createdAt, order.buyerName, order.phone, order.city, order.address, order.product, order.price, order.size, order.color, order.quantity, order.notes, order.status]),
  ].map((row) => row.map(cell).join(','))
  saveFile(new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }), `welambot-orders-${today()}.csv`)
}
