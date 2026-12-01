import type { FacebookConfig } from './config.ts'
import { openToken } from './fbkit.ts'
import { type ChatMessage, GraphError, type Graph } from './graph.ts'
import { HttpError, RateLimiter, readJson } from './http.ts'
import { asObject, choiceParam, dateParam, iso, KeyedLock, type Kit, MINUTE, onlyFields, signedIn, wholeParam } from './kit.ts'
import type { Logger } from './log.ts'
import { ANSWER_PAYLOAD_PREFIX, ORDER_PAYLOAD_PREFIX } from './meta.ts'
import { paidPlan } from './replies.ts'
import { newId } from './security.ts'
import type { ShopOrderPatch, Store } from './store.ts'
import { erbilDay } from './time.ts'
import { ORDER_STEPS, SHOP_ORDER_STATUSES, type OrderStep, type Page, type PageLink, type ShopOrder, type ShopOrderStatus, type TemplateOrderForm } from './types.ts'
import { nextCursor, pagesFor, peopleFor } from './views.ts'
import { answerIs, CANCEL_WORDS, fold, iraqiMobile, NONE_WORDS, phoneShown, quantityOf, type ReplyLang, YES_WORDS } from './words.ts'
import { XLSX_TYPE, xlsx } from './xlsx.ts'

/*
 * A page's order form, in Messenger. A comment that asks to order gets the form's button in its private reply
 * (replies.ts); the buyer's tap opens the conversation (Messenger lets the page answer for 24 hours after the
 * buyer's last message), and the form asks, one by one, their mobile number (an Iraqi one: 07X XXXX XXXX,
 * however it is typed; a wrong one is asked again, saying why), the city, the address, then what the form
 * asks for the kind of shop (size, colour, how many, a note), and shows a summary to confirm. Confirmed, the
 * order is the page's: its owner sees it in the app, changes its status (the buyer is told, while Messenger
 * allows), and downloads the orders as an Excel sheet for the delivery company.
 *
 * Only messages of a conversation the form started are answered; anything else a buyer writes to the page is
 * left for the page's people. Facebook pages on a paid plan only (not Instagram, not the free plan).
 */

/** A message to a page in Messenger, as the webhook reads it. */
export interface ChatIn {
  /** The page it came to (Facebook's id). */
  pageExternalId: string
  /** The buyer (page-scoped id). */
  senderId: string
  /** Messenger's id for the message (a notification sent twice carries the same one). */
  messageId: string | null
  text: string | null
  /** A button's payload: the form's, an answer's, or the phone number Messenger offered. */
  payload: string | null
}

/** A message's words read at most this long (an address or a note is shorter). */
const TEXT_READ_MAX = 2000

/** Messages to pages in a webhook body: what buyers write and tap (never the page's own, never a picture's button). */
export function chatsIn(body: unknown): ChatIn[] {
  const found: ChatIn[] = []
  if (!body || typeof body !== 'object') return found
  const { object, entry } = body as { object?: unknown; entry?: unknown }
  if (object !== 'page' || !Array.isArray(entry)) return found
  for (const item of entry.slice(0, 1000)) {
    if (!item || typeof item !== 'object') continue
    const { id, messaging } = item as { id?: unknown; messaging?: unknown }
    if (!Array.isArray(messaging)) continue
    for (const event of messaging.slice(0, 1000)) {
      if (!event || typeof event !== 'object') continue
      const { sender, recipient, message } = event as { sender?: unknown; recipient?: unknown; message?: unknown }
      if (!message || typeof message !== 'object') continue
      const { is_echo: echo, quick_reply: quick, text, mid } = message as { is_echo?: unknown; quick_reply?: unknown; text?: unknown; mid?: unknown }
      if (echo === true) continue
      const senderId = sender && typeof sender === 'object' ? (sender as { id?: unknown }).id : undefined
      const recipientId = recipient && typeof recipient === 'object' ? (recipient as { id?: unknown }).id : undefined
      const pageExternalId = typeof recipientId === 'string' && recipientId ? recipientId : typeof id === 'string' ? id : ''
      if (typeof senderId !== 'string' || !senderId || !pageExternalId || senderId === pageExternalId) continue
      const raw = quick && typeof quick === 'object' ? (quick as { payload?: unknown }).payload : undefined
      const payload = typeof raw === 'string' && raw ? raw.slice(0, 1000) : null
      // The pictures' buttons are replies.ts's.
      if (payload?.startsWith('WB_IMG:')) continue
      found.push({
        pageExternalId,
        senderId,
        messageId: typeof mid === 'string' && mid ? mid.slice(0, 200) : null,
        text: typeof text === 'string' && text.trim() ? text.slice(0, TEXT_READ_MAX) : null,
        payload,
      })
    }
  }
  return found
}

// ------------------------------------------------------------------ what the form says, in Kurdish and Arabic

