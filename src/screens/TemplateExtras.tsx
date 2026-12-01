import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { ChevronDown, ImagePlus, Plus, X } from '../components/icons'
import { ClipboardList, Lock, MessageCircleQuestion } from '../components/shopIcons'
import { LoaderMark } from '../components/Loader'
import { Picture } from '../components/Picture'
import { PlanLock } from '../components/PlanLock'
import { buttonClass, Field, inputClass, Segmented, Switch } from '../components/ui'
import { CATEGORIES, CATEGORY_FIELDS, CHOICE_LISTS, isChoice, LISTS, markOf, ORDER_FIELDS, readyChoices } from '../data/orderForm'
import { keepTemplateImage, type ChoiceList, type OrderCategory, type OrderField, type OrderForm, type ReplySend, type TemplateImage, type TemplateTopic, type TopicKind } from '../data/store'
import type { Messages } from '../i18n'
import { shopText, type ShopMessages } from '../i18n/shop'
import { cx } from '../lib/cx'
import { IMAGE_FILE_MAX, prepareImage } from '../lib/images'

/*
 * The template editor's parts for paid plans: what a private message sends (text, pictures, or both), Arabic
 * replies, answers by question (a reply and a message for comments with the question's words), and the order
 * form (Messenger asks the buyer's details; the order shows under Orders). The server checks the same rules
 * (server/src/answers.ts); its suggested words are the same as these (a QA check compares them).
 */

/** Meta's limit for a quick reply's words; Instagram's for a message, in bytes (UTF-8). */
export const BUTTON_MAX = 20
export const MESSAGE_BYTES = 1000
export const messageBytes = (text: string) => new TextEncoder().encode(text.trim()).length
export const TOPICS_MAX = 10
const WORDS_MAX = 40
const WORD_MAX = 40
const CHOICES_MAX = 12
const TOPIC_IMAGES_MAX = 5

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

/** A picture in the form: kept (it has its id), or still being made ready and sent (`uploading`). */
export interface FormImage extends TemplateImage {
  key: string
  uploading: boolean
}

/** A question in the form: its pictures may still be on their way. */
export interface FormTopic extends Omit<TemplateTopic, 'images'> {
  images: FormImage[]
}

export const toFormTopic = (topic: TemplateTopic): FormTopic => ({ ...topic, images: topic.images.map((image) => ({ ...image, key: image.id, uploading: false })) })

