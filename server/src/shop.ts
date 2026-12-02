import type { FacebookConfig } from './config.ts'
import { openToken } from './fbkit.ts'
import { type ChatMessage, GraphError, type Graph } from './graph.ts'
import { randomBytes } from 'node:crypto'
import { HttpError, RateLimiter, readJson, readRaw } from './http.ts'
import { asObject, choiceParam, dateParam, header, iso, KeyedLock, type Kit, MINUTE, onlyFields, signedIn, wholeParam } from './kit.ts'
import type { Logger } from './log.ts'
import { ANSWER_PAYLOAD_PREFIX, BUY_PAYLOAD_PREFIX, CONVERSATION_WINDOW_MS, IMAGE_PAYLOAD_PREFIX, imageInfo, MORE_PAYLOAD_PREFIX, ORDER_PAYLOAD_PREFIX, PICTURES_PAYLOAD_PREFIX } from './meta.ts'
import { sendNotice } from './notices.ts'
import { paidPlan, type BuyDesk } from './replies.ts'
import { nameFor } from './sequence.ts'
import { newId, newOrderCode } from './security.ts'
import { ConflictError, type ShopOrderPatch, type Store } from './store.ts'
import { erbilDay } from './time.ts'
import {
  CHOICE_FIELDS,
  CHOICE_LISTS,
  ORDER_FIELDS,
  ORDER_STEPS,
  SHOP_ORDER_STATUSES,
  type ChoiceField,
  type Notice,
  type OrderField,
  type OrderStep,
  type Page,
  type PageLink,
  type PendingNotice,
  type ShopOrder,
  type ShopOrderStatus,
  type ReplyOffer,
  type ShopReceipt,
  type Template,
  type TemplateOrderForm,
  type TemplateProduct,
} from './types.ts'
import { nextCursor, pagesFor, peopleFor } from './views.ts'
import { answerIs, CANCEL_WORDS, fold, iraqiMobile, NONE_WORDS, phoneShown, quantityOf, type ReplyLang, YES_WORDS } from './words.ts'
import { XLSX_TYPE, xlsx } from './xlsx.ts'