interface FormWords {
  start: (name: string) => string
  phone: string
  phoneWrong: string
  city: string
  cityWrong: string
  address: string
  addressWrong: string
  size: string
  color: string
  choiceWrong: string
  quantity: string
  quantityWrong: string
  notes: string
  summary: string
  confirm: string
  placed: string
  cancelled: string
  unavailable: string
  labels: Record<'product' | 'phone' | 'city' | 'address' | 'size' | 'color' | 'quantity' | 'notes', string>
  buttons: Record<'cancel' | 'skip' | 'yes' | 'edit', string>
  told: Partial<Record<ShopOrderStatus, string>>
}

export const FORM_WORDS: Readonly<Record<ReplyLang, FormWords>> = {
  ckb: {
    start: (name) => `سڵاو${name ? ` ${name}` : ''} 🌷 بۆ تەواوکردنی داواکارییەکەت چەند پرسیارێکی کورتت لێ دەکەین.`,
    phone: '📱 ژمارەی مۆبایلەکەت بنووسە (وەک 0750 123 4567)، یان دوگمەی ژمارەکەت دابگرە.',
    phoneWrong: '⚠️ ئەم ژمارەیە دروست نییە. ژمارەی مۆبایلی عێراقی 11 ژمارەیە و بە 07 دەست پێدەکات، وەک 0750 123 4567. تکایە دووبارە بینووسە.',
    city: '🏙️ داواکارییەکە بۆ کام شار بنێرین؟',
    cityWrong: '⚠️ تکایە ناوی شارەکە بنووسە.',
    address: '📍 ناونیشانەکەت بە وردی بنووسە (گەڕەک، شەقام، نزیک چ شوێنێک).',
    addressWrong: '⚠️ تکایە ناونیشانەکە کەمێک وردتر بنووسە.',
    size: '📏 کام قەبارە؟',
    color: '🎨 کام ڕەنگ؟',
    choiceWrong: '⚠️ تکایە یەکێک هەڵبژێرە یان بینووسە.',
    quantity: '🔢 چەند دانە؟',
    quantityWrong: '⚠️ تکایە ژمارەیەک لە 1 تا 99 بنووسە.',
    notes: '📝 تێبینیت هەیە؟ بینووسە، یان «نییە» دابگرە.',
    summary: '🧾 پوختەی داواکارییەکەت:',
    confirm: 'هەموو شتێک دروستە؟',
    placed: '✅ سوپاس! داواکارییەکەت گەیشت، بەم زووانە پەیوەندیت پێوە دەکەین.',
    cancelled: 'داواکارییەکەت هەڵوەشێنرایەوە. هەر کاتێک ویستت دووبارە داوای بکەرەوە 🌷',
    unavailable: 'ببورە، ئێستا داواکردن لێرە بەردەست نییە.',
    labels: { product: '🛍️ بەرهەم', phone: '📱 مۆبایل', city: '🏙️ شار', address: '📍 ناونیشان', size: '📏 قەبارە', color: '🎨 ڕەنگ', quantity: '🔢 دانە', notes: '📝 تێبینی' },
    buttons: { cancel: '❌ هەڵوەشاندنەوە', skip: 'نییە', yes: '✅ بەڵێ، بینێرە', edit: '✏️ گۆڕین' },
    told: {
      approved: '✅ داواکارییەکەت پەسەند کرا و ئامادە دەکرێت.',
      rejected: 'ببورە، داواکارییەکەت ڕەتکرایەوە.',
      shipped: '🚚 داواکارییەکەت نێردرا و لە ڕێگادایە.',
      delivered: '🌷 داواکارییەکەت گەیەندرا. سوپاس بۆ متمانەت!',
      cancelled: 'داواکارییەکەت هەڵوەشێنرایەوە.',
    },
  },
  ar: {
    start: (name) => `أهلاً${name ? ` ${name}` : ''} 🌷 لإكمال طلبك سنسألك بعض الأسئلة القصيرة.`,
    phone: '📱 اكتب رقم موبايلك (مثل 0750 123 4567)، أو اضغط على زر رقمك.',
    phoneWrong: '⚠️ هذا الرقم غير صحيح. رقم الموبايل العراقي 11 رقماً ويبدأ بـ 07، مثل 0750 123 4567. اكتبه مرة أخرى من فضلك.',
    city: '🏙️ إلى أي مدينة نرسل الطلب؟',
    cityWrong: '⚠️ اكتب اسم المدينة من فضلك.',
    address: '📍 اكتب عنوانك بالتفصيل (المنطقة، الشارع، أقرب نقطة دالة).',
    addressWrong: '⚠️ اكتب العنوان بتفصيل أكثر من فضلك.',
    size: '📏 أي قياس؟',
    color: '🎨 أي لون؟',
    choiceWrong: '⚠️ اختر واحداً أو اكتبه من فضلك.',
    quantity: '🔢 كم قطعة؟',
    quantityWrong: '⚠️ اكتب رقماً من 1 إلى 99 من فضلك.',
    notes: '📝 هل لديك ملاحظة؟ اكتبها، أو اضغط «لا يوجد».',
    summary: '🧾 ملخص طلبك:',
    confirm: 'هل كل شيء صحيح؟',
    placed: '✅ شكراً! وصلنا طلبك وسنتواصل معك قريباً.',
    cancelled: 'تم إلغاء طلبك. يمكنك الطلب مجدداً في أي وقت 🌷',
    unavailable: 'عذراً، الطلب غير متاح هنا حالياً.',
    labels: { product: '🛍️ المنتج', phone: '📱 الموبايل', city: '🏙️ المدينة', address: '📍 العنوان', size: '📏 القياس', color: '🎨 اللون', quantity: '🔢 العدد', notes: '📝 ملاحظة' },
    buttons: { cancel: '❌ إلغاء', skip: 'لا يوجد', yes: '✅ نعم، أرسل', edit: '✏️ تعديل' },
    told: {
      approved: '✅ تم قبول طلبك وجارٍ تجهيزه.',
      rejected: 'عذراً، تم رفض طلبك.',
      shipped: '🚚 تم شحن طلبك وهو في الطريق.',
      delivered: '🌷 تم توصيل طلبك. شكراً لثقتك!',
      cancelled: 'تم إلغاء طلبك.',
    },
  },
}

