import { useId, useState, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { ChevronDown, Plus, X } from '../components/icons'
import { ClipboardList, Lock, MessageCircleQuestion } from '../components/shopIcons'
import { PlanLock } from '../components/PlanLock'
import { buttonClass, Field, inputClass, Switch } from '../components/ui'
import { CATEGORIES, CATEGORY_FIELDS, CHOICE_LISTS, isChoice, LISTS, markOf, ORDER_FIELDS, readyChoices } from '../data/orderForm'
import type { ChoiceList, OrderCategory, OrderField, OrderForm, TemplateTopic, TopicBlock, TopicKind } from '../data/store'
import { composerText, type ComposerMessages } from '../i18n/composer'
import { shopText, type ShopMessages } from '../i18n/shop'
import { cx } from '../lib/cx'
import { BUTTON_MAX, checkComposer, CHOICES_MAX, cleanComposer, formImage, formVoice, hasComposerErrors, NO_ERRORS, type ComposerErrors, type ComposerState, type FormImage, type FormVoiceFile } from './compose'
import { Composer } from './Composer'
import { WordsInput } from './WordsInput'

/*
 * The template editor's parts for paid plans: Arabic replies, answers by question (a reply and a message, made of
 * the same parts as a template's, for comments with the question's words), and the order form (Messenger asks the
 * buyer's details; the order shows under Orders). The server checks the same rules
 * (server/src/answers.ts); its suggested words are the same as these (a QA check compares them).
 */

export const TOPICS_MAX = 10

/** The words the app suggests for each question and for an order (server/src/words.ts has the same). */
export const PRESET_WORDS = {
  price: {
    ckb: ['نرخ', 'چەندە', 'بە چەند', 'بەچەند', 'چەنە', 'بەچەنە', 'نرخی چەندە'],
    ar: ['سعر', 'السعر', 'بكم', 'شكد', 'اشكد', 'شگد', 'شقد', 'كم السعر'],
    en: ['price', 'how much', 'cost'],
  },
  address: {
    ckb: ['ناونیشان', 'لە کوێ', 'لەکوێ', 'لە کوێن', 'شوێنتان', 'لۆکەیشن', 'ئەدرەس'],
    ar: ['عنوان', 'العنوان', 'وين', 'وينكم', 'موقع', 'المكان', 'لوكيشن'],
    en: ['address', 'location', 'where'],
  },
  delivery: {
    ckb: ['گەیاندن', 'گەیاندنی', 'دیلیڤەری', 'دلیڤەری', 'دەگەیەنن', 'دەینێرن', 'ناردن'],
    ar: ['توصيل', 'التوصيل', 'دليفري', 'يوصل', 'توصلون', 'شحن'],
    en: ['delivery', 'shipping', 'deliver'],
  },
  phone: {
    ckb: ['ژمارەی تەلەفۆن', 'ژمارەی مۆبایل', 'ژمارەتان', 'تەلەفۆن', 'مۆبایل', 'واتساپ', 'وەتساپ'],
    ar: ['رقم', 'الرقم', 'رقمكم', 'تلفون', 'واتساب', 'واتس'],
    en: ['phone', 'number', 'whatsapp'],
  },
  hours: {
    ckb: ['کاتی کار', 'دەوام', 'کەی دەکەنەوە', 'کراوەن', 'کەی دادەخەن'],
    ar: ['دوام', 'اوقات الدوام', 'متى تفتحون', 'مفتوح', 'الدوام'],
    en: ['hours', 'open'],
  },
  size: {
    ckb: ['قەبارە', 'سایز', 'ڕەنگ', 'ڕەنگی'],
    ar: ['قياس', 'مقاس', 'لون', 'الوان', 'حجم'],
    en: ['size', 'color', 'colour'],
  },
  order: {
    ckb: ['دەمەوێت', 'دەمەوێ', 'ئەمەوێت', 'داوای دەکەم', 'داواکردن', 'بۆم بنێرە', 'بۆم بنێرن', 'دەیکڕم', 'ئۆردەر'],
    ar: ['اريد', 'اطلب', 'طلب', 'احجز', 'حجز', 'اوردر'],
    en: ['order', 'buy', 'i want'],
  },
} as const

export const presetWords = (key: keyof typeof PRESET_WORDS): string[] => [...PRESET_WORDS[key].ckb, ...PRESET_WORDS[key].ar, ...PRESET_WORDS[key].en]

export const TOPIC_KINDS: readonly TopicKind[] = ['price', 'address', 'delivery', 'phone', 'hours', 'size', 'custom']

/** `t_` + 8 hex: a question's id, made here so its statistics follow it from one save to the next. */
export function newTopicId(): string {
  const bytes = new Uint8Array(4)
  crypto.getRandomValues(bytes)
  return `t_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

/** A question in the form: its recording and its pictures may still be on their way. */
export interface FormTopic extends Omit<TemplateTopic, 'images' | 'voice' | 'blocks'> {
  blocks: TopicBlock[]
  voice: FormVoiceFile | null
  voiceAr: FormVoiceFile | null
  images: FormImage[]
}

export const toFormTopic = (topic: TemplateTopic): FormTopic => ({
  ...topic,
  blocks: [...topic.blocks],
  voice: topic.voice ? formVoice(topic.voice.media, topic.voice.seconds) : null,
  voiceAr: topic.voice?.mediaAr ? formVoice(topic.voice.mediaAr, topic.voice.seconds) : null,
  images: topic.images.map(formImage),
})

/** A question's answer as the composer edits it: the same parts as a message's (text, voice, pictures), nothing else. */
export const topicComposer = (topic: FormTopic): ComposerState => ({
  blocks: topic.blocks,
  text: topic.message,
  textAr: topic.messageAr,
  headline: '',
  moreButton: '',
  voice: topic.voice,
  voiceAr: topic.voiceAr,
  images: topic.images,
  products: [],
})

/** The question with what the composer changed in its answer. */
export const withComposer = (topic: FormTopic, state: ComposerState): FormTopic => ({
  ...topic,
  blocks: state.blocks.filter((block): block is TopicBlock => block !== 'products'),
  message: state.text,
  messageAr: state.textAr,
  voice: state.voice,
  voiceAr: state.voiceAr,
  images: state.images,
})

/** A new question of a kind, with the app's words and a reply ready (the owner writes the message). */
export function newTopic(kind: TopicKind, w: ShopMessages): FormTopic {
  return {
    id: newTopicId(),
    kind,
    name: '',
    words: kind === 'custom' ? [] : presetWords(kind),
    replies: [w.defaultReply[kind]],
    repliesAr: [w.defaultReplyAr[kind]],
    blocks: ['text'],
    message: '',
    messageAr: '',
    voice: null,
    voiceAr: null,
    images: [],
  }
}

/** A new order form for a kind of shop: its questions and their ready answers. */
export function newOrderForm(category: OrderCategory, w: ShopMessages): OrderForm {
  return { on: true, category, words: presetWords('order'), product: '', price: '', fields: [...CATEGORY_FIELDS[category]], ...readyChoices(category, w.defaultChoices), cities: [...w.defaultCities] }
}

/** A question's name as the owner sees it. */
export const topicName = (topic: Pick<TemplateTopic, 'kind' | 'name'>, w: ShopMessages) => (topic.kind === 'custom' ? topic.name.trim() || w.topicKinds.custom : w.topicKinds[topic.kind])

// ------------------------------------------------------------------ checks (as the server's)

/** What is wrong with a question: its own fields, and (`answer`) its answer's parts. */
export type TopicErrors = Partial<Record<'name' | 'words' | 'reply', string>> & { answer?: ComposerErrors }
export interface ExtraErrors {
  topics: Record<string, TopicErrors>
  order: Partial<Record<'product' | 'words', string>>
}

/** The checks for the questions and the order form; with products in the message, the form needs no product of its own. */
export function checkExtras(topics: readonly FormTopic[], order: OrderForm | null, arabic: boolean, w: ShopMessages, c: ComposerMessages['errors'], hasProducts: boolean): ExtraErrors {
  const errors: ExtraErrors = { topics: {}, order: {} }
  for (const topic of topics) {
    const found: TopicErrors = {}
    if (topic.kind === 'custom' && !topic.name.trim()) found.name = w.errors.name
    if (!topic.words.some((word) => word.trim())) found.words = w.errors.words
    if (!topic.replies.some((reply) => reply.trim())) found.reply = w.errors.reply
    const answer = checkComposer(topicComposer(topic), arabic, c)
    if (hasComposerErrors(answer)) found.answer = answer
    if (Object.keys(found).length) errors.topics[topic.id] = found
  }
  if (order?.on) {
    if (!hasProducts && !order.product.trim()) errors.order.product = w.errors.product
    if (!order.words.some((word) => word.trim())) errors.order.words = w.errors.words
  }
  return errors
}

export const hasErrors = (errors: ExtraErrors) => Object.keys(errors.topics).length > 0 || Object.keys(errors.order).length > 0

/** The questions as they are kept: trimmed, the Arabic only when it is on, the answer's parts as the composer keeps them. */
export function cleanTopics(topics: readonly FormTopic[], arabic: boolean): TemplateTopic[] {
  return topics.map((topic) => {
    const answer = cleanComposer(topicComposer(topic), true, arabic)
    return {
      id: topic.id,
      kind: topic.kind,
      name: topic.kind === 'custom' ? topic.name.trim() : '',
      words: topic.words.map((word) => word.trim()).filter(Boolean),
      replies: topic.replies.map((reply) => reply.trim()).filter(Boolean),
      repliesAr: arabic ? topic.repliesAr.map((reply) => reply.trim()).filter(Boolean) : [],
      blocks: answer.blocks.filter((block): block is TopicBlock => block !== 'products'),
      message: answer.dmText,
      messageAr: answer.dmTextAr,
      voice: answer.voice,
      images: answer.images,
    }
  })
}

export function cleanOrder(order: OrderForm | null): OrderForm | null {
  if (!order) return null
  const list = (values: readonly string[]) => values.map((value) => value.trim()).filter(Boolean)
  const lists = Object.fromEntries(LISTS.map((name) => [name, list(order[name])])) as Pick<OrderForm, ChoiceList>
  return { ...order, product: order.product.trim(), price: order.price.trim(), words: list(order.words), ...lists, cities: list(order.cities) }
}

// ------------------------------------------------------------------ pieces

const textArea = (invalid: boolean, tall = false) => cx(inputClass(invalid), tall ? 'max-h-72 min-h-24' : 'max-h-60 min-h-control', 'resize-none py-field-y [field-sizing:content]')

/** One question: closed, its name and words; open, everything it sends. */
function TopicCard({
  topic,
  open,
  onToggle,
  onChange,
  onRemove,
  arabic,
  errors,
}: {
  topic: FormTopic
  open: boolean
  onToggle: () => void
  onChange: (update: (topic: FormTopic) => FormTopic) => void
  onRemove: () => void
  arabic: boolean
  errors?: TopicErrors
}) {
  const { lang } = useSettings()
  const w = shopText[lang]
  const c = composerText[lang]
  const name = topicName(topic, w)
  const panel = useId()
  const invalid = Boolean(errors && Object.keys(errors).length)
  const set = (patch: Partial<FormTopic>) => onChange((current) => ({ ...current, ...patch }))
  // Once a save has found a problem in the answer, its lines follow what the owner fixes.
  const answer = errors?.answer ? checkComposer(topicComposer(topic), arabic, c.errors) : NO_ERRORS
  return (
    <li data-qa="topic" data-kind={topic.kind} className={cx('overflow-hidden rounded-card border bg-surface shadow-card', invalid ? 'border-danger' : 'border-line')}>
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={onToggle} data-qa="topic-toggle" className="flex w-full items-center gap-3 p-3.5 text-start transition-colors duration-100 hover:bg-subtle">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-tint text-accent-text">
          <MessageCircleQuestion size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-label text-fg">{name}</span>
          <span className="block break-words text-caption text-fg-3">
            <bdi>{topic.words.slice(0, 3).join('، ') || w.errors.words}</bdi>
            {' · '}
            {topic.blocks.map((block) => c.blocks[block]).join(' + ')}
          </span>
        </span>
        <ChevronDown size={20} className={cx('shrink-0 text-icon transition-transform duration-150', open && 'rotate-180')} />
      </button>
      {open && (
        <div id={panel} className="flex flex-col gap-4 border-t border-line p-3.5 sm:p-4">
          {topic.kind === 'custom' && (
            <Field label={w.topicName} error={errors?.name}>
              {({ id, describedBy, invalid: bad }) => (
                <input
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={bad}
                  data-qa="topic-name"
                  value={topic.name}
                  maxLength={30}
                  placeholder={w.topicNamePlaceholder}
                  onChange={(event) => set({ name: event.target.value })}
                  className={cx(inputClass(bad), 'h-control')}
                />
              )}
            </Field>
          )}
          <WordsInput label={w.words} hint={w.wordsHint} value={topic.words} onChange={(words) => set({ words })} error={errors?.words} qa="topic-words" />
          <Field label={w.topicReply} error={errors?.reply}>
            {({ id, describedBy, invalid: bad }) => (
              <textarea
                id={id}
                aria-describedby={describedBy}
                aria-invalid={bad}
                data-qa="topic-reply"
                rows={2}
                maxLength={500}
                value={topic.replies[0] ?? ''}
                onChange={(event) => set({ replies: [event.target.value, ...topic.replies.slice(1)] })}
                className={textArea(bad)}
              />
            )}
          </Field>
          {arabic && (
            <Field label={w.topicReplyAr} hint={w.arabicEmpty}>
              {({ id, describedBy }) => (
                <textarea
                  id={id}
                  aria-describedby={describedBy}
                  dir="rtl"
                  lang="ar"
                  data-qa="topic-reply-ar"
                  rows={2}
                  maxLength={500}
                  value={topic.repliesAr[0] ?? ''}
                  onChange={(event) => set({ repliesAr: [event.target.value, ...topic.repliesAr.slice(1)] })}
                  className={textArea(false)}
                />
              )}
            </Field>
          )}
          <div>
            <p className="mb-2.5 text-label text-fg">{w.topicMessage}</p>
            <Composer
              mode="topic"
              state={topicComposer(topic)}
              onChange={(update) => onChange((current) => withComposer(current, update(topicComposer(current))))}
              arabic={arabic}
              paid
              order={null}
              errors={answer}
              text={{ label: w.topicMessage, placeholder: w.topicMessagePlaceholder[topic.kind], arabicLabel: w.topicMessageAr, arabicHint: w.arabicEmpty }}
            />
          </div>
          <button type="button" onClick={onRemove} data-qa="topic-remove" className={buttonClass('danger', 'self-start')}>
            {w.removeTopic(name)}
          </button>
        </div>
      )}
    </li>
  )
}

/** A section of the editor with its title, a short line under it and, on the side, a "paid plan" mark. */
export function ExtraSection({ title, hint, icon: Icon, qa, children }: { title: string; hint: string; icon: typeof ClipboardList; qa: string; children: ReactNode }) {
  const { lang } = useSettings()
  const id = useId()
  return (
    <section aria-labelledby={id} data-qa={qa} className="border-t border-line py-6">
      <div className="mb-4 flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-tint text-accent-text">
          <Icon size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 id={id} className="text-body text-fg">
              {title}
            </h2>
            <span className="inline-flex h-6 items-center rounded-mark bg-tint px-2.5 text-caption text-accent-text">{shopText[lang].paid}</span>
          </div>
          <p className="mt-1 text-label text-fg-3">{hint}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

/** Answers by question: the questions, one open at a time, and a way to add another kind. */
export function TopicsSection({
  topics,
  setTopics,
  arabic,
  errors,
  open,
  setOpen,
}: {
  topics: FormTopic[]
  setTopics: (update: (topics: FormTopic[]) => FormTopic[]) => void
  arabic: boolean
  errors: ExtraErrors['topics']
  open: string | null
  setOpen: (id: string | null) => void
}) {
  const { lang } = useSettings()
  const w = shopText[lang]
  const [picking, setPicking] = useState(false)
  const used = new Set(topics.map((topic) => topic.kind))
  const kinds = TOPIC_KINDS.filter((kind) => kind === 'custom' || !used.has(kind))
  const add = (kind: TopicKind) => {
    const topic = newTopic(kind, w)
    setTopics((list) => [...list, topic])
    setOpen(topic.id)
    setPicking(false)
  }
  return (
    <ExtraSection title={w.topicsTitle} hint={w.topicsHint} icon={MessageCircleQuestion} qa="topics-section">
      {topics.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2.5">
          {topics.map((topic) => (
            <TopicCard
              key={topic.id}
              topic={topic}
              open={open === topic.id}
              onToggle={() => setOpen(open === topic.id ? null : topic.id)}
              onChange={(update) => setTopics((list) => list.map((entry) => (entry.id === topic.id ? update(entry) : entry)))}
              onRemove={() => setTopics((list) => list.filter((entry) => entry.id !== topic.id))}
              arabic={arabic}
              errors={errors[topic.id]}
            />
          ))}
        </ul>
      )}
      {topics.length < TOPICS_MAX &&
        (picking ? (
          <div data-qa="topic-kinds" className="rounded-card border border-dashed border-line-strong p-3">
            <div className="flex flex-wrap gap-2">
              {kinds.map((kind) => (
                <button key={kind} type="button" onClick={() => add(kind)} data-qa="topic-kind" data-kind={kind} className={buttonClass('secondary', 'h-control')}>
                  {kind === 'custom' && <Plus size={18} className="text-icon" />}
                  {w.topicKinds[kind]}
                </button>
              ))}
              <button type="button" aria-label={w.close} onClick={() => setPicking(false)} className="inline-flex size-control items-center justify-center rounded-control hover:bg-subtle">
                <X size={18} className="text-icon" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setPicking(true)}
            data-qa="topic-add"
            className="-ms-2 inline-flex h-control items-center gap-2 rounded-control px-2 text-label text-accent-text transition-colors duration-100 hover:bg-tint"
          >
            <Plus size={18} className="text-icon" />
            {w.addTopic}
          </button>
        ))}
    </ExtraSection>
  )
}

/** The order form: on or off; when on, what is sold, the kind of shop, the questions and the choices offered as buttons. */
export function OrderSection({ order, setOrder, errors, hasProducts }: { order: OrderForm | null; setOrder: (order: OrderForm | null) => void; errors: ExtraErrors['order']; hasProducts: boolean }) {
  const { lang } = useSettings()
  const w = shopText[lang]
  const c = composerText[lang]
  const [showWords, setShowWords] = useState(false)
  // The kinds of shop open when the form is first turned on (its kind comes first), and on "change".
  const [picking, setPicking] = useState(false)
  const [moreQuestions, setMoreQuestions] = useState(false)
  const pickerId = useId()
  const on = Boolean(order?.on)
  const set = (patch: Partial<OrderForm>) => order && setOrder({ ...order, ...patch })
  const toggleField = (field: OrderField) =>
    order && set({ fields: order.fields.includes(field) ? order.fields.filter((entry) => entry !== field) : ORDER_FIELDS.filter((entry) => entry === field || order.fields.includes(entry)) })
  const pickCategory = (category: OrderCategory) => {
    if (!order) return
    // The kind's questions and ready answers; a list the owner wrote themselves stays.
    const before = readyChoices(order.category, w.defaultChoices)
    const after = readyChoices(category, w.defaultChoices)
    const lists = Object.fromEntries(LISTS.map((list) => [list, order[list].length > 0 && order[list].join('|') !== before[list].join('|') ? order[list] : after[list]])) as Pick<OrderForm, ChoiceList>
    set({ category, fields: [...CATEGORY_FIELDS[category]], ...lists })
    setPicking(false)
    setMoreQuestions(false)
  }
  // The kind's questions and the ones turned on; the others wait behind "more questions".
  const shown = order ? ORDER_FIELDS.filter((field) => moreQuestions || CATEGORY_FIELDS[order.category].includes(field) || order.fields.includes(field)) : []
  const hidden = order ? ORDER_FIELDS.filter((field) => !shown.includes(field)) : []
  return (
    <ExtraSection title={w.orderTitle} hint={w.orderHint} icon={ClipboardList} qa="order-section">
      <div className="flex items-center gap-3 rounded-card border border-line bg-surface p-3.5 shadow-row">
        <div className="min-w-0 flex-1">
          <p className="text-label text-fg">{w.orderOn}</p>
          <p className="text-caption text-fg-3">{w.orderOnHint}</p>
        </div>
        <Switch
          checked={on}
          onChange={() => {
            if (order) setOrder({ ...order, on: !order.on })
            else {
              setOrder(newOrderForm('clothing', w))
              setPicking(true)
            }
          }}
          label={w.orderOn}
          qa="order-switch"
        />
      </div>
      {on && order && (
        <div className="mt-5 flex flex-col gap-5">
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label={w.howTitle}>
            {w.howSteps.map((step, index) => (
              <li key={step} className="flex items-start gap-2 rounded-control bg-subtle p-2.5 text-caption text-fg-2">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-mark bg-accent text-caption text-on-accent tabular-nums">{index + 1}</span>
                <span className="min-w-0">{step}</span>
              </li>
            ))}
          </ol>
          <div data-qa="order-category-field">
            <p id={`${pickerId}-label`} className="mb-2 text-label text-fg">
              {w.category}
            </p>
            <div className="flex items-center gap-3 rounded-card border border-line bg-surface p-3 shadow-row">
              <span aria-hidden="true" className="inline-flex size-control shrink-0 items-center justify-center rounded-control bg-tint text-[22px] leading-none">
                {markOf(order.category)}
              </span>
              <span data-qa="order-category-current" data-category={order.category} className="min-w-0 flex-1 text-label text-fg">
                {w.categories[order.category]}
              </span>
              <button
                type="button"
                aria-expanded={picking}
                aria-controls={pickerId}
                onClick={() => setPicking((value) => !value)}
                data-qa="order-category-change"
                className="inline-flex h-control shrink-0 items-center gap-1.5 rounded-control px-3 text-label text-accent-text hover:bg-tint"
              >
                {w.changeCategory}
                <ChevronDown size={18} className={cx('text-icon transition-transform duration-150', picking && 'rotate-180')} />
              </button>
            </div>
            {picking && (
              <div id={pickerId} role="radiogroup" aria-labelledby={`${pickerId}-label`} data-qa="order-categories" className="mt-3 flex flex-wrap gap-2">
                {CATEGORIES.map(({ value, mark }) => {
                  const chosen = order.category === value
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={chosen}
                      onClick={() => pickCategory(value)}
                      data-qa="order-category"
                      data-category={value}
                      className={cx(
                        'inline-flex h-control items-center gap-2 rounded-control border px-4 text-label transition-colors duration-100',
                        chosen ? 'border-accent bg-tint text-accent-text' : 'border-line-strong text-fg hover:bg-subtle',
                      )}
                    >
                      <span aria-hidden="true" className="text-[18px] leading-none">
                        {mark}
                      </span>
                      {w.categories[value]}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          {hasProducts ? (
            // With products in the message each card is its own thing to order (its name, its price, its sizes).
            <p data-qa="order-products-note" className="rounded-control bg-subtle px-3.5 py-3 text-label text-fg-2">
              {c.products.orderNote}
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
              <Field label={w.product} error={errors.product}>
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    data-qa="order-product"
                    dir="auto"
                    value={order.product}
                    maxLength={80}
                    placeholder={w.productPlaceholder}
                    onChange={(event) => set({ product: event.target.value })}
                    className={cx(inputClass(invalid), 'h-control')}
                  />
                )}
              </Field>
              <Field label={`${w.price} (${w.optional})`}>
                {({ id, describedBy }) => (
                  <input
                    id={id}
                    aria-describedby={describedBy}
                    data-qa="order-price"
                    dir="auto"
                    value={order.price}
                    maxLength={40}
                    placeholder={w.pricePlaceholder}
                    onChange={(event) => set({ price: event.target.value })}
                    className={cx(inputClass(false), 'h-control')}
                  />
                )}
              </Field>
            </div>
          )}
          <fieldset>
            <legend className="text-label text-fg">{w.questions}</legend>
            <p className="mb-2 mt-0.5 text-caption text-fg-3">{w.questionsHint}</p>
            <div className="flex flex-wrap gap-2">
              {(['phone', 'city', 'address'] as const).map((field) => (
                <span key={field} className="inline-flex h-control items-center gap-1.5 rounded-control bg-subtle px-4 text-label text-fg-2">
                  <Lock size={14} className="text-icon" />
                  {w.fields[field]}
                </span>
              ))}
              {shown.map((field) => {
                const chosen = order.fields.includes(field)
                return (
                  <button
                    key={field}
                    type="button"
                    role="checkbox"
                    aria-checked={chosen}
                    onClick={() => toggleField(field)}
                    data-qa="order-field"
                    data-field={field}
                    className={cx(
                      'inline-flex h-control items-center rounded-control border px-4 text-label transition-colors duration-100',
                      chosen ? 'border-accent bg-tint text-accent-text' : 'border-line-strong text-fg-2 hover:bg-subtle',
                    )}
                  >
                    {w.fields[field]}
                  </button>
                )
              })}
              {hidden.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMoreQuestions(true)}
                  data-qa="order-more-fields"
                  className="inline-flex h-control items-center gap-1.5 rounded-control px-3 text-label text-accent-text hover:bg-tint"
                >
                  <Plus size={18} className="text-icon" />
                  {w.moreQuestions}
                </button>
              )}
            </div>
          </fieldset>
          {ORDER_FIELDS.filter((field) => isChoice(field) && order.fields.includes(field)).map((field) => {
            const list = CHOICE_LISTS[field as keyof typeof CHOICE_LISTS]
            return (
              <WordsInput
                key={list}
                label={w.lists[list]}
                hint={w.choicesHint}
                value={order[list]}
                onChange={(values) => set({ [list]: values })}
                max={CHOICES_MAX}
                maxLength={BUTTON_MAX}
                qa={`order-${list}`}
              />
            )
          })}
          <WordsInput label={w.cities} hint={w.choicesHint} value={order.cities} onChange={(cities) => set({ cities })} max={CHOICES_MAX} maxLength={BUTTON_MAX} qa="order-cities" />
          <div>
            <button type="button" aria-expanded={showWords || Boolean(errors.words)} onClick={() => setShowWords((value) => !value)} data-qa="order-words-toggle" className="-ms-2 inline-flex h-control items-center gap-2 rounded-control px-2 text-label text-accent-text hover:bg-tint">
              <ChevronDown size={18} className={cx('text-icon transition-transform duration-150', (showWords || errors.words) && 'rotate-180')} />
              {w.orderWords}
              <span className="text-fg-3 tabular-nums">({order.words.length})</span>
            </button>
            {(showWords || errors.words) && (
              <div className="mt-2">
                <WordsInput label={w.orderWords} hint={w.orderWordsHint} value={order.words} onChange={(words) => set({ words })} error={errors.words} qa="order-words" />
              </div>
            )}
          </div>
        </div>
      )}
    </ExtraSection>
  )
}

/** Arabic replies (Arabic comments get these; empty: the Kurdish ones). The Arabic private message is in the composer. */
export function ArabicFields({ replies, setReplies }: { replies: string[]; setReplies: (replies: string[]) => void }) {
  const { t, lang } = useSettings()
  const w = shopText[lang]
  const list = replies.length ? replies : ['']
  return (
    <div className="flex flex-col gap-4">
      <fieldset>
        <legend className="mb-2 text-label text-fg">{w.arabicReplies}</legend>
        <ol className="flex flex-col gap-2.5">
          {list.map((reply, index) => (
            <li key={index} className="relative">
              <textarea
                value={reply}
                rows={2}
                maxLength={500}
                dir="rtl"
                lang="ar"
                data-qa="reply-text-ar"
                aria-label={w.arabicReply(index + 1)}
                placeholder={w.arabicReply(index + 1)}
                onChange={(event) => setReplies(list.map((entry, at) => (at === index ? event.target.value : entry)))}
                className={cx(textArea(false), list.length > 1 && 'pe-12')}
              />
              {list.length > 1 && (
                <button
                  type="button"
                  aria-label={t.editor.removeReply(index + 1)}
                  onClick={() => setReplies(list.filter((_, at) => at !== index))}
                  className="absolute end-0.5 top-0.5 inline-flex size-control items-center justify-center rounded-control hover:bg-subtle"
                >
                  <X size={18} className="text-icon" />
                </button>
              )}
            </li>
          ))}
        </ol>
        {list.length < 10 && (
          <button type="button" onClick={() => setReplies([...list, ''])} data-qa="add-reply-ar" className="-ms-2 mt-2 inline-flex h-control items-center gap-2 rounded-control px-2 text-label text-accent-text hover:bg-tint">
            <Plus size={18} className="text-icon" />
            {t.editor.addReply}
          </button>
        )}
        <p className="text-caption text-fg-3">{w.arabicEmpty}</p>
      </fieldset>
    </div>
  )
}

/** For an account with no plan beyond the free one: what the plans add here, and the way to them. */
export function PaidLock() {
  const { lang } = useSettings()
  const w = shopText[lang]
  return (
    <div className="border-t border-line py-6">
      <PlanLock qa="paid-lock" title={w.lockedTitle} body={w.lockedBody} action={w.lockedAction} inset />
    </div>
  )
}