/*
 * A page's order form, in Messenger. A comment that asks to order gets the form's button in its private reply
 * (replies.ts); the buyer's tap opens the conversation (Messenger lets the page answer for 24 hours after the
 * buyer's last message), and the form asks, one by one, their mobile number (an Iraqi one: 07X XXXX XXXX,
 * however it is typed; a wrong one is asked again, saying why), the city, the address, then what the form
 * asks for the kind of shop (model, size, age, colour, flavour, weight, how many, when, words to write on it,
 * a note), and shows a summary to confirm. Confirmed, the order is the page's, with a short code both sides
 * use: its owner is notified, sees it in the app, changes its status (the buyer is told, with the code and,
 * once approved, the receipt's picture; outside Messenger's 24 hours it waits until the buyer writes again),
 * and downloads the orders as an Excel sheet for the delivery company.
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
/** The payloads replies.ts takes (the buttons of a private reply): never a buyer's answer to the form. */
const REPLY_PAYLOADS = [IMAGE_PAYLOAD_PREFIX, MORE_PAYLOAD_PREFIX, PICTURES_PAYLOAD_PREFIX, BUY_PAYLOAD_PREFIX]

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
      // The buttons of a private reply (more blocks, pictures, a card's «Order») are replies.ts's.
      if (payload && REPLY_PAYLOADS.some((prefix) => payload.startsWith(prefix))) continue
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
  /** Each question the form may ask after the address. */
  questions: Record<OrderField, string>
  /** The model question for car accessories: the car's model and year. */
  carModel: string
  choiceWrong: string
  quantityWrong: string
  summary: string
  confirm: string
  placed: (code: string) => string
  cancelled: string
  unavailable: string
  labels: Record<'product' | 'phone' | 'city' | 'address' | 'code' | OrderField, string>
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
    questions: {
      model: '📋 کام مۆدێل؟',
      size: '📏 کام قەبارە؟',
      age: '👶 بۆ تەمەنی چەند؟',
      color: '🎨 کام ڕەنگ؟',
      flavor: '😋 کام تام؟',
      weight: '⚖️ چەند کیلۆ؟',
      quantity: '🔢 چەند دانە؟',
      date: '📅 کەی پێویستتە؟ ڕۆژ و کاتەکەی بنووسە، یان یەکێک هەڵبژێرە.',
      message: '✍️ دەتەوێت چی لەسەری بنووسرێت (بۆ نموونە سەر کێک یان کارت)؟ بینووسە، یان «نییە» دابگرە.',
      notes: '📝 تێبینیت هەیە؟ بینووسە، یان «نییە» دابگرە.',
    },
    carModel: '🚗 مۆدێل و ساڵی ئۆتۆمبێلەکەت چییە؟',
    choiceWrong: '⚠️ تکایە یەکێک هەڵبژێرە یان بینووسە.',
    quantityWrong: '⚠️ تکایە ژمارەیەک لە 1 تا 99 بنووسە.',
    summary: '🧾 پوختەی داواکارییەکەت:',
    confirm: 'هەموو شتێک دروستە؟',
    placed: (code) => `✅ سوپاس! داواکارییەکەت گەیشت، بەم زووانە پەیوەندیت پێوە دەکەین.\n🧾 کۆدی داواکاری: ${code}`,
    cancelled: 'داواکارییەکەت هەڵوەشێنرایەوە. هەر کاتێک ویستت دووبارە داوای بکەرەوە 🌷',
    unavailable: 'ببورە، ئێستا داواکردن لێرە بەردەست نییە.',
    labels: {
      product: '🛍️ بەرهەم',
      phone: '📱 مۆبایل',
      city: '🏙️ شار',
      address: '📍 ناونیشان',
      code: '🧾 کۆدی داواکاری',
      model: '📋 مۆدێل',
      size: '📏 قەبارە',
      age: '👶 تەمەن',
      color: '🎨 ڕەنگ',
      flavor: '😋 تام',
      weight: '⚖️ کێش',
      quantity: '🔢 دانە',
      date: '📅 کات',
      message: '✍️ نووسین',
      notes: '📝 تێبینی',
    },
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
    questions: {
      model: '📋 أي موديل؟',
      size: '📏 أي قياس؟',
      age: '👶 لأي عمر؟',
      color: '🎨 أي لون؟',
      flavor: '😋 أي نكهة؟',
      weight: '⚖️ كم كيلو؟',
      quantity: '🔢 كم قطعة؟',
      date: '📅 متى تحتاجه؟ اكتب اليوم والوقت، أو اختر واحداً.',
      message: '✍️ ماذا تريد أن نكتب عليه (مثلاً على الكيك أو البطاقة)؟ اكتبه، أو اضغط «لا يوجد».',
      notes: '📝 هل لديك ملاحظة؟ اكتبها، أو اضغط «لا يوجد».',
    },
    carModel: '🚗 ما موديل سيارتك وسنة صنعها؟',
    choiceWrong: '⚠️ اختر واحداً أو اكتبه من فضلك.',
    quantityWrong: '⚠️ اكتب رقماً من 1 إلى 99 من فضلك.',
    summary: '🧾 ملخص طلبك:',
    confirm: 'هل كل شيء صحيح؟',
    placed: (code) => `✅ شكراً! وصلنا طلبك وسنتواصل معك قريباً.\n🧾 رمز الطلب: ${code}`,
    cancelled: 'تم إلغاء طلبك. يمكنك الطلب مجدداً في أي وقت 🌷',
    unavailable: 'عذراً، الطلب غير متاح هنا حالياً.',
    labels: {
      product: '🛍️ المنتج',
      phone: '📱 الموبايل',
      city: '🏙️ المدينة',
      address: '📍 العنوان',
      code: '🧾 رمز الطلب',
      model: '📋 الموديل',
      size: '📏 القياس',
      age: '👶 العمر',
      color: '🎨 اللون',
      flavor: '😋 النكهة',
      weight: '⚖️ الوزن',
      quantity: '🔢 العدد',
      date: '📅 الموعد',
      message: '✍️ النص',
      notes: '📝 ملاحظة',
    },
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
const WINDOW_MS = CONVERSATION_WINDOW_MS
const CITY_MAX = 40
const CHOICE_MAX = 40
/** When the buyer wants it, in their words ("Thursday evening, after 6"). */
const DATE_MAX = 80
const ADDRESS_MIN = 5
const ADDRESS_MAX = 300
const MESSAGE_MAX = 200
const NOTES_MAX = 500
/** A message is read as "cancel" only when it is this short (an address may well contain the word). */
const CANCEL_WORDS_MAX = 3

/** The questions a form asks, in order: always the phone, the city and the address; then its own; then the summary. */
export const stepsOf = (form: Pick<TemplateOrderForm, 'fields'>): OrderStep[] =>
  ORDER_STEPS.filter((step) => step === 'phone' || step === 'city' || step === 'address' || step === 'confirm' || (form.fields as readonly string[]).includes(step))

const answer = (value: string) => ({ payload: `${ANSWER_PAYLOAD_PREFIX}${value}` })
const button = (title: string, value: string) => ({ title, ...answer(value) })
const chars = (text: string) => [...text].length
const isChoice = (step: OrderStep): step is ChoiceField => (CHOICE_FIELDS as readonly string[]).includes(step)

/**
 * The order form as one order asks it: the template's, with the sizes and colours of the product ordered when it
 * has its own (an empty list means the template's). The questions asked stay the form's.
 */
export function formFor(template: Pick<Template, 'order' | 'products'> | null, productId: string | null): TemplateOrderForm | null {
  const form = template?.order ?? null
  if (!form || !template) return null
  const product = productId ? template.products.find((item) => item.id === productId) : undefined
  return product ? { ...form, sizes: product.sizes ?? form.sizes, colors: product.colors ?? form.colors } : form
}