/** Messenger lets a page answer for 24 hours after the person's last message. */
const WINDOW_MS = 24 * 60 * 60 * 1000
const CITY_MAX = 40
const CHOICE_MAX = 40
const ADDRESS_MIN = 5
const ADDRESS_MAX = 300
const NOTES_MAX = 500
/** A message is read as "cancel" only when it is this short (an address may well contain the word). */
const CANCEL_WORDS_MAX = 3

/** The questions a form asks, in order: always the phone, the city and the address; then its own; then the summary. */
export const stepsOf = (form: Pick<TemplateOrderForm, 'fields'>): OrderStep[] => ORDER_STEPS.filter((step) => step === 'phone' || step === 'city' || step === 'address' || step === 'confirm' || form.fields.includes(step))

const answer = (value: string) => ({ payload: `${ANSWER_PAYLOAD_PREFIX}${value}` })
const button = (title: string, value: string) => ({ title, ...answer(value) })
const chars = (text: string) => [...text].length

/** A question as it is sent: its words and its buttons (the form's choices, "none", always "cancel"). */
export function questionOf(order: Pick<ShopOrder, 'lang' | 'product' | 'price' | 'phone' | 'city' | 'address' | 'size' | 'color' | 'quantity' | 'notes' | 'steps'>, step: OrderStep, form: TemplateOrderForm | null): ChatMessage {
  const words = FORM_WORDS[order.lang]
  const cancel = button(words.buttons.cancel, 'cancel')
  const choices = (list: readonly string[]) => list.slice(0, 12).map((choice) => button(choice, `v:${choice}`))
  switch (step) {
    case 'phone':
      return { text: words.phone, askPhone: true, buttons: [cancel] }
    case 'city':
      return { text: words.city, buttons: [...choices(form?.cities ?? []), cancel] }
    case 'address':
      return { text: words.address, buttons: [cancel] }
    case 'size':
      return { text: words.size, buttons: [...choices(form?.sizes ?? []), cancel] }
    case 'color':
      return { text: words.color, buttons: [...choices(form?.colors ?? []), cancel] }
    case 'quantity':
      return { text: words.quantity, buttons: [...['1', '2', '3', '4', '5'].map((value) => button(value, `v:${value}`)), cancel] }
    case 'notes':
      return { text: words.notes, buttons: [button(words.buttons.skip, 'skip'), cancel] }
    case 'confirm':
      return { text: summaryOf(order), buttons: [button(words.buttons.yes, 'yes'), button(words.buttons.edit, 'edit'), cancel] }
  }
}

/** The order as the buyer confirms it: only what was asked. */
export function summaryOf(order: Pick<ShopOrder, 'lang' | 'product' | 'price' | 'phone' | 'city' | 'address' | 'size' | 'color' | 'quantity' | 'notes' | 'steps'>): string {
  const words = FORM_WORDS[order.lang]
  const lines = [words.summary, `${words.labels.product}: ${order.product}${order.price ? ` — ${order.price}` : ''}`]
  if (order.phone) lines.push(`${words.labels.phone}: ${phoneShown(order.phone)}`)
  if (order.city) lines.push(`${words.labels.city}: ${order.city}`)
  if (order.address) lines.push(`${words.labels.address}: ${order.address}`)
  if (order.steps.includes('size') && order.size) lines.push(`${words.labels.size}: ${order.size}`)
  if (order.steps.includes('color') && order.color) lines.push(`${words.labels.color}: ${order.color}`)
  if (order.steps.includes('quantity') && order.quantity) lines.push(`${words.labels.quantity}: ${order.quantity}`)
  if (order.steps.includes('notes') && order.notes) lines.push(`${words.labels.notes}: ${order.notes}`)
  return `${lines.join('\n')}\n\n${words.confirm}`
}