/** A new question of a kind, with the app's words and a reply ready (the owner writes the message). */
export function newTopic(kind: TopicKind, w: ShopMessages): FormTopic {
  return {
    id: newTopicId(),
    kind,
    name: '',
    words: kind === 'custom' ? [] : presetWords(kind),
    replies: [w.defaultReply[kind]],
    repliesAr: [w.defaultReplyAr[kind]],
    send: 'text',
    message: '',
    messageAr: '',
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

export type TopicErrors = Partial<Record<'name' | 'words' | 'reply' | 'message' | 'messageAr' | 'replyAr' | 'images', string>>
export interface ExtraErrors {
  topics: Record<string, TopicErrors>
  order: Partial<Record<'product' | 'words', string>>
}

export function checkExtras(topics: readonly FormTopic[], order: OrderForm | null, arabic: boolean, w: ShopMessages, t: Messages): ExtraErrors {
  const errors: ExtraErrors = { topics: {}, order: {} }
  for (const topic of topics) {
    const found: TopicErrors = {}
    if (topic.kind === 'custom' && !topic.name.trim()) found.name = w.errors.name
    if (!topic.words.some((word) => word.trim())) found.words = w.errors.words
    if (!topic.replies.some((reply) => reply.trim())) found.reply = w.errors.reply
    if (topic.send !== 'images' && !topic.message.trim()) found.message = w.errors.message
    else if (topic.send !== 'images' && messageBytes(topic.message) > MESSAGE_BYTES) found.message = t.editor.errors.dmLong
    if (arabic && topic.send !== 'images' && messageBytes(topic.messageAr) > MESSAGE_BYTES) found.messageAr = t.editor.errors.dmLong
    if (topic.send !== 'text' && topic.images.length === 0) found.images = w.errors.images
    else if (topic.send !== 'text' && topic.images.some((image) => image.uploading)) found.images = t.editor.errors.uploading
    if (Object.keys(found).length) errors.topics[topic.id] = found
  }
  if (order?.on) {
    if (!order.product.trim()) errors.order.product = w.errors.product
    if (!order.words.some((word) => word.trim())) errors.order.words = w.errors.words
  }
  return errors
}

export const hasErrors = (errors: ExtraErrors) => Object.keys(errors.topics).length > 0 || Object.keys(errors.order).length > 0

/** The questions as they are kept: trimmed, the Arabic only when it is on, pictures only when they go. */
export function cleanTopics(topics: readonly FormTopic[], arabic: boolean): TemplateTopic[] {
  return topics.map((topic) => ({
    id: topic.id,
    kind: topic.kind,
    name: topic.kind === 'custom' ? topic.name.trim() : '',
    words: topic.words.map((word) => word.trim()).filter(Boolean),
    replies: topic.replies.map((reply) => reply.trim()).filter(Boolean),
    repliesAr: arabic ? topic.repliesAr.map((reply) => reply.trim()).filter(Boolean) : [],
    send: topic.send,
    message: topic.send === 'images' ? '' : topic.message.trim(),
    messageAr: arabic && topic.send !== 'images' ? topic.messageAr.trim() : '',
    images: topic.send === 'text' ? [] : topic.images.map(({ id, url }) => ({ id, url })),
  }))
}

export function cleanOrder(order: OrderForm | null): OrderForm | null {
  if (!order) return null
  const list = (values: readonly string[]) => values.map((value) => value.trim()).filter(Boolean)
  const lists = Object.fromEntries(LISTS.map((name) => [name, list(order[name])])) as Pick<OrderForm, ChoiceList>
  return { ...order, product: order.product.trim(), price: order.price.trim(), words: list(order.words), ...lists, cities: list(order.cities) }
}

// ------------------------------------------------------------------ pieces

/** What a private message sends: its text, its pictures, or both. */
export function SendChoice({ value, onChange, name, w }: { value: ReplySend; onChange: (value: ReplySend) => void; name: string; w: ShopMessages }) {
  return (
    <div data-qa="send-choice">
      <Segmented
        name={name}
        legend={w.sendLegend}
        value={value}
        onChange={onChange}
        options={[
          { value: 'text', label: w.send.text },
          { value: 'both', label: w.send.both },
          { value: 'images', label: w.send.images },
        ]}
      />
    </div>
  )
}

/** Words as chips: typed and added (Enter, a comma or the button), removed with their X. */
export function WordsInput({
  label,
  hint,
  value,
  onChange,
  error,
  max = WORDS_MAX,
  maxLength = WORD_MAX,
  qa,
}: {
  label: string
  hint?: string
  value: string[]
  onChange: (value: string[]) => void
  error?: string
  max?: number
  maxLength?: number
  qa: string
}) {
  const { lang } = useSettings()
  const w = shopText[lang]
  const [draft, setDraft] = useState('')
  const id = useId()
  const add = () => {
    const words = draft
      .split(/[,،\n]/)
      .map((word) => word.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
    if (!words.length) return
    const next = [...value]
    for (const word of words) if (!next.some((kept) => kept.toLowerCase() === word.toLowerCase()) && next.length < max) next.push([...word].slice(0, maxLength).join(''))
    onChange(next)
    setDraft('')
  }
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',' || event.key === '،') {
      event.preventDefault()
      add()
    } else if (event.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1))
  }
  return (
    <div data-qa={qa} className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label text-fg">
        {label}
      </label>
      <div className={cx('flex flex-wrap items-center gap-1.5 rounded-control border bg-surface p-1.5', error ? 'border-danger' : 'border-line-strong')}>
        {/* Each word is its own button: a tap takes it out (its X says so). */}
        {value.map((word, index) => (
          <button
            key={`${word}-${index}`}
            type="button"
            aria-label={w.removeWord(word)}
            onClick={() => onChange(value.filter((_, at) => at !== index))}
            data-qa="word"
            className="inline-flex h-11 max-w-full items-center gap-1.5 rounded-pill bg-tint ps-3.5 pe-2.5 text-label text-accent-text transition-colors duration-100 hover:bg-line"
          >
            <bdi className="min-w-0 break-words">{word}</bdi>
            <X size={16} className="shrink-0" />
          </button>
        ))}
        <span className="flex min-w-40 flex-1 items-center gap-1">
          <input
            id={id}
            value={draft}
            dir="auto"
            maxLength={maxLength}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKey}
            onBlur={add}
            placeholder={w.newWord}
            aria-invalid={Boolean(error)}
            disabled={value.length >= max}
            data-qa="word-input"
            className="h-11 min-w-0 flex-1 bg-transparent px-2 text-body text-fg outline-none placeholder:text-fg-3"
          />
          <button type="button" onClick={add} disabled={!draft.trim()} data-qa="word-add" className="inline-flex h-11 shrink-0 items-center rounded-control px-3 text-label text-accent-text hover:bg-tint disabled:opacity-45">
            {w.addWord}
          </button>
        </span>
      </div>
      {hint && <p className="text-caption text-fg-3">{hint}</p>}
      {error && (
        <p role="alert" className="text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

/** A question's pictures: added from the device (made ready and kept as the message's are), at most five. */
function TopicImages({ images, onChange, error }: { images: FormImage[]; onChange: (update: (images: FormImage[]) => FormImage[]) => void; error?: string }) {
  const { t } = useSettings()
  const fileRef = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const count = useRef(0)
  const onFiles = (files: FileList | null) => {
    if (!files?.length) return
    const room = TOPIC_IMAGES_MAX - images.length
    let failure: string | null = files.length > room ? t.editor.errors.tooMany(TOPIC_IMAGES_MAX) : null
    for (const file of Array.from(files).slice(0, Math.max(0, room))) {
      if (!file.type.startsWith('image/')) {
        failure = t.editor.errors.imageType
        continue
      }
      if (file.size > IMAGE_FILE_MAX) {
        failure = t.editor.errors.imageSize
        continue
      }
      const key = `topic-${Date.now().toString(36)}-${(count.current += 1)}`
      void prepareImage(file).then(
        async (prepared) => {
          onChange((list) => [...list, { key, id: '', url: prepared.dataUrl, uploading: true }])
          try {
            const kept = await keepTemplateImage(prepared)
            onChange((list) => list.map((image) => (image.key === key ? { key, id: kept.id, url: kept.url, uploading: false } : image)))
          } catch {
            onChange((list) => list.filter((image) => image.key !== key))
            setProblem(t.editor.errors.upload)
          }
        },
        () => setProblem(t.editor.errors.imageType),
      )
    }
    setProblem(failure)
    if (fileRef.current) fileRef.current.value = ''
  }
  return (
    <div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {images.map((image, index) => (
          <div key={image.key} data-qa="topic-image" data-state={image.uploading ? 'uploading' : 'kept'} className="relative aspect-square overflow-hidden rounded-control border border-line">
            <Picture src={image.url} lazy={false} className="size-full" />
            {image.uploading && (
              <span role="status" className="absolute inset-0 flex items-center justify-center bg-[#ffffffb3] dark:bg-[#101828b3]">
                <LoaderMark size={28} />
                <span className="sr-only">{t.editor.uploading}</span>
              </span>
            )}
            <button
              type="button"
              aria-label={t.editor.removeImage(index + 1)}
              onClick={() => onChange((list) => list.filter((entry) => entry.key !== image.key))}
              className="absolute end-0 top-0 inline-flex size-11 items-center justify-center"
            >
              <span className="inline-flex size-7 items-center justify-center rounded-pill bg-[#101828b3] text-white">
                <X size={16} />
              </span>
            </button>
          </div>
        ))}
        {images.length < TOPIC_IMAGES_MAX && (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            data-qa="topic-add-images"
            aria-invalid={Boolean(error)}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-control border border-dashed border-line-strong text-caption text-accent-text transition-colors duration-100 hover:border-accent hover:bg-tint"
          >
            <ImagePlus size={22} className="text-icon" />
            {t.editor.addImages}
          </button>
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" data-qa="topic-image-input" onChange={(event) => onFiles(event.target.files)} />
      {(error || problem) && (
        <p role="alert" className="mt-1.5 text-caption text-danger">
          {error ?? problem}
        </p>
      )}
    </div>
  )
}

const textArea = (invalid: boolean, tall = false) => cx(inputClass(invalid), tall ? 'max-h-72 min-h-24' : 'max-h-60 min-h-12', 'resize-none py-[11px] [field-sizing:content]')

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
  const { t, lang } = useSettings()
  const w = shopText[lang]
  const name = topicName(topic, w)
  const panel = useId()
  const invalid = Boolean(errors && Object.keys(errors).length)
  const set = (patch: Partial<FormTopic>) => onChange((current) => ({ ...current, ...patch }))
  return (
    <li data-qa="topic" data-kind={topic.kind} className={cx('overflow-hidden rounded-card border bg-surface shadow-card', invalid ? 'border-danger' : 'border-line')}>
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={onToggle} data-qa="topic-toggle" className="flex w-full items-center gap-3 p-3.5 text-start transition-colors duration-100 hover:bg-subtle">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-tint text-accent-text">
          <MessageCircleQuestion size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body text-fg">{name}</span>
          <span className="block break-words text-caption text-fg-3">
            <bdi>{topic.words.slice(0, 3).join('، ') || w.errors.words}</bdi>
            {' · '}
            {w.send[topic.send]}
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
                  className={cx(inputClass(bad), 'h-12')}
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
          <SendChoice name={`send-${topic.id}`} value={topic.send} onChange={(send) => set({ send })} w={w} />
          {topic.send !== 'images' && (
            <Field label={w.topicMessage} error={errors?.message}>
              {({ id, describedBy, invalid: bad }) => (
                <textarea
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={bad}
                  data-qa="topic-message"
                  rows={3}
                  maxLength={1000}
                  placeholder={w.topicMessagePlaceholder[topic.kind]}
                  value={topic.message}
                  onChange={(event) => set({ message: event.target.value })}
                  className={textArea(bad, true)}
                />
              )}
            </Field>
          )}
          {arabic && topic.send !== 'images' && (
            <Field label={w.topicMessageAr} hint={w.arabicEmpty} error={errors?.messageAr}>
              {({ id, describedBy, invalid: bad }) => (
                <textarea
                  id={id}
                  aria-describedby={describedBy}
                  aria-invalid={bad}
                  dir="rtl"
                  lang="ar"
                  data-qa="topic-message-ar"
                  rows={3}
                  maxLength={1000}
                  value={topic.messageAr}
                  onChange={(event) => set({ messageAr: event.target.value })}
                  className={textArea(bad, true)}
                />
              )}
            </Field>
          )}
          {topic.send !== 'text' && (
            <div>
              <p className="mb-1.5 text-label text-fg">{t.editor.images}</p>
              <TopicImages images={topic.images} onChange={(update) => onChange((current) => ({ ...current, images: update(current.images) }))} error={errors?.images} />
              {topic.send === 'images' && <p className="mt-2 text-caption text-fg-3">{w.imagesOnlyNote}</p>}
            </div>
          )}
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
            <h2 id={id} className="text-title-sm text-fg">
              {title}
            </h2>
            <span className="inline-flex h-6 items-center rounded-pill bg-tint px-2.5 text-caption text-accent-text">{shopText[lang].paid}</span>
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
                <button key={kind} type="button" onClick={() => add(kind)} data-qa="topic-kind" data-kind={kind} className={buttonClass('secondary', 'h-11')}>
                  {kind === 'custom' && <Plus size={18} className="text-icon" />}
                  {w.topicKinds[kind]}
                </button>
              ))}
              <button type="button" aria-label={w.close} onClick={() => setPicking(false)} className="inline-flex size-11 items-center justify-center rounded-control hover:bg-subtle">
                <X size={18} className="text-icon" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setPicking(true)}
            data-qa="topic-add"
            className="-ms-2 inline-flex h-11 items-center gap-2 rounded-control px-2 text-label text-accent-text transition-colors duration-100 hover:bg-tint"
          >
            <Plus size={18} className="text-icon" />
            {w.addTopic}
          </button>
        ))}
    </ExtraSection>
  )
}