/** What the form's questions read from an order. */
export type FormOrder = Pick<ShopOrder, 'lang' | 'category' | 'product' | 'price' | 'phone' | 'city' | 'address' | 'steps' | OrderField>

/** An order's answer to a question, as people read it (null: none). */
export function answerOf(order: Pick<ShopOrder, OrderField>, field: OrderField): string | null {
  const value = order[field]
  return value === null || value === undefined || value === '' ? null : String(value)
}

/** A question's words for the kind of shop (car accessories ask the car's model and year). */
const questionWords = (words: FormWords, category: ShopOrder['category'], field: OrderField) => (field === 'model' && category === 'car' ? words.carModel : words.questions[field])

/** A question as it is sent: its words and its buttons (the form's choices, "none", always "cancel"). */
export function questionOf(order: FormOrder, step: OrderStep, form: TemplateOrderForm | null): ChatMessage {
  const words = FORM_WORDS[order.lang]
  const cancel = button(words.buttons.cancel, 'cancel')
  const choices = (list: readonly string[] | undefined) => (list ?? []).slice(0, 12).map((choice) => button(choice, `v:${choice}`))
  if (isChoice(step)) return { text: questionWords(words, order.category, step), buttons: [...choices(form?.[CHOICE_LISTS[step]]), cancel] }
  switch (step) {
    case 'phone':
      return { text: words.phone, askPhone: true, buttons: [cancel] }
    case 'city':
      return { text: words.city, buttons: [...choices(form?.cities), cancel] }
    case 'address':
      return { text: words.address, buttons: [cancel] }
    case 'quantity':
      return { text: words.questions.quantity, buttons: [...['1', '2', '3', '4', '5'].map((value) => button(value, `v:${value}`)), cancel] }
    case 'message':
    case 'notes':
      return { text: words.questions[step], buttons: [button(words.buttons.skip, 'skip'), cancel] }
    default:
      return { text: summaryOf(order), buttons: [button(words.buttons.yes, 'yes'), button(words.buttons.edit, 'edit'), cancel] }
  }
}