/** What the buyer sent, as the form reads it: one of its buttons, or words (a phone number Messenger offered counts as words). */
export function inputOf(message: Pick<ChatIn, 'text' | 'payload'>): { button: string | null; text: string | null } {
  if (message.payload?.startsWith(ANSWER_PAYLOAD_PREFIX)) return { button: message.payload.slice(ANSWER_PAYLOAD_PREFIX.length), text: null }
  const text = (message.payload && !message.payload.startsWith('WB_') ? message.payload : message.text)?.trim()
  return { button: null, text: text || null }
}

/** What an answer does to the order: the next question, the same one again (and why), placed, cancelled, back to the start. */
export type Step =
  | { kind: 'next'; patch: ShopOrderPatch }
  | { kind: 'again'; warning: string | null }
  | { kind: 'placed' }
  | { kind: 'cancelled' }
  | { kind: 'restart' }

/** Reads one answer to the order's current question (pure: the desk does the rest). */
export function readAnswer(order: Pick<ShopOrder, 'lang' | 'step'>, input: { button: string | null; text: string | null }): Step {
  const words = FORM_WORDS[order.lang]
  const { button: tapped, text } = input
  if (tapped === 'cancel') return { kind: 'cancelled' }
  if (text && fold(text).split(' ').length <= CANCEL_WORDS_MAX && answerIs(text, CANCEL_WORDS)) return { kind: 'cancelled' }
  const chosen = tapped?.startsWith('v:') ? tapped.slice(2).trim() : null
  const value = chosen ?? text
  switch (order.step) {
    case 'phone': {
      const phone = iraqiMobile(value ?? '')
      return phone ? { kind: 'next', patch: { phone } } : { kind: 'again', warning: value ? words.phoneWrong : null }
    }
    case 'city':
      return value && chars(value) >= 2 && chars(value) <= CITY_MAX ? { kind: 'next', patch: { city: value } } : { kind: 'again', warning: value ? words.cityWrong : null }
    case 'address':
      return value && chars(value) >= ADDRESS_MIN && chars(value) <= ADDRESS_MAX
        ? { kind: 'next', patch: { address: value } }
        : { kind: 'again', warning: value ? words.addressWrong : null }
    case 'size':
      return value && chars(value) <= CHOICE_MAX ? { kind: 'next', patch: { size: value } } : { kind: 'again', warning: value ? words.choiceWrong : null }
    case 'color':
      return value && chars(value) <= CHOICE_MAX ? { kind: 'next', patch: { color: value } } : { kind: 'again', warning: value ? words.choiceWrong : null }
    case 'quantity': {
      const quantity = value ? quantityOf(value) : null
      return quantity ? { kind: 'next', patch: { quantity } } : { kind: 'again', warning: value ? words.quantityWrong : null }
    }
    case 'notes': {
      if (tapped === 'skip') return { kind: 'next', patch: { notes: null } }
      if (!text) return { kind: 'again', warning: null }
      // "No" only when that is all it says ("no, but in black" is a note).
      const none = NONE_WORDS.some((word) => fold(word) === fold(text))
      return { kind: 'next', patch: { notes: none ? null : [...text].slice(0, NOTES_MAX).join('') } }
    }
    case 'confirm':
      if (tapped === 'yes' || (text && answerIs(text, YES_WORDS))) return { kind: 'placed' }
      if (tapped === 'edit') return { kind: 'restart' }
      return { kind: 'again', warning: null }
    default:
      return { kind: 'again', warning: null }
  }
}

// ------------------------------------------------------------------ the desk: the conversations

export interface DeskOptions {
  store: Store
  graph: Graph | null
  facebook: FacebookConfig
  log: Logger
  now: () => Date
  /** A line in the console's log (ids and outcomes only: never what the buyer wrote, never who they are). */
  record?: (action: string, userId: string | null, details: Record<string, unknown>) => void
}

/** What became of telling the buyer about a change: sent, outside Messenger's 24 hours, refused, or nothing to say. */
export type Told = 'sent' | 'window' | 'failed' | 'off'

export class OrderDesk {
  private readonly options: DeskOptions
  private readonly lock = new KeyedLock()
  private readonly running = new Set<Promise<void>>()

  constructor(options: DeskOptions) {
    this.options = options
  }