/** The order form: on or off; when on, what is sold, the kind of shop, the questions and the choices offered as buttons. */
export function OrderSection({ order, setOrder, errors }: { order: OrderForm | null; setOrder: (order: OrderForm | null) => void; errors: ExtraErrors['order'] }) {
  const { lang } = useSettings()
  const w = shopText[lang]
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
      <div className="flex items-center gap-3 rounded-card border border-line bg-surface p-3.5">
        <div className="min-w-0 flex-1">
          <p className="text-body text-fg">{w.orderOn}</p>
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
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-pill bg-accent text-caption text-on-accent tabular-nums">{index + 1}</span>
                <span className="min-w-0">{step}</span>
              </li>
            ))}
          </ol>
          <div data-qa="order-category-field">
            <p id={`${pickerId}-label`} className="mb-2 text-label text-fg">
              {w.category}
            </p>
            <div className="flex items-center gap-3 rounded-card border border-line bg-surface p-3">
              <span aria-hidden="true" className="inline-flex size-11 shrink-0 items-center justify-center rounded-control bg-tint text-[22px] leading-none">
                {markOf(order.category)}
              </span>
              <span data-qa="order-category-current" data-category={order.category} className="min-w-0 flex-1 text-body text-fg">
                {w.categories[order.category]}
              </span>
              <button
                type="button"
                aria-expanded={picking}
                aria-controls={pickerId}
                onClick={() => setPicking((value) => !value)}
                data-qa="order-category-change"
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-control px-3 text-label text-accent-text hover:bg-tint"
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
                        'inline-flex h-11 items-center gap-2 rounded-pill border px-4 text-label transition-colors duration-100',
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
                  className={cx(inputClass(invalid), 'h-12')}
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
                  className={cx(inputClass(false), 'h-12')}
                />
              )}
            </Field>
          </div>
          <fieldset>
            <legend className="text-label text-fg">{w.questions}</legend>
            <p className="mb-2 mt-0.5 text-caption text-fg-3">{w.questionsHint}</p>
            <div className="flex flex-wrap gap-2">
              {(['phone', 'city', 'address'] as const).map((field) => (
                <span key={field} className="inline-flex h-11 items-center gap-1.5 rounded-pill bg-subtle px-4 text-label text-fg-2">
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
                      'inline-flex h-11 items-center rounded-pill border px-4 text-label transition-colors duration-100',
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
                  className="inline-flex h-11 items-center gap-1.5 rounded-pill px-3 text-label text-accent-text hover:bg-tint"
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
            <button type="button" aria-expanded={showWords || Boolean(errors.words)} onClick={() => setShowWords((value) => !value)} data-qa="order-words-toggle" className="-ms-2 inline-flex h-11 items-center gap-2 rounded-control px-2 text-label text-accent-text hover:bg-tint">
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

/** Arabic replies and the Arabic private message (Arabic comments get these; empty: the Kurdish ones). */
export function ArabicFields({
  replies,
  setReplies,
  dm,
  dmTextAr,
  setDmTextAr,
  dmError,
}: {
  replies: string[]
  setReplies: (replies: string[]) => void
  dm: boolean
  dmTextAr: string
  setDmTextAr: (text: string) => void
  dmError?: string
}) {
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
                  className="absolute end-0.5 top-0.5 inline-flex size-11 items-center justify-center rounded-control hover:bg-subtle"
                >
                  <X size={18} className="text-icon" />
                </button>
              )}
            </li>
          ))}
        </ol>
        {list.length < 10 && (
          <button type="button" onClick={() => setReplies([...list, ''])} data-qa="add-reply-ar" className="-ms-2 mt-2 inline-flex h-11 items-center gap-2 rounded-control px-2 text-label text-accent-text hover:bg-tint">
            <Plus size={18} className="text-icon" />
            {t.editor.addReply}
          </button>
        )}
        <p className="text-caption text-fg-3">{w.arabicEmpty}</p>
      </fieldset>
      {dm && (
        <Field label={w.arabicDm} hint={w.arabicEmpty} error={dmError}>
          {({ id, describedBy, invalid }) => (
            <textarea
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              dir="rtl"
              lang="ar"
              data-qa="dm-text-ar"
              rows={3}
              maxLength={1000}
              value={dmTextAr}
              onChange={(event) => setDmTextAr(event.target.value)}
              className={textArea(invalid, true)}
            />
          )}
        </Field>
      )}
    </div>
  )
}

/** For an account with no plan beyond the free one: what the plans add here, and the way to them. */
export function PaidLock() {
  const { lang } = useSettings()
  const w = shopText[lang]
  return (
    <div className="border-t border-line py-6">
      <PlanLock qa="paid-lock" icon={Lock} title={w.lockedTitle} body={w.lockedBody} points={w.lockedPoints} action={w.lockedAction} inset />
    </div>
  )
}
