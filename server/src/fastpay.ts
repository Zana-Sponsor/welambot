import { randomBytes } from 'node:crypto'
import type { Fetch } from './graph.ts'

/*
 * FastPay, Iraq's wallet, as Welambot's customers pay with it. Two ways, each try with its own FastPay order id:
 *
 *   web  ("WB…"): FastPay's payment page (its payment gateway). The server asks for a page for the order and
 *        sends the customer there; FastPay brings them back to the site.
 *   app  ("WQ…"): a payment QR (FastPay's QR API). On a phone, a link opens the FastPay app at the payment; on
 *        a computer, the QR is scanned with the app. The customer comes back to the site by themselves.
 *
 * FastPay also tells the server of a successful payment (the IPN, to the address set in its merchant panel).
 * Neither the customer's return nor the IPN is trusted: the server asks FastPay itself about the id (the id's
 * first letters say which of its APIs) before an order counts as paid. A refund goes back to the FastPay
 * account that paid, through the API that took the payment.
 *
 * The store's id and password come from the server's .env (GitHub's FASTPAY_ secrets); they are sent to
 * FastPay over HTTPS in each request's body, as FastPay asks, and never logged. FastPay answers HTTP 200 even
 * when it refuses: its body's `code` is the outcome (200: done).
 */

export interface FastpayConfig {
  storeId: string
  storePassword: string
  /** staging: FastPay's test environment (test wallets, no real money). */
  environment: 'staging' | 'production'
  /**
   * FastPay's refund key (merchant panel, Store Details): FastPay asks for it with every refund, on both of its
   * APIs (the QR API answers "refundSecretKey: must not be empty" without it). Null: refunds are made in FastPay's
   * merchant panel, and the console only marks the order refunded.
   */
  refundKey: string | null
}

/** The payment gateway (payments on FastPay's page). */
export const FASTPAY_HOSTS = {
  staging: 'https://staging-apigw-merchant.fast-pay.iq',
  production: 'https://apigw-merchant.fast-pay.iq',
} as const

/** The QR API (payments in FastPay's app). */
export const FASTPAY_QR_HOSTS = {
  staging: 'https://staging-qr.fast-pay.iq',
  production: 'https://qr.fast-pay.iq',
} as const

/** FastPay takes payments in its app (a QR) of at least this many dinars. */
export const FASTPAY_APP_MINIMUM = 1000

export type FastpayWay = 'web' | 'app'

/** A payment FastPay reports for one of its order ids. */
export interface FastpayPayment {
  /** FastPay's word for it: "Success" for a paid order (the QR API: PAID, UNPAID or DECLINED). */
  status: string
  paid: boolean
  /** Iraqi dinars received. */
  amount: number
  currency: string
  /** FastPay's own id for the transaction. */
  transactionId: string | null
  /** The FastPay account that paid: its mobile number (+964…), where a refund goes. */
  payer: string | null
}

export interface Fastpay {
  /** A payment page for an order, its address to send the customer to. */
  initiate(input: { orderId: string; amount: number; item: string; successUrl: string; cancelUrl: string }): Promise<{ url: string }>
  /** A payment QR for an order, paid in FastPay's app: its text (for the link that opens the app) and its picture. */
  qr(input: { orderId: string; amount: number }): Promise<{ text: string; image: string | null }>
  /** What FastPay says of an order id (either way); null when it knows of no payment for it. */
  validate(orderId: string): Promise<FastpayPayment | null>
  /** Sends a payment back to the FastPay account that paid; FastPay's id for the refund. */
  refund(input: { orderId: string; payer: string; amount: number }): Promise<{ refundId: string | null }>
}