  /** Takes the messages on (each buyer's one after another, in the order they came); returns how many. */
  receive(messages: readonly ChatIn[]): number {
    for (const message of messages) {
      const work = this.lock
        .run(`${message.pageExternalId}:${message.senderId}`, () => this.handle(message))
        .catch((error: unknown) => this.options.log.error('shop.crashed', { error }))
      const tracked = work.finally(() => this.running.delete(tracked))
      this.running.add(tracked)
    }
    return messages.length
  }

  /** Resolves once every message taken on is handled (for tests and a clean stop). */
  async idle(): Promise<void> {
    while (this.running.size) await Promise.all([...this.running])
  }

  private async handle(message: ChatIn): Promise<void> {
    const page = await this.options.store.findPageByExternalId('facebook', message.pageExternalId)
    if (!page) return
    if (message.payload?.startsWith(ORDER_PAYLOAD_PREFIX)) return this.start(page, message, message.payload.slice(ORDER_PAYLOAD_PREFIX.length))
    return this.answer(page, message)
  }

  /** The page's token, when it can still send (null: not connected, or Facebook is off). */
  private async tokenOf(page: Page): Promise<{ link: PageLink; token: string } | null> {
    const { store, graph, facebook } = this.options
    if (!graph || !facebook.tokenKey || !page.externalId) return null
    const link = await store.findPageLink(page.id)
    const token = link?.token ? openToken(facebook.tokenKey, link.token) : null
    return link && token ? { link, token } : null
  }

  /** Sends, and says whether it went (a token Facebook no longer takes marks the page to connect again). */
  private async send(page: Page, link: PageLink, token: string, recipientId: string, messages: readonly ChatMessage[]): Promise<boolean> {
    const { graph, store, log, now } = this.options
    try {
      for (const message of messages) await (graph as Graph).sendMessage(page.externalId as string, token, recipientId, message)
      return true
    } catch (error) {
      if (!(error instanceof GraphError)) throw error
      if (error.tokenGone) await store.savePageLink({ ...link, token: null, problem: 'token_gone', updatedAt: now() })
      log.warn('shop.send_failed', { page: page.id, code: error.code, subcode: error.subcode })
      return false
    }
  }

  /** A tap on the form's button: the order starts (once), with its first question. */
  private async start(page: Page, message: ChatIn, offerId: string): Promise<void> {
    const { store, now, record } = this.options
    if (!/^oo_[0-9a-f]{24}$/.test(offerId)) return
    const offer = await store.findOrderOffer(offerId)
    if (!offer || offer.pageId !== page.id) {
      record?.('shop.tap', page.ownerId, { pageId: page.id, result: offer ? 'mismatch' : 'unknown' })
      return
    }
    const at = now()
    // Tapped again, or the notification came twice: the order under way goes on where it was.
    if (offer.status !== 'pending') return this.resume(page, message)
    if (page.status !== 'active' || !page.plan || page.plan.endsAt <= at || !paidPlan(page)) {
      record?.('shop.tap', page.ownerId, { pageId: page.id, result: 'no_plan' })
      return
    }
    const sending = await this.tokenOf(page)
    if (!sending) {
      record?.('shop.tap', page.ownerId, { pageId: page.id, result: 'no_token' })
      return
    }
    const template = await store.findTemplate(offer.templateId)
    const form = template?.order
    if (!template || template.ownerId !== page.ownerId || !form?.on || !form.product) {
      await this.send(page, sending.link, sending.token, message.senderId, [{ text: FORM_WORDS[offer.lang].unavailable }])
      record?.('shop.tap', page.ownerId, { pageId: page.id, result: 'form_off' })
      return
    }
    if (!(await store.startOrderOffer(offer.id))) return this.resume(page, message)
    const steps = stepsOf(form)
    const order: ShopOrder = {
      id: newId('so'),
      ownerId: page.ownerId,
      pageId: page.id,
      postId: offer.postId,
      templateId: template.id,
      buyerId: message.senderId,
      buyerName: offer.buyerName,
      lang: offer.lang,
      category: form.category,
      product: form.product,
      price: form.price,
      phone: null,
      city: null,
      address: null,
      size: null,
      color: null,
      quantity: null,
      notes: null,
      status: 'incomplete',
      steps,
      step: steps[0] as OrderStep,
      lastMessageId: message.messageId,
      lastBuyerAt: at,
      placedAt: null,
      createdAt: at,
      updatedAt: at,
    }
    await store.addShopOrder(order)
    const first = questionOf(order, order.step as OrderStep, form)
    await this.send(page, sending.link, sending.token, message.senderId, [{ ...first, text: `${FORM_WORDS[order.lang].start(firstName(order.buyerName))}\n\n${first.text}` }])
    record?.('shop.order_started', page.ownerId, { pageId: page.id, orderId: order.id })
  }

