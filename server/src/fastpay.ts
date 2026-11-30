import { randomBytes } from 'node:crypto'
import type { Fetch } from './graph.ts'

/*
 * FastPay, Iraq's wallet, as Welambot's customers pay with it: the server asks FastPay for a payment page for
 * an order (payment initiation) and sends the customer there; FastPay brings them back to the site, and tells
 * the server of a successful payment (the IPN, to the address set in FastPay's merchant panel). Neither the
 * return nor the IPN is trusted: the server asks FastPay itself (payment validation) before an order counts as
 * paid. The store's id and password come from the server's .env (GitHub's FASTPAY_ secrets); they are sent to
 * FastPay over HTTPS in each request's body, as FastPay asks, and never logged.
 *
 * FastPay answers HTTP 200 even when it refuses: its body's `code` is the outcome (200: done).
 */

export interface FastpayConfig {
  storeId: string
  storePassword: string
  /** staging: FastPay's test environment (test wallets, no real money). */
  environment: 'staging' | 'production'
}

export const FASTPAY_HOSTS = {
  staging: 'https://staging-apigw-merchant.fast-pay.iq',
  production: 'https://apigw-merchant.fast-pay.iq',
} as const

/** A payment FastPay reports for one of its order ids. */
export interface FastpayPayment {
  /** FastPay: "Success" for a paid order (anything else: not paid). */
  status: string
  paid: boolean
  /** Iraqi dinars received. */
  amount: number
  currency: string
  /** FastPay's own id for the transaction. */
  transactionId: string | null
}

export interface Fastpay {
  /** A payment page for an order, its address to send the customer to. */
  initiate(input: { orderId: string; amount: number; item: string; successUrl: string; cancelUrl: string }): Promise<{ url: string }>
  /** What FastPay says of an order id; null when it knows of no payment for it. */
  validate(orderId: string): Promise<FastpayPayment | null>
}

export class FastpayError extends Error {
  /** FastPay's `code` (or the HTTP status, or 503 when FastPay did not answer). */
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

/** FastPay's order ids: 8 to 32 letters and digits. Ours: "WB" and 22 random ones, a new one for each try. */
export const FASTPAY_ORDER_ID = /^[A-Za-z0-9]{8,32}$/
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

export function fastpayOrderId(): string {
  const bytes = randomBytes(22)
  return `WB${[...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]).join('')}`
}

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

const TIMEOUT_MS = 15_000

interface Envelope {
  code?: number
  messages?: unknown
  data?: Record<string, unknown> | null
}

/** One call to FastPay's API with the store's keys; its answer, with FastPay's `code` (or the HTTP status). */
async function call(config: FastpayConfig, doFetch: Fetch, path: string, fields: Record<string, unknown>): Promise<Envelope> {
  let response: Response
  try {
    response = await doFetch(`${FASTPAY_HOSTS[config.environment]}${path}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ store_id: config.storeId, store_password: config.storePassword, ...fields }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    throw new FastpayError(503, `fastpay unreachable: ${error instanceof Error ? error.name : 'error'}`)
  }
  let body: Envelope | null = null
  try {
    body = (await response.json()) as Envelope
  } catch {
    body = null
  }
  if (!body) throw new FastpayError(response.status || 502, `fastpay ${response.status}: no JSON`)
  return { ...body, code: typeof body.code === 'number' ? body.code : response.status }
}

/** FastPay's words when it refuses (short; never the request, which holds the store's password). */
const said = (envelope: Envelope) => (Array.isArray(envelope.messages) ? envelope.messages.map(String).join('; ') : '').slice(0, 200)

/**
 * Whether FastPay takes the store's keys (the deploy asks, through `cli.js fastpay-check`): its answer about
 * an order id that cannot exist, a validation that pays or changes nothing. "Not found" (404) means FastPay
 * took the keys and looked; anything else is a refusal. FastPay's words come back; the keys never do.
 */
export async function checkFastpayKeys(config: FastpayConfig, doFetch: Fetch = fetch): Promise<{ ok: boolean; code: number; said: string }> {
  try {
    const envelope = await call(config, doFetch, '/api/v1/public/pgw/payment/validate', { order_id: `WBcheck${randomBytes(8).toString('hex')}` })
    return { ok: envelope.code === 404, code: envelope.code ?? 502, said: said(envelope) }
  } catch (error) {
    return { ok: false, code: error instanceof FastpayError ? error.code : 502, said: error instanceof Error ? error.message : String(error) }
  }
}

export function createFastpay(config: FastpayConfig, doFetch: Fetch = fetch): Fastpay {
  const post = (path: string, fields: Record<string, unknown>) => call(config, doFetch, path, fields)

  return {
    async initiate({ orderId, amount, item, successUrl, cancelUrl }) {
      const envelope = await post('/api/v1/public/pgw/payment/initiation', {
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

    async validate(orderId) {
      const envelope = await post('/api/v1/public/pgw/payment/validate', { order_id: orderId })
      // 404: FastPay knows of no payment for it (not paid, or not yet).
      if (envelope.code === 404) return null
      const data = envelope.data
      if (envelope.code !== 200 || !data) throw new FastpayError(envelope.code ?? 502, `validation refused: ${said(envelope)}`)
      // The answer is about the order asked for.
      if (typeof data.merchant_order_id === 'string' && data.merchant_order_id !== orderId) throw new FastpayError(502, 'validation: another order in the answer')
      const status = typeof data.status === 'string' ? data.status : ''
      const amount = Number.parseFloat(String(data.received_amount ?? '0'))
      return {
        status,
        paid: status.toLowerCase() === 'success',
        amount: Number.isFinite(amount) ? amount : 0,
        currency: typeof data.currency === 'string' ? data.currency : '',
        transactionId: typeof data.gw_transaction_id === 'string' ? data.gw_transaction_id : null,
      }
    },
  }
}