export class FastpayError extends Error {
  /** FastPay's `code` (or the HTTP status, or 503 when FastPay did not answer). */
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

/** FastPay's refunds need its refund key, and it is not set. */
export const REFUND_KEY_MISSING = 'refund key missing'

/** FastPay's order ids: 8 to 32 letters and digits. Ours: "WB" (page) or "WQ" (app), and 22 random ones. */
export const FASTPAY_ORDER_ID = /^[A-Za-z0-9]{8,32}$/
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

export function fastpayOrderId(way: FastpayWay = 'web'): string {
  const bytes = randomBytes(22)
  return `${way === 'app' ? 'WQ' : 'WB'}${[...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]).join('')}`
}

/** Which way a FastPay order id of ours was paid: its first letters say. */
export const fastpayWay = (orderId: string): FastpayWay => (orderId.startsWith('WQ') ? 'app' : 'web')

/** FastPay's own domains (its payment pages are on fast-pay.iq, as staging-pgw.fast-pay.iq; it also has fast-pay.cash). */
export const FASTPAY_DOMAINS = ['fast-pay.iq', 'fast-pay.cash']

/** Only FastPay's own pages: a payment address anywhere else is refused (the customer is never sent elsewhere). */
export function isFastpayPage(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && FASTPAY_DOMAINS.some((domain) => parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

/**
 * The link that opens the FastPay app at a QR's payment (FastPay's deep link). The app's way back
 * ("appfpclientWelambot://") leads nowhere on the web: the customer comes back to the site by themselves.
 */
export function fastpayAppLink(qrText: string, orderId: string): string {
  return `appFpp://fast-pay.cash/qrpay?${new URLSearchParams({ qrdata: qrText, clientUri: 'appfpclientWelambot', transactionId: orderId })}`
}

const TIMEOUT_MS = 15_000

interface Envelope {
  code?: number
  /** FastPay's words: `messages` (its payment gateway), or `message` and `errors` (its QR API). */
  messages?: unknown
  message?: unknown
  errors?: unknown
  data?: Record<string, unknown> | null
  /** The answer as FastPay sent it (its start), for the deploy's check when FastPay says nothing in `messages`. */
  raw?: string
  /** Its HTTP status. */
  status?: number
}

/** One call to FastPay; its answer, with FastPay's `code` (or the HTTP status). */
async function call(doFetch: Fetch, url: string, fields: Record<string, unknown>): Promise<Envelope> {
  let response: Response
  try {
    response = await doFetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    throw new FastpayError(503, `fastpay unreachable: ${error instanceof Error ? error.name : 'error'}`)
  }
  const raw = await response.text().catch(() => '')
  let body: Envelope | null = null
  try {
    const parsed = JSON.parse(raw) as unknown
    body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Envelope) : null
  } catch {
    body = null
  }
  if (!body) throw new FastpayError(response.status || 502, `fastpay ${response.status}: no JSON (${raw.slice(0, 160).replace(/\s+/g, ' ')})`)
  return { ...body, code: typeof body.code === 'number' ? body.code : response.status, raw: raw.slice(0, 300), status: response.status }
}

/** FastPay's words when it refuses (short; never the request, which holds the store's password). */
const said = (envelope: Envelope) => {
  const words = [...(Array.isArray(envelope.messages) ? envelope.messages : []), ...(Array.isArray(envelope.errors) ? envelope.errors : [])].map(String)
  if (!words.length && typeof envelope.message === 'string') words.push(envelope.message)
  return words.join('; ').slice(0, 200)
}

/** The payment gateway's keys (snake_case) and the QR API's (camelCase): FastPay names them differently. */
const gatewayKeys = (config: FastpayConfig) => ({ store_id: config.storeId, store_password: config.storePassword })
const qrKeys = (config: FastpayConfig) => ({ storeId: config.storeId, storePassword: config.storePassword })

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' && value !== 'N/A' ? value : null)

/** A validation's answer (the same shape from both APIs), checked to be about the order asked for. */
function paymentOf(data: Record<string, unknown>, orderId: string): FastpayPayment {
  const about = text(data.merchant_order_id) ?? text(data.order_id)
  if (about && about !== orderId) throw new FastpayError(502, 'validation: another order in the answer')
  const status = text(data.status) ?? text(data.payment_status) ?? ''
  const amount = Number.parseFloat(String(data.received_amount ?? '0'))
  return {
    status,
    paid: status.toLowerCase() === 'success' || status.toUpperCase() === 'PAID',
    amount: Number.isFinite(amount) ? amount : 0,
    currency: text(data.currency) ?? '',
    transactionId: text(data.gw_transaction_id) ?? text(data.transaction_id),
    payer: text(data.customer_mobile_number),
  }
}

/**
 * Whether FastPay takes the store's keys (the deploy asks, through `cli.js fastpay-check`): its answer about
 * an order id that cannot exist, from its payment gateway (a validation, which pays or changes nothing: "not
 * found", 404, means it took the keys and looked; anything else is a refusal), and what its QR API (payments in
 * the app) says of one too, as it said it. FastPay's words come back; the keys never do.
 */
export async function checkFastpayKeys(config: FastpayConfig, doFetch: Fetch = fetch): Promise<{ ok: boolean; code: number; said: string; app: { ok: boolean; code: number; said: string } }> {
  // FastPay's own words; without any, what it answered (its start, the store's keys never in it).
  const hide = (text: string) => [config.storePassword, config.refundKey].reduce<string>((out, secret) => (secret ? out.split(secret).join('***') : out), text)
  const ask = async (url: string, fields: Record<string, unknown>) => {
    try {
      const envelope = await call(doFetch, url, fields)
      return { code: envelope.code ?? 502, said: hide(said(envelope) || `HTTP ${envelope.status ?? '?'}: ${(envelope.raw ?? '').replace(/\s+/g, ' ').slice(0, 200)}`) }
    } catch (error) {
      return { code: error instanceof FastpayError ? error.code : 502, said: hide(error instanceof Error ? error.message : String(error)) }
    }
  }
  const nonce = randomBytes(8).toString('hex')
  const web = await ask(`${FASTPAY_HOSTS[config.environment]}/api/v1/public/pgw/payment/validate`, { ...gatewayKeys(config), order_id: `WBcheck${nonce}` })
  const app = await ask(`${FASTPAY_QR_HOSTS[config.environment]}/api/v1/public/vending/status`, { ...qrKeys(config), orderId: `WQcheck${nonce}` })
  // The QR API says "No such Order ID … against your store" (400) when it took the keys and looked.
  return { ok: web.code === 404, ...web, app: { ok: app.code === 404 || (app.code === 400 && /no such order/i.test(app.said)), ...app } }
}

export function createFastpay(config: FastpayConfig, doFetch: Fetch = fetch): Fastpay {
  const gateway = (path: string, fields: Record<string, unknown>) => call(doFetch, `${FASTPAY_HOSTS[config.environment]}${path}`, { ...gatewayKeys(config), ...fields })
  const qrApi = (path: string, fields: Record<string, unknown>) => call(doFetch, `${FASTPAY_QR_HOSTS[config.environment]}${path}`, { ...qrKeys(config), ...fields })
  // FastPay's words go to the admin (and the log): never with the store's password or the refund key in them.
  const hide = (words: string) => [config.storePassword, config.refundKey].reduce<string>((out, secret) => (secret ? out.split(secret).join('***') : out), words)

  /** FastPay's answer to a refund: its id for it (an invoice; snake_case from the page's API, camelCase from the QR API). */
  const refunded = (envelope: Envelope) => {
    if (envelope.code !== 200) throw new FastpayError(envelope.code ?? 502, `refund refused: ${hide(said(envelope))}`)
    const data = envelope.data ?? {}
    const summary = data.summary && typeof data.summary === 'object' ? (data.summary as Record<string, unknown>) : {}
    const id = (fields: Record<string, unknown>) => text(fields.invoice_id) ?? text(fields.refund_invoice_id) ?? text(fields.invoiceId) ?? text(fields.refundInvoiceId)
    return { refundId: id(summary) ?? id(data) }
  }

  return {
    async initiate({ orderId, amount, item, successUrl, cancelUrl }) {
      const envelope = await gateway('/api/v1/public/pgw/payment/initiation', {
        order_id: orderId,
        bill_amount: amount,
        currency: 'IQD',
        cart: JSON.stringify([{ name: item, qty: 1, unit_price: amount, sub_total: amount }]),
        success_url: successUrl,
        cancel_url: cancelUrl,
      })
      const url = envelope.data?.redirect_uri
      if (envelope.code !== 200 || typeof url !== 'string') throw new FastpayError(envelope.code ?? 502, `initiation refused: ${said(envelope)}`)
      if (!isFastpayPage(url)) throw new FastpayError(502, 'initiation: the payment page is not on FastPay’s own domains')
      return { url }
    },

    async qr({ orderId, amount }) {
      const envelope = await qrApi('/api/v1/public/vending/qr', { orderId, billAmount: amount, currency: 'IQD' })
      const qrText = text(envelope.data?.qrText)
      if (envelope.code !== 200 || !qrText) throw new FastpayError(envelope.code ?? 502, `QR refused: ${said(envelope)}`)
      // FastPay's picture of the QR, shown as it is (an https address only).
      const image = text(envelope.data?.qrUrl)
      return { text: qrText, image: image && /^https:\/\//i.test(image) ? image : null }
    },

    async validate(orderId) {
      if (fastpayWay(orderId) === 'app') {
        // The QR API: its status first (answered paid or not), then, once paid, its validation. An id it does not
        // know (a QR FastPay never made) it answers with 400, "No such Order ID": no payment.
        const state = await qrApi('/api/v1/public/vending/status', { orderId })
        if (state.code === 404 || state.code === 400) return null
        if (state.code !== 200 || !state.data) throw new FastpayError(state.code ?? 502, `QR status refused: ${said(state)}`)
        const now = paymentOf(state.data, orderId)
        if (!now.paid) return now
        const envelope = await qrApi('/api/v1/public/vending/validate', { orderId })
        if (envelope.code !== 200 || !envelope.data) throw new FastpayError(envelope.code ?? 502, `QR validation refused: ${said(envelope)}`)
        return paymentOf(envelope.data, orderId)
      }
      const envelope = await gateway('/api/v1/public/pgw/payment/validate', { order_id: orderId })
      // 404: FastPay knows of no payment for it (not paid, or not yet).
      if (envelope.code === 404) return null
      if (envelope.code !== 200 || !envelope.data) throw new FastpayError(envelope.code ?? 502, `validation refused: ${said(envelope)}`)
      return paymentOf(envelope.data, orderId)
    },

    async refund({ orderId, payer, amount }) {
      // Both of FastPay's APIs ask for the refund key: without it nothing is sent.
      if (!config.refundKey) throw new FastpayError(428, REFUND_KEY_MISSING)
      if (fastpayWay(orderId) === 'app') return refunded(await qrApi('/api/v1/public/payment/refund', { orderId, msisdn: payer, amount, refundSecretKey: config.refundKey }))
      return refunded(await gateway('/api/v1/public/pgw/payment/refund', { order_id: orderId, amount, refund_secret_key: config.refundKey, msisdn: payer }))
    },
  }
}