  /** The order under way asks its question again (a second tap, a sticker instead of an answer). */
  private async resume(page: Page, message: ChatIn): Promise<void> {
    const { store, now } = this.options
    const order = await store.openShopOrder(page.id, message.senderId, new Date(now().getTime() - WINDOW_MS))
    if (!order?.step || (message.messageId && order.lastMessageId === message.messageId)) return
    const sending = await this.tokenOf(page)
    if (!sending) return
    const form = (await store.findTemplate(order.templateId))?.order ?? null
    if (await this.send(page, sending.link, sending.token, message.senderId, [questionOf(order, order.step, form)])) {
      await store.updateShopOrder(order.id, { lastMessageId: message.messageId, lastBuyerAt: now() }, now())
    }
  }

  /** A buyer's message: the answer to their order's question, if an order of theirs is under way (else nothing). */
  private async answer(page: Page, message: ChatIn): Promise<void> {
    const { store, now, record } = this.options
    const at = now()
    const order = await store.openShopOrder(page.id, message.senderId, new Date(at.getTime() - WINDOW_MS))
    if (!order?.step) return
    // The same message again (Meta may send a notification twice): answered once.
    if (message.messageId && order.lastMessageId === message.messageId) return
    // A page an admin blocked answers no more.
    if (page.status !== 'active') return
    const sending = await this.tokenOf(page)
    if (!sending) return
    const { link, token } = sending
    const form = (await store.findTemplate(order.templateId))?.order ?? null
    const words = FORM_WORDS[order.lang]
    const seen = { lastMessageId: message.messageId, lastBuyerAt: at }
    const result = readAnswer(order, inputOf(message))
    switch (result.kind) {
      case 'cancelled': {
        // Never sent: nothing of it is kept.
        await store.deleteShopOrder(order.id)
        await this.send(page, link, token, message.senderId, [{ text: words.cancelled }])
        record?.('shop.order_cancelled', page.ownerId, { pageId: page.id, orderId: order.id, step: order.step })
        return
      }
      case 'placed': {
        await store.updateShopOrder(order.id, { ...seen, status: 'received', step: null, placedAt: at }, at)
        await this.send(page, link, token, message.senderId, [{ text: words.placed }])
        record?.('shop.order_placed', page.ownerId, { pageId: page.id, orderId: order.id })
        return
      }
      case 'restart': {
        const first = order.steps[0] as OrderStep
        const cleared: ShopOrderPatch = { phone: null, city: null, address: null, size: null, color: null, quantity: null, notes: null }
        if (await this.send(page, link, token, message.senderId, [questionOf({ ...order, ...cleared }, first, form)])) {
          await store.updateShopOrder(order.id, { ...seen, ...cleared, step: first }, at)
        }
        return
      }
      case 'again': {
        const question = questionOf(order, order.step, form)
        const text = result.warning ? (order.step === 'phone' ? result.warning : `${result.warning}\n\n${question.text}`) : question.text
        if (await this.send(page, link, token, message.senderId, [{ ...question, text }])) await store.updateShopOrder(order.id, seen, at)
        return
      }
      case 'next': {
        const updated = { ...order, ...result.patch }
        const next = order.steps[order.steps.indexOf(order.step) + 1] ?? 'confirm'
        if (await this.send(page, link, token, message.senderId, [questionOf(updated, next, form)])) {
          await store.updateShopOrder(order.id, { ...seen, ...result.patch, step: next }, at)
        }
        return
      }
    }
  }

  /** Tells the buyer their order's new status, while Messenger allows (24 hours after their last message). */
  async tellBuyer(order: ShopOrder, status: ShopOrderStatus): Promise<Told> {
    const words = FORM_WORDS[order.lang].told[status]
    if (!words) return 'off'
    if (this.options.now().getTime() - order.lastBuyerAt.getTime() >= WINDOW_MS) return 'window'
    const page = await this.options.store.findPage(order.pageId)
    if (!page || page.status !== 'active') return 'failed'
    const sending = await this.tokenOf(page)
    if (!sending) return 'failed'
    const product = order.product ? `\n🛍️ ${order.product}` : ''
    return (await this.send(page, sending.link, sending.token, order.buyerId, [{ text: `${words}${product}` }])) ? 'sent' : 'failed'
  }
}

/** The first of a person's names, to greet them by. */
const firstName = (name: string) => name.trim().split(/\s+/)[0]?.slice(0, 40) ?? ''

// ------------------------------------------------------------------ the owner's orders, and the console's

/** Statuses the owner sets (an order still being filled is only the buyer's). */
const OWNER_STATUSES = SHOP_ORDER_STATUSES.filter((status) => status !== 'incomplete')
const LIST_STATUSES = [...SHOP_ORDER_STATUSES, 'placed'] as const
const EXPORT_MAX = 5000

