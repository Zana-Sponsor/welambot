import { FastpayError, REFUND_KEY_MISSING, type Fastpay, type FastpayPayment } from '../src/fastpay.ts'

/** FastPay as the tests stand it in: it hands out payment pages and QRs, knows the payments made, and refunds. */
export class FakeFastpay implements Fastpay {
  readonly started: Array<{ orderId: string; amount: number; item: string; successUrl: string; cancelUrl: string }> = []
  readonly qrs: Array<{ orderId: string; amount: number }> = []
  readonly asked: string[] = []
  readonly refunds: Array<{ orderId: string; payer: string; amount: number }> = []
  /** Payments FastPay knows of, by its order id. */
  readonly payments = new Map<string, FastpayPayment>()
  /** FastPay refuses to start a payment (wrong keys, say). */
  refuse = false
  /** FastPay does not answer. */
  down = false
  /** FastPay's refunds (of both kinds of payment) need the refund key: whether it is set. */
  refundKey = true
  /** FastPay refuses refunds (its balance too low, say). */
  refuseRefunds = false
  /** Ids FastPay does not answer about (its QR API down while its gateway answers, say). */
  readonly failing = new Set<string>()

  async initiate(input: { orderId: string; amount: number; item: string; successUrl: string; cancelUrl: string }): Promise<{ url: string }> {
    if (this.down) throw new FastpayError(503, 'fastpay unreachable')
    if (this.refuse) throw new FastpayError(422, 'initiation refused: Invalid store id')
    this.started.push(input)
    return { url: `https://staging-pgw.fast-pay.iq/pay/${input.orderId}` }
  }

  async qr(input: { orderId: string; amount: number }): Promise<{ text: string; image: string | null }> {
    if (this.down) throw new FastpayError(503, 'fastpay unreachable')
    if (this.refuse) throw new FastpayError(422, 'QR refused: Invalid store id')
    this.qrs.push(input)
    return { text: `fpqr-${input.orderId}`, image: `https://staging-qr.fast-pay.iq/qr/${input.orderId}.png` }
  }

  async validate(orderId: string): Promise<FastpayPayment | null> {
    if (this.down || this.failing.has(orderId)) throw new FastpayError(503, 'fastpay unreachable')
    this.asked.push(orderId)
    return this.payments.get(orderId) ?? null
  }

  async refund(input: { orderId: string; payer: string; amount: number }): Promise<{ refundId: string | null }> {
    if (this.down) throw new FastpayError(503, 'fastpay unreachable')
    if (!this.refundKey) throw new FastpayError(428, REFUND_KEY_MISSING)
    if (this.refuseRefunds) throw new FastpayError(422, 'refund refused: Insufficient balance')
    this.refunds.push(input)
    return { refundId: `RF${input.orderId.slice(-6).toUpperCase()}` }
  }

  /** The customer declines the payment of a QR in the FastPay app (FastPay's status: DECLINED). */
  decline(orderId: string, amount: number): void {
    this.payments.set(orderId, { status: 'DECLINED', paid: false, amount, currency: 'IQD', transactionId: null, payer: null })
  }

  /** The customer pays on FastPay's page or in its app (in dinars, unless said otherwise), from their FastPay account. */
  pay(orderId: string, amount: number, currency = 'IQD', payer = '+9647501112233'): void {
    this.payments.set(orderId, { status: 'Success', paid: true, amount, currency, transactionId: `GW${orderId.slice(-8).toUpperCase()}`, payer })
  }
}
