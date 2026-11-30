import { FastpayError, type Fastpay, type FastpayPayment } from '../src/fastpay.ts'

/** FastPay as the tests stand it in: it hands out payment pages, and knows the payments the tests make. */
export class FakeFastpay implements Fastpay {
  readonly started: Array<{ orderId: string; amount: number; item: string; successUrl: string; cancelUrl: string }> = []
  readonly asked: string[] = []
  /** Payments FastPay knows of, by its order id. */
  readonly payments = new Map<string, FastpayPayment>()
  /** FastPay refuses to start a payment (wrong keys, say). */
  refuse = false
  /** FastPay does not answer. */
  down = false

  async initiate(input: { orderId: string; amount: number; item: string; successUrl: string; cancelUrl: string }): Promise<{ url: string }> {
    if (this.down) throw new FastpayError(503, 'fastpay unreachable')
    if (this.refuse) throw new FastpayError(422, 'initiation refused: Invalid store id')
    this.started.push(input)
    return { url: `https://staging-pgw.fast-pay.iq/pay/${input.orderId}` }
  }

  async validate(orderId: string): Promise<FastpayPayment | null> {
    if (this.down) throw new FastpayError(503, 'fastpay unreachable')
    this.asked.push(orderId)
    return this.payments.get(orderId) ?? null
  }

  /** The customer pays on FastPay's page (in dinars, unless said otherwise). */
  pay(orderId: string, amount: number, currency = 'IQD'): void {
    this.payments.set(orderId, { status: 'Success', paid: true, amount, currency, transactionId: `GW${orderId.slice(-8).toUpperCase()}` })
  }
}