/** An order as the app and the console show it (never the buyer's Messenger id). */
export function shopOrderJson(order: ShopOrder, now: Date) {
  return {
    id: order.id,
    pageId: order.pageId,
    postId: order.postId,
    buyerName: order.buyerName,
    lang: order.lang,
    category: order.category,
    product: order.product,
    price: order.price,
    phone: order.phone,
    city: order.city,
    address: order.address,
    size: order.size,
    color: order.color,
    quantity: order.quantity,
    notes: order.notes,
    status: order.status,
    // What it waits for, while the buyer fills it.
    step: order.status === 'incomplete' ? order.step : null,
    steps: order.steps,
    placedAt: order.placedAt ? iso(order.placedAt) : null,
    createdAt: iso(order.createdAt),
    updatedAt: iso(order.updatedAt),
    // Whether Messenger still lets the page tell the buyer about a change (24 hours after their last message).
    canTell: now.getTime() - order.lastBuyerAt.getTime() < WINDOW_MS,
  }
}

const EXPORT_WORDS = {
  ckb: {
    sheet: 'داواکارییەکان',
    columns: ['#', 'بەروار', 'ناوی کڕیار', 'مۆبایل', 'شار', 'ناونیشان', 'بەرهەم', 'نرخ', 'قەبارە', 'ڕەنگ', 'دانە', 'تێبینی', 'دۆخ'],
    status: { incomplete: 'ناتەواو', received: 'وەرگیراوە', approved: 'پەسەندکرا', rejected: 'ڕەتکرایەوە', shipped: 'نێردرا', delivered: 'گەیەندرا', cancelled: 'هەڵوەشێنرایەوە' },
  },
  ar: {
    sheet: 'الطلبات',
    columns: ['#', 'التاريخ', 'اسم الزبون', 'الموبايل', 'المدينة', 'العنوان', 'المنتج', 'السعر', 'القياس', 'اللون', 'العدد', 'ملاحظة', 'الحالة'],
    status: { incomplete: 'غير مكتمل', received: 'مستلم', approved: 'مقبول', rejected: 'مرفوض', shipped: 'تم الشحن', delivered: 'تم التوصيل', cancelled: 'ملغى' },
  },
  en: {
    sheet: 'Orders',
    columns: ['#', 'Date', 'Buyer', 'Mobile', 'City', 'Address', 'Product', 'Price', 'Size', 'Colour', 'Quantity', 'Note', 'Status'],
    status: { incomplete: 'Incomplete', received: 'Received', approved: 'Approved', rejected: 'Rejected', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' },
  },
} as const satisfies Record<string, { sheet: string; columns: readonly string[]; status: Record<ShopOrderStatus, string> }>

const WIDTHS = [5, 17, 22, 15, 14, 40, 26, 14, 9, 11, 8, 30, 14]

/** "2026-12-01 14:05", Erbil time. */
function erbilTime(date: Date): string {
  const shifted = new Date(date.getTime() + 3 * 60 * 60 * 1000)
  return `${erbilDay(date)} ${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`
}

/** The orders as an Excel sheet, oldest first (the order a delivery company works through them). */
export function ordersSheet(orders: readonly ShopOrder[], lang: keyof typeof EXPORT_WORDS): Buffer {
  const words = EXPORT_WORDS[lang]
  const rows = [...orders]
    .sort((a, b) => (a.placedAt ?? a.createdAt).getTime() - (b.placedAt ?? b.createdAt).getTime())
    .map((order, index) => [
      index + 1,
      erbilTime(order.placedAt ?? order.createdAt),
      order.buyerName || null,
      order.phone,
      order.city,
      order.address,
      order.product,
      order.price || null,
      order.size,
      order.color,
      order.quantity,
      order.notes,
      words.status[order.status],
    ])
  return xlsx({ name: words.sheet, rtl: lang !== 'en', columns: words.columns.map((title, index) => ({ title, width: WIDTHS[index] ?? 12 })), rows })
}

export function shopRoutes(kit: Kit, desk: OrderDesk): void {
  const { store, route, event } = kit
  const writes = new RateLimiter(300, MINUTE)
  const exports = new RateLimiter(30, MINUTE)

  const limit = (limiter: RateLimiter, key: string) => {
    const hit = limiter.hit(key)
    if (!hit.ok) throw new HttpError(429, 'too_many_requests', { headers: { 'Retry-After': String(Math.max(1, hit.retryAfter)) } })
  }

  /** The page asked for, when it is the customer's (null: all their pages). */
  async function pageParam(ownerId: string, raw: string | null): Promise<string | null> {
    if (raw === null || raw === '') return null
    const page = await store.findPage(raw)
    if (!page || page.ownerId !== ownerId) throw new HttpError(404, 'not_found')
    return page.id
  }

  async function ownOrder(ownerId: string, id: string | undefined): Promise<ShopOrder> {
    const order = id ? await store.findShopOrder(id) : null
    if (!order || order.ownerId !== ownerId) throw new HttpError(404, 'not_found')
    return order
  }

  route('GET', '/v1/my/shop-orders', 'customer', async (context) => {
    const { user } = signedIn(context)
    const query = context.url.searchParams
    const pageId = await pageParam(user.id, query.get('pageId'))
    const size = wholeParam(query.get('limit'), 50, 1, 100)
    const status = choiceParam(query.get('status'), LIST_STATUSES) ?? 'placed'
    const [orders, counts] = await Promise.all([
      store.listShopOrders({ limit: size, before: dateParam(query.get('before')), ownerId: user.id, ...(pageId ? { pageId } : {}), status }),
      store.countShopOrders({ ownerId: user.id, ...(pageId ? { pageId } : {}) }),
    ])
    return {
      status: 200,
      body: { orders: orders.map((order) => shopOrderJson(order, context.now)), next: nextCursor(orders, size, (order) => order.createdAt), counts },
    }
  })

  route('PATCH', '/v1/my/shop-orders/:id', 'customer', async (context) => {
    const { user } = signedIn(context)
    limit(writes, user.id)
    const body = asObject(await readJson(context.request, 4096))
    onlyFields(body, ['status', 'notify'])
    if (!(OWNER_STATUSES as readonly unknown[]).includes(body.status)) throw new HttpError(400, 'invalid', { field: 'status' })
    if (body.notify !== undefined && typeof body.notify !== 'boolean') throw new HttpError(400, 'invalid', { field: 'notify' })
    const status = body.status as ShopOrderStatus
    const order = await ownOrder(user.id, context.params.id)
    if (order.status === status) return { status: 200, body: { order: shopOrderJson(order, context.now), told: 'off' } }
    // Taken on by the owner: the buyer's conversation (if still going) ends.
    await store.updateShopOrder(order.id, { status, step: null }, context.now)
    const told: Told = body.notify === false ? 'off' : await desk.tellBuyer(order, status)
    event(context, 'activity', 'shop.order_status', { details: { orderId: order.id, pageId: order.pageId, from: order.status, to: status, told } })
    const saved = (await store.findShopOrder(order.id)) as ShopOrder
    return { status: 200, body: { order: shopOrderJson(saved, context.now), told } }
  })

  route('DELETE', '/v1/my/shop-orders/:id', 'customer', async (context) => {
    const { user } = signedIn(context)
    limit(writes, user.id)
    const order = await ownOrder(user.id, context.params.id)
    await store.deleteShopOrder(order.id)
    event(context, 'activity', 'shop.order_deleted', { details: { orderId: order.id, pageId: order.pageId } })
    return { status: 200, body: { ok: true } }
  })

  /** The orders as an Excel sheet, for the delivery company: a page's (or all), one status or every one sent. */
  route('GET', '/v1/my/shop-orders/export', 'customer', async (context) => {
    const { user } = signedIn(context)
    limit(exports, user.id)
    const query = context.url.searchParams
    const pageId = await pageParam(user.id, query.get('pageId'))
    const status = choiceParam(query.get('status'), LIST_STATUSES) ?? 'placed'
    const lang = choiceParam(query.get('lang'), ['ckb', 'ar', 'en'] as const) ?? 'ckb'
    const orders: ShopOrder[] = []
    let before: Date | undefined
    while (orders.length < EXPORT_MAX) {
      const batch = await store.listShopOrders({ limit: 500, ownerId: user.id, ...(pageId ? { pageId } : {}), status, ...(before ? { before } : {}) })
      orders.push(...batch)
      if (batch.length < 500) break
      before = batch.at(-1)?.createdAt
    }
    event(context, 'activity', 'shop.orders_exported', { details: { pageId, status, rows: orders.length } })
    return {
      status: 200,
      bytes: ordersSheet(orders.slice(0, EXPORT_MAX), lang),
      headers: {
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': `attachment; filename="welambot-orders-${erbilDay(context.now)}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    }
  })

  // The console: every page's orders, to help a customer (read only).
  route('GET', '/v1/admin/shop-orders', 'super_admin', async (context) => {
    const query = context.url.searchParams
    const size = wholeParam(query.get('limit'), 50, 1, 100)
    const pageId = query.get('pageId') || undefined
    const ownerId = query.get('ownerId') || undefined
    const status = choiceParam(query.get('status'), LIST_STATUSES)
    const filter = { ...(pageId ? { pageId } : {}), ...(ownerId ? { ownerId } : {}) }
    const [orders, counts] = await Promise.all([
      store.listShopOrders({ limit: size, before: dateParam(query.get('before')), ...filter, ...(status ? { status } : {}) }),
      store.countShopOrders(filter),
    ])
    const [pages, people] = await Promise.all([pagesFor(store, orders.map((order) => order.pageId)), peopleFor(store, orders.map((order) => order.ownerId))])
    return {
      status: 200,
      body: { orders: orders.map((order) => shopOrderJson(order, context.now)), next: nextCursor(orders, size, (order) => order.createdAt), counts, pages, people },
    }
  })
}