/** The order as the buyer confirms it: only what was asked. */
export function summaryOf(order: FormOrder): string {
  const words = FORM_WORDS[order.lang]
  const lines = [words.summary, `${words.labels.product}: ${order.product}${order.price ? ` — ${order.price}` : ''}`]
  if (order.phone) lines.push(`${words.labels.phone}: ${phoneShown(order.phone)}`)
  if (order.city) lines.push(`${words.labels.city}: ${order.city}`)
  if (order.address) lines.push(`${words.labels.address}: ${order.address}`)
  for (const field of ORDER_FIELDS) {
    const value = order.steps.includes(field) ? answerOf(order, field) : null
    if (value) lines.push(`${words.labels[field]}: ${value}`)
  }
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
  const step = order.step
  if (step && isChoice(step)) {
    const max = step === 'date' ? DATE_MAX : CHOICE_MAX
    return value && chars(value) <= max ? { kind: 'next', patch: { [step]: value } } : { kind: 'again', warning: value ? words.choiceWrong : null }
  }
  switch (step) {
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
    case 'quantity': {
      const quantity = value ? quantityOf(value) : null
      return quantity ? { kind: 'next', patch: { quantity } } : { kind: 'again', warning: value ? words.quantityWrong : null }
    }
    case 'message':
    case 'notes': {
      if (tapped === 'skip') return { kind: 'next', patch: { [step]: null } }
      if (!text) return { kind: 'again', warning: null }
      // "No" only when that is all it says ("no, but in black" is a note).
      const none = NONE_WORDS.some((word) => fold(word) === fold(text))
      return { kind: 'next', patch: { [step]: none ? null : [...text].slice(0, step === 'notes' ? NOTES_MAX : MESSAGE_MAX).join('') } }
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
  /** The buyers' lock (`<page>:<buyer>`) the replier uses too, so a card never lands in the middle of the form's questions. */
  buyerLock?: KeyedLock
}

/**
 * What became of telling the buyer about a change: sent; waiting for Messenger's 24 hours to open again (it goes
 * when the buyer next writes to the page); refused; or nothing to say.
 */
export type Told = 'sent' | 'queued' | 'failed' | 'off'

/** Messages waiting for one order, at most (the oldest go first when there are more). */
const PENDING_MAX = 5
const HOUR_MS = 60 * 60 * 1000
/** A receipt's picture waits a week for the buyer to write again; once Messenger has it, it goes within the hour. */
export const RECEIPT_WAIT_MS = 7 * 24 * HOUR_MS
/**
 * A receipt's public address, for Meta to fetch it: a PDF's ends in a name the buyer sees (`welambot-<CODE>.pdf`);
 * a picture kept from before PDFs is at its own id.
 */
export const receiptUrl = (apiUrl: string, receipt: Pick<ShopReceipt, 'id' | 'type'>, code: string) =>
  `${apiUrl.replace(/\/+$/, '')}/v1/receipts/${receipt.id}${receipt.type === 'application/pdf' ? `/welambot-${code}.pdf` : ''}`

/** What the buyer is told about a new status: the status, the order's code and what was ordered (null: nothing). */
export function toldText(order: Pick<ShopOrder, 'lang' | 'code' | 'product'>, status: ShopOrderStatus): string | null {
  const words = FORM_WORDS[order.lang]
  const line = words.told[status]
  if (!line) return null
  return [line, order.code ? `${words.labels.code}: ${order.code}` : null, order.product ? `${words.labels.product}: ${order.product}` : null].filter(Boolean).join('\n')
}

/** The owner's notice of a buyer's new order: who (first name), what and its code, on which page. */
export function orderNotice(page: Pick<Page, 'id' | 'ownerId' | 'name'>, order: Pick<ShopOrder, 'id' | 'code' | 'product' | 'buyerName'>, now: Date): Notice {
  const buyer = firstName(order.buyerName)
  return {
    id: newId('ntc'),
    audience: 'user',
    userId: page.ownerId,
    kind: 'shop_order',
    pageId: page.id,
    data: { pageName: page.name, orderId: order.id, code: order.code, product: order.product, ...(buyer ? { buyer } : {}) },
    title: 'داواکارییەکی نوێ',
    body: [buyer, order.product, order.code].filter(Boolean).join(' · '),
    createdAt: now,
    createdBy: 'system',
  }
}

export class OrderDesk implements BuyDesk {
  private readonly options: DeskOptions
  private readonly lock: KeyedLock
  private readonly running = new Set<Promise<void>>()

  constructor(options: DeskOptions) {
    this.options = options
    this.lock = options.buyerLock ?? new KeyedLock()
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
    // The buyer wrote: Messenger lets the page answer for 24 hours again, and what waited for that goes first.
    await this.reopened(page, message.senderId)
    if (message.payload?.startsWith(ORDER_PAYLOAD_PREFIX)) return this.start(page, message, message.payload.slice(ORDER_PAYLOAD_PREFIX.length))
    return this.answer(page, message)
  }

  /** Each buyer's work, one at a time: their messages, and the owner's news for them. */
  private serial<T>(page: Pick<Page, 'externalId'>, buyerId: string, work: () => Promise<T>): Promise<T> {
    return this.lock.run(`${page.externalId ?? ''}:${buyerId}`, work)
  }

  /** Messenger lets the page write to the buyer: 24 hours after their last message. */
  private open(order: Pick<ShopOrder, 'lastBuyerAt'>): boolean {
    return this.options.now().getTime() - order.lastBuyerAt.getTime() < WINDOW_MS
  }

  /** The buyer wrote to the page: their orders note it, and the messages waiting for them go now. */
  private async reopened(page: Page, buyerId: string): Promise<void> {
    const { store, now } = this.options
    const at = now()
    const waiting = await store.touchShopBuyer(page.id, buyerId, at)
    if (!waiting.length || page.status !== 'active') return
    const sending = await this.tokenOf(page)
    if (!sending) return
    for (const order of waiting) {
      const left: PendingNotice[] = []
      for (const notice of order.pending) {
        // News older than a week is not sent any more (its picture has gone too).
        if (at.getTime() - notice.at.getTime() > RECEIPT_WAIT_MS) continue
        // In their order: once one cannot go, it and the ones after it wait for the next time.
        if (left.length || !(await this.deliver(page, sending, order, notice))) left.push(notice)
      }
      await store.updateShopOrder(order.id, { pending: left }, at)
      this.options.record?.('shop.pending_sent', page.ownerId, { pageId: page.id, orderId: order.id, sent: order.pending.length - left.length, left: left.length })
    }
  }

  /** One waiting message: the status's words with the code, then the receipt if there is one. */
  private async deliver(page: Page, sending: { link: PageLink; token: string }, order: ShopOrder, notice: PendingNotice): Promise<boolean> {
    const text = toldText(order, notice.status)
    if (text && !(await this.send(page, sending.link, sending.token, order.buyerId, [{ text }]))) return false
    return notice.receiptId ? this.sendReceiptFile(page, sending, order, notice.receiptId) : true
  }

  /**
   * A receipt to the buyer (Meta fetches it from its address): a PDF as a file; a picture kept from before PDFs
   * as a picture. Kept an hour more once Messenger has it, then it goes.
   */
  private async sendReceiptFile(page: Page, sending: { link: PageLink; token: string }, order: Pick<ShopOrder, 'buyerId' | 'code'>, receiptId: string): Promise<boolean> {
    const { graph, store, facebook, log, now } = this.options
    const receipt = await store.findShopReceipt(receiptId)
    if (!receipt) return true
    const url = receiptUrl(facebook.apiUrl, receipt, order.code)
    try {
      if (receipt.type === 'application/pdf') await (graph as Graph).sendAttachment('facebook', page.externalId as string, sending.token, order.buyerId, { type: 'file', url })
      else await (graph as Graph).sendImages('facebook', page.externalId as string, sending.token, order.buyerId, [url])
      await store.expireShopReceipt(receipt.id, new Date(now().getTime() + HOUR_MS))
      return true
    } catch (error) {
      if (!(error instanceof GraphError)) throw error
      if (error.tokenGone) await store.savePageLink({ ...sending.link, token: null, problem: 'token_gone', updatedAt: now() })
      log.warn('shop.receipt_failed', { page: page.id, code: error.code, subcode: error.subcode })
      return false
    }
  }

  /** Keeps a message for the buyer until they write again (the newest few). */
  private async queue(order: ShopOrder, notice: PendingNotice): Promise<void> {
    const pending = [...order.pending, notice].slice(-PENDING_MAX)
    await this.options.store.updateShopOrder(order.id, { pending }, this.options.now())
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
    await this.begin(page, sending, message, { postId: offer.postId, buyerName: offer.buyerName, lang: offer.lang, template, product: null })
  }

  /**
   * A tap on a product's «Order» (a card's button, or the line after its pictures): the form starts for that
   * product, with its name and price on the order and its own sizes and colours as the choices. If a form for
   * the same product is under way it goes on where it was; one for another product is dropped (it was never
   * sent) and the new one starts, as the form's own restart does. A product that has run out starts nothing
   * (replies.ts tells the buyer before it comes here).
   */
  async buy(page: Page, offer: ReplyOffer, template: Template, product: TemplateProduct, tap: { senderId: string; messageId: string | null }): Promise<void> {
    await this.serial(page, tap.senderId, async () => {
      const { store, now, record } = this.options
      const message = { senderId: tap.senderId, messageId: tap.messageId }
      // The buyer tapped: Messenger lets the page answer for 24 hours again, and what waited for that goes first.
      await this.reopened(page, tap.senderId)
      const at = now()
      if (page.status !== 'active' || !page.plan || page.plan.endsAt <= at || !paidPlan(page)) {
        record?.('shop.tap', page.ownerId, { pageId: page.id, result: 'no_plan' })
        return
      }
      const sending = await this.tokenOf(page)
      if (!sending) {
        record?.('shop.tap', page.ownerId, { pageId: page.id, result: 'no_token' })
        return
      }
      if (!template.order?.on || !product.inStock) {
        await this.send(page, sending.link, sending.token, tap.senderId, [{ text: FORM_WORDS[offer.lang].unavailable }])
        record?.('shop.tap', page.ownerId, { pageId: page.id, result: 'form_off' })
        return
      }
      const open = await store.openShopOrder(page.id, tap.senderId, new Date(at.getTime() - WINDOW_MS))
      if (open?.step) {
        if (open.productId === product.id) return this.resume(page, { ...message, pageExternalId: page.externalId ?? '', text: null, payload: null })
        await store.deleteShopOrder(open.id)
      }
      await this.begin(page, sending, message, { postId: offer.postId, buyerName: offer.buyerName, lang: offer.lang, template, product })
    })
  }

  /** The order, kept as the buyer starts it, and its first question (the form's own product, or one of the template's products). */
  private async begin(
    page: Page,
    sending: { link: PageLink; token: string },
    message: { senderId: string; messageId: string | null },
    source: { postId: string; buyerName: string; lang: ReplyLang; template: Template; product: TemplateProduct | null },
  ): Promise<void> {
    const { store, now, record } = this.options
    const { template, product, lang } = source
    const form = template.order as TemplateOrderForm
    const at = now()
    const steps = stepsOf(form)
    let order: ShopOrder = {
      id: newId('so'),
      code: newOrderCode(),
      ownerId: page.ownerId,
      pageId: page.id,
      postId: source.postId,
      templateId: template.id,
      productId: product?.id ?? null,
      buyerId: message.senderId,
      buyerName: source.buyerName,
      lang,
      category: form.category,
      // Copied now: a later edit of the template never rewrites an order.
      product: product ? nameFor(product, lang) : form.product,
      price: product ? product.price : form.price,
      phone: null,
      city: null,
      address: null,
      model: null,
      size: null,
      age: null,
      color: null,
      flavor: null,
      weight: null,
      quantity: null,
      date: null,
      message: null,
      notes: null,
      status: 'incomplete',
      pending: [],
      steps,
      step: steps[0] as OrderStep,
      lastMessageId: message.messageId,
      lastBuyerAt: at,
      placedAt: null,
      createdAt: at,
      updatedAt: at,
    }
    // A code another order has (one in a billion): another.
    for (let attempt = 0; ; attempt++) {
      try {
        await store.addShopOrder(order)
        break
      } catch (error) {
        if (!(error instanceof ConflictError) || attempt >= 4) throw error
        order = { ...order, code: newOrderCode() }
      }
    }
    const first = questionOf(order, order.step as OrderStep, formFor(template, order.productId))
    await this.send(page, sending.link, sending.token, message.senderId, [{ ...first, text: `${FORM_WORDS[order.lang].start(firstName(order.buyerName))}\n\n${first.text}` }])
    record?.('shop.order_started', page.ownerId, { pageId: page.id, orderId: order.id, product: Boolean(product) })
  }

  /** The order under way asks its question again (a second tap, a sticker instead of an answer). */
  private async resume(page: Page, message: ChatIn): Promise<void> {
    const { store, now } = this.options
    const order = await store.openShopOrder(page.id, message.senderId, new Date(now().getTime() - WINDOW_MS))
    if (!order?.step || (message.messageId && order.lastMessageId === message.messageId)) return
    const sending = await this.tokenOf(page)
    if (!sending) return
    const form = formFor(await store.findTemplate(order.templateId), order.productId)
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
    const form = formFor(await store.findTemplate(order.templateId), order.productId)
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
        await this.send(page, link, token, message.senderId, [{ text: words.placed(order.code) }])
        // The owner hears of it in the app (its notices), with the buyer's first name, what and the code.
        await sendNotice(store, this.options.log, orderNotice(page, order, at))
        record?.('shop.order_placed', page.ownerId, { pageId: page.id, orderId: order.id })
        return
      }
      case 'restart': {
        const first = order.steps[0] as OrderStep
        const cleared: ShopOrderPatch = { phone: null, city: null, address: null, ...Object.fromEntries(ORDER_FIELDS.map((field) => [field, null])) }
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

  /**
   * Tells the buyer their order's new status, with its code: now, while Messenger allows (24 hours after their
   * last message), or else when they next write to the page.
   */
  async tellBuyer(order: ShopOrder, status: ShopOrderStatus): Promise<Told> {
    const { store, now } = this.options
    const page = await store.findPage(order.pageId)
    if (!page || page.status !== 'active') return 'failed'
    return this.serial(page, order.buyerId, async () => {
      const fresh = await store.findShopOrder(order.id)
      if (!fresh) return 'failed'
      const text = toldText(fresh, status)
      if (!text) return 'off'
      if (!this.open(fresh)) {
        await this.queue(fresh, { status, receiptId: null, at: now() })
        return 'queued'
      }
      const sending = await this.tokenOf(page)
      if (!sending) return 'failed'
      return (await this.send(page, sending.link, sending.token, fresh.buyerId, [{ text }])) ? 'sent' : 'failed'
    })
  }

  /**
   * Sends the receipt's picture the owner's app made: now, while Messenger allows; or with the status's message
   * waiting for the buyer to write again.
   */
  async sendReceipt(order: ShopOrder, receipt: ShopReceipt): Promise<Told> {
    const { store, now } = this.options
    const page = await store.findPage(order.pageId)
    if (!page || page.status !== 'active') return 'failed'
    return this.serial(page, order.buyerId, async () => {
      const fresh = await store.findShopOrder(order.id)
      if (!fresh) return 'failed'
      if (!this.open(fresh)) {
        const last = fresh.pending.at(-1)
        // It goes with the status's message already waiting (the approval), else with the order's status.
        const pending = last && last.status === fresh.status && !last.receiptId ? [...fresh.pending.slice(0, -1), { ...last, receiptId: receipt.id }] : [...fresh.pending, { status: fresh.status, receiptId: receipt.id, at: now() }].slice(-PENDING_MAX)
        await store.updateShopOrder(fresh.id, { pending }, now())
        return 'queued'
      }
      const sending = await this.tokenOf(page)
      if (!sending) return 'failed'
      return (await this.sendReceiptFile(page, sending, fresh, receipt.id)) ? 'sent' : 'failed'
    })
  }
}

/** The first of a person's names, to greet them by. */
const firstName = (name: string) => name.trim().split(/\s+/)[0]?.slice(0, 40) ?? ''

// ------------------------------------------------------------------ the owner's orders, and the console's

/** Statuses the owner sets (an order still being filled is only the buyer's). */
const OWNER_STATUSES = SHOP_ORDER_STATUSES.filter((status) => status !== 'incomplete')
const LIST_STATUSES = [...SHOP_ORDER_STATUSES, 'placed'] as const
const EXPORT_MAX = 5000
/** A receipt as an app makes it: a PDF of a page or two, or (before PDFs) a picture about 1080 pixels wide. */
const RECEIPT_BYTES_MAX = 3 * 1024 * 1024

/** An order as the app and the console show it (never the buyer's Messenger id). */
export function shopOrderJson(order: ShopOrder, now: Date) {
  return {
    id: order.id,
    code: order.code,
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
    model: order.model,
    size: order.size,
    age: order.age,
    color: order.color,
    flavor: order.flavor,
    weight: order.weight,
    quantity: order.quantity,
    date: order.date,
    message: order.message,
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
    // Messages for the buyer waiting for them to write again.
    waiting: order.pending.length,
  }
}

type ExportColumn = '#' | 'code' | 'date' | 'buyer' | 'phone' | 'city' | 'address' | 'product' | 'price' | OrderField | 'status'

const EXPORT_WORDS = {
  ckb: {
    sheet: 'داواکارییەکان',
    columns: {
      '#': '#',
      code: 'کۆد',
      date: 'بەروار',
      buyer: 'ناوی کڕیار',
      phone: 'مۆبایل',
      city: 'شار',
      address: 'ناونیشان',
      product: 'بەرهەم',
      price: 'نرخ',
      model: 'مۆدێل',
      size: 'قەبارە',
      age: 'تەمەن',
      color: 'ڕەنگ',
      flavor: 'تام',
      weight: 'کێش',
      quantity: 'دانە',
      date_: 'کاتی گەیاندن',
      message: 'نووسین',
      notes: 'تێبینی',
      status: 'دۆخ',
    },
    status: { incomplete: 'ناتەواو', received: 'وەرگیراوە', approved: 'پەسەندکرا', rejected: 'ڕەتکرایەوە', shipped: 'نێردرا', delivered: 'گەیەندرا', cancelled: 'هەڵوەشێنرایەوە' },
  },
  ar: {
    sheet: 'الطلبات',
    columns: {
      '#': '#',
      code: 'الرمز',
      date: 'التاريخ',
      buyer: 'اسم الزبون',
      phone: 'الموبايل',
      city: 'المدينة',
      address: 'العنوان',
      product: 'المنتج',
      price: 'السعر',
      model: 'الموديل',
      size: 'القياس',
      age: 'العمر',
      color: 'اللون',
      flavor: 'النكهة',
      weight: 'الوزن',
      quantity: 'العدد',
      date_: 'موعد التوصيل',
      message: 'النص',
      notes: 'ملاحظة',
      status: 'الحالة',
    },
    status: { incomplete: 'غير مكتمل', received: 'مستلم', approved: 'مقبول', rejected: 'مرفوض', shipped: 'تم الشحن', delivered: 'تم التوصيل', cancelled: 'ملغى' },
  },
  en: {
    sheet: 'Orders',
    columns: {
      '#': '#',
      code: 'Code',
      date: 'Date',
      buyer: 'Buyer',
      phone: 'Mobile',
      city: 'City',
      address: 'Address',
      product: 'Product',
      price: 'Price',
      model: 'Model',
      size: 'Size',
      age: 'Age',
      color: 'Colour',
      flavor: 'Flavour',
      weight: 'Weight',
      quantity: 'Quantity',
      date_: 'Delivery date',
      message: 'Message',
      notes: 'Note',
      status: 'Status',
    },
    status: { incomplete: 'Incomplete', received: 'Received', approved: 'Approved', rejected: 'Rejected', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' },
  },
} as const satisfies Record<string, { sheet: string; columns: Record<ExportColumn | 'date_', string>; status: Record<ShopOrderStatus, string> }>

/** Each column's width in characters. */
const WIDTHS: Record<string, number> = { '#': 5, code: 10, date: 17, buyer: 22, phone: 15, city: 14, address: 40, product: 26, price: 14, quantity: 8, notes: 30, message: 26, date_: 18, status: 14 }

/** "2026-12-01 14:05", Erbil time. */
function erbilTime(date: Date): string {
  const shifted = new Date(date.getTime() + 3 * 60 * 60 * 1000)
  return `${erbilDay(date)} ${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`
}

/**
 * The orders as an Excel sheet, oldest first (the order a delivery company works through them): the code, who,
 * where and what, then a column for each question any of them was asked (no empty columns), then the status.
 */
export function ordersSheet(orders: readonly ShopOrder[], lang: keyof typeof EXPORT_WORDS): Buffer {
  const words = EXPORT_WORDS[lang]
  const asked = ORDER_FIELDS.filter((field) => orders.some((order) => order.steps.includes(field)))
  // The delivery date's column is named `date_` in the words (`date` is the order's own date).
  const title = (column: ExportColumn | 'date_') => words.columns[column]
  const columns = [
    { title: title('#'), width: WIDTHS['#'] ?? 5 },
    { title: title('code'), width: WIDTHS.code ?? 10 },
    { title: title('date'), width: WIDTHS.date ?? 17 },
    { title: title('buyer'), width: WIDTHS.buyer ?? 22 },
    { title: title('phone'), width: WIDTHS.phone ?? 15 },
    { title: title('city'), width: WIDTHS.city ?? 14 },
    { title: title('address'), width: WIDTHS.address ?? 40 },
    { title: title('product'), width: WIDTHS.product ?? 26 },
    { title: title('price'), width: WIDTHS.price ?? 14 },
    ...asked.map((field) => ({ title: title(field === 'date' ? 'date_' : field), width: WIDTHS[field === 'date' ? 'date_' : field] ?? 12 })),
    { title: title('status'), width: WIDTHS.status ?? 14 },
  ]
  const rows = [...orders]
    .sort((a, b) => (a.placedAt ?? a.createdAt).getTime() - (b.placedAt ?? b.createdAt).getTime())
    .map((order, index) => [
      index + 1,
      order.code || null,
      erbilTime(order.placedAt ?? order.createdAt),
      order.buyerName || null,
      order.phone,
      order.city,
      order.address,
      order.product,
      order.price || null,
      ...asked.map((field) => (field === 'quantity' ? order.quantity : answerOf(order, field))),
      words.status[order.status],
    ])
  return xlsx({ name: words.sheet, rtl: lang !== 'en', columns, rows })
}

export function shopRoutes(kit: Kit, desk: OrderDesk): void {
  const { store, route, event, live } = kit
  const writes = new RateLimiter(300, MINUTE)
  const exports = new RateLimiter(30, MINUTE)
  const receipts = new RateLimiter(60, MINUTE)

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
    const told: Told = body.notify === false ? 'off' : await desk.tellBuyer({ ...order, status, step: null }, status)
    event(context, 'activity', 'shop.order_status', { details: { orderId: order.id, pageId: order.pageId, from: order.status, to: status, told } })
    // The owner's other devices show the new status at once.
    live.publish(user.id, 'orders', order.pageId)
    const saved = (await store.findShopOrder(order.id)) as ShopOrder
    return { status: 200, body: { order: shopOrderJson(saved, context.now), told } }
  })

  /**
   * The receipt the owner's app made (its design, its fonts), for the buyer: a PDF in the buyer's language, sent in
   * Messenger now, or with the message waiting for them to write again. A PNG (what the app made before PDFs) is
   * still taken, for an app tab opened before the change.
   */
  route('PUT', '/v1/my/shop-orders/:id/receipt', 'customer', async (context) => {
    const { user } = signedIn(context)
    limit(receipts, user.id)
    const order = await ownOrder(user.id, context.params.id)
    if (order.status === 'incomplete') throw new HttpError(409, 'order_incomplete')
    const type = (header(context.request, 'content-type') ?? '').split(';')[0]?.trim().toLowerCase()
    if (type !== 'application/pdf' && type !== 'image/png') throw new HttpError(415, 'receipt_required')
    const bytes = await readRaw(context.request, RECEIPT_BYTES_MAX)
    if (type === 'application/pdf') {
      // A PDF starts with "%PDF-" and ends with "%%EOF" (and is more than a header).
      if (bytes.length < 100 || bytes.subarray(0, 5).toString('latin1') !== '%PDF-' || !bytes.subarray(-1024).toString('latin1').includes('%%EOF')) throw new HttpError(400, 'invalid_pdf')
    } else {
      const info = imageInfo(bytes)
      if (!info || info.type !== 'image/png' || info.width < 600 || info.width > 2400 || info.height < 600 || info.height > 6000) throw new HttpError(400, 'invalid_image')
    }
    const receipt: ShopReceipt = {
      id: `${randomBytes(16).toString('base64url')}${type === 'image/png' ? '.png' : ''}`,
      orderId: order.id,
      ownerId: user.id,
      type,
      data: bytes,
      size: bytes.length,
      createdAt: context.now,
      expiresAt: new Date(context.now.getTime() + RECEIPT_WAIT_MS),
    }
    await store.addShopReceipt(receipt)
    const told = await desk.sendReceipt(order, receipt)
    // Not sent and not waiting: nothing will fetch it.
    if (told === 'failed') await store.deleteShopReceipt(receipt.id)
    event(context, 'activity', 'shop.receipt', { details: { orderId: order.id, pageId: order.pageId, size: bytes.length, type, told } })
    const saved = (await store.findShopOrder(order.id)) as ShopOrder
    return { status: 200, body: { order: shopOrderJson(saved, context.now), told } }
  })

  // A receipt's PDF, for Meta to fetch while it delivers the message (an address only Meta is given): its id, then the file's name.
  route('GET', '/v1/receipts/:id/:name', 'public', async (context) => {
    const id = context.params.id ?? ''
    const name = context.params.name ?? ''
    if (!/^[A-Za-z0-9_-]{22}$/.test(id) || !/^welambot-[A-Za-z0-9]{4,12}\.pdf$/.test(name)) throw new HttpError(404, 'not_found')
    const receipt = await store.findShopReceipt(id)
    if (!receipt || receipt.type !== 'application/pdf' || receipt.expiresAt <= context.now) throw new HttpError(404, 'not_found')
    return {
      status: 200,
      bytes: receipt.data,
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}"`, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
    }
  })

  // A receipt's picture kept from before PDFs.
  route('GET', '/v1/receipts/:file', 'public', async (context) => {
    const file = context.params.file ?? ''
    if (!/^[A-Za-z0-9_-]{22}\.png$/.test(file)) throw new HttpError(404, 'not_found')
    const receipt = await store.findShopReceipt(file)
    if (!receipt || receipt.type !== 'image/png' || receipt.expiresAt <= context.now) throw new HttpError(404, 'not_found')
    return { status: 200, bytes: receipt.data, headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } }
  })

  route('DELETE', '/v1/my/shop-orders/:id', 'customer', async (context) => {
    const { user } = signedIn(context)
    limit(writes, user.id)
    const order = await ownOrder(user.id, context.params.id)
    await store.deleteShopOrder(order.id)
    // Its notice (the buyer's name, what) and any receipt waiting go with it.
    await store.deleteNotices({ userId: user.id, orderId: order.id })
    event(context, 'activity', 'shop.order_deleted', { details: { orderId: order.id, pageId: order.pageId } })
    live.publish(user.id, 'orders', order.pageId)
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
