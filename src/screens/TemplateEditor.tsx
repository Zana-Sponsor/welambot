import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { Check, ChevronDown, Languages, Plus, Send, X, type IconComponent } from '../components/icons'
import { buttonClass, Field, inputClass, Switch } from '../components/ui'
import { hasActivePaidPlan, saveTemplate, useApp, type OrderForm, type ReplyBlock, type Template } from '../data/store'
import { composerText } from '../i18n/composer'
import { shopText } from '../i18n/shop'
import { cx } from '../lib/cx'
import { useMediaQuery } from '../lib/hooks'
import { checkComposer, cleanComposer, composerOf, hasComposerErrors, IMAGES_MAX, MESSAGE_BYTES, messageBytes, NO_ERRORS, type ComposerState } from './compose'
import { Composer } from './Composer'
import { PictureGrid } from './PictureGrid'
import { ReplyPreview } from './ReplyPreview'
import { ArabicFields, checkExtras, cleanOrder, cleanTopics, type ExtraErrors, type FormTopic, hasErrors, OrderSection, PaidLock, toFormTopic, TopicsSection } from './TemplateExtras'

export const MAX_REPLIES = 10
/** A template's name: as long as the server takes; one made from a reply is cut shorter, at a word's end. */
const NAME_MAX = 60
const AUTO_NAME_MAX = 40

type ErrorKey = 'reply'
const NO_EXTRA_ERRORS: ExtraErrors = { topics: {}, order: {} }

/*
 * What this device last chose in the editor: whether "More options" and the preview are open, and whether the
 * private message is made with the builder (its parts in order) instead of the two plain rows. A new template
 * opens the way the last one was left; nothing is kept when the browser has no storage.
 */
const EDITOR_KEY = 'welambot.editor'
interface EditorChoice {
  more: boolean
  builder: boolean
  preview: boolean
}
function editorChoice(): EditorChoice {
  try {
    const data: unknown = JSON.parse(window.localStorage.getItem(EDITOR_KEY) ?? 'null')
    const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
    return { more: record.more === true, builder: record.builder === true, preview: record.preview === true }
  } catch {
    return { more: false, builder: false, preview: false }
  }
}
function keepEditorChoice(choice: Partial<EditorChoice>) {
  try {
    window.localStorage.setItem(EDITOR_KEY, JSON.stringify({ ...editorChoice(), ...choice }))
  } catch {
    // Private mode or full storage: the choice still applies to this form.
  }
}

/** A name for a template that was given none: the opening words of its first reply. */
export function nameFromReply(reply: string): string {
  const words = reply.trim().replace(/\s+/g, ' ')
  const letters = Array.from(words)
  if (letters.length <= AUTO_NAME_MAX) return words
  const cut = letters.slice(0, AUTO_NAME_MAX).join('')
  const space = cut.lastIndexOf(' ')
  return `${(space > AUTO_NAME_MAX / 2 ? cut.slice(0, space) : cut).trim()}…`
}

/** The parts of a message the two plain fields cannot hold: they belong to the builder. */
const needsBuilder = (state: ComposerState, template: Template | undefined): boolean =>
  state.blocks.some((block) => block === 'voice' || block === 'products') || Boolean(template?.headline || template?.moreButton)

/** The blocks the two plain rows stand for: the words when "send a private message" is ticked, the pictures when "send a picture" is. */
const plainBlocks = (message: boolean, picture: boolean): ReplyBlock[] => [...(message ? (['text'] as const) : []), ...(picture ? (['images'] as const) : [])]

/**
 * A soft option card of the form, one shape for every option: the light fill on the white sheet, a hairline,
 * 8px corners and a soft line of shadow under it, so the form reads as a short, calm list of cards.
 */
const ROW = 'rounded-control border border-line bg-subtle shadow-row transition-colors duration-100 hover:border-line-strong'

/**
 * One thing a template can do, as a soft card with a tick box: the whole card is the box's label, so a tap
 * anywhere on it ticks it. Ticked, what it needs (a text, pictures) opens under its words, inside the card.
 */
function CheckRow({ qa, label, checked, onChange, children }: { qa: string; label: string; checked: boolean; onChange: () => void; children?: ReactNode }) {
  return (
    <div className={ROW}>
      {/* 50px and the card's two hairlines: every option card is 52px tall. */}
      <label data-qa={qa} data-checked={checked ? 'true' : 'false'} className="flex min-h-12.5 cursor-pointer items-center gap-3 px-4 py-2.5">
        <input type="checkbox" checked={checked} onChange={onChange} className="peer sr-only" />
        <span
          aria-hidden="true"
          className={cx(
            'inline-flex size-5 shrink-0 items-center justify-center rounded-mark border transition-colors duration-150',
            'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent',
            checked ? 'border-accent bg-accent' : 'border-line-strong bg-surface',
          )}
        >
          {checked && <Check size={14} className="text-on-accent" />}
        </span>
        <span className="min-w-0 flex-1 text-label text-fg">{label}</span>
      </label>
      {checked && children && <div className="px-4 pb-4">{children}</div>}
    </div>
  )
}

/** A soft card that opens: its words and an arrow; open, what it holds shows under it on the form's own surface. */
function OpenRow({ qa, toggleQa, label, open, onToggle, flush = false, children }: { qa: string; toggleQa: string; label: string; open: boolean; onToggle: () => void; flush?: boolean; children: ReactNode }) {
  const id = useId()
  return (
    <div data-qa={qa} data-open={open ? 'true' : 'false'} className={ROW}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} data-qa={toggleQa} className="flex min-h-12.5 w-full items-center gap-3 rounded-control px-4 py-2.5 text-start">
        <span className="min-w-0 flex-1 text-label text-fg">{label}</span>
        <ChevronDown size={18} className={cx('shrink-0 text-icon transition-transform duration-150', open && 'rotate-180')} />
      </button>
      {open && (
        <div id={id} className={cx('rounded-b-control border-t border-line bg-surface', flush ? 'overflow-hidden' : 'p-4')}>
          {children}
        </div>
      )}
    </div>
  )
}

/**
 * The private message as the builder makes it, as one of the form's option cards: its title and switch, then its
 * parts (More options turns the builder on).
 */
function Block({ title, hint, aside, qa, children }: { title: string; hint?: string; aside?: ReactNode; qa: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} data-qa={qa} className="rounded-control border border-line bg-subtle p-4 shadow-row">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={id} className="text-label text-fg">
            {title}
          </h3>
          {hint && <p className="text-caption text-fg-3">{hint}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** A titled part of "More options". Parts are separated by a line, not boxed, so they read as one list. */
function FormSection({ title, hint, aside, children }: { title: string; hint?: string; aside?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="border-b border-line py-5 first:pt-0 last:border-b-0 last:pb-0">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={id} className="text-label text-fg">
            {title}
          </h3>
          {hint && <p className="mt-0.5 text-caption text-fg-3">{hint}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** One extra that goes with the reply: what it does and its switch. Its settings open below when on. */
function OptionRow({
  icon: Icon,
  title,
  hint,
  checked,
  onChange,
  disabled,
  qa,
  children,
}: {
  icon: IconComponent
  title: string
  hint: string
  checked: boolean
  onChange: () => void
  disabled?: boolean
  qa: string
  children?: ReactNode
}) {
  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <Icon size={18} className="shrink-0 text-icon" />
        <div className="min-w-0 flex-1">
          <p className="text-label text-fg">{title}</p>
          <p className="text-caption text-fg-3">{hint}</p>
        </div>
        <Switch checked={checked} onChange={onChange} label={title} disabled={disabled} qa={qa} />
      </div>
      {checked && children && <div className="mt-3 ps-[30px]">{children}</div>}
    </li>
  )
}

export interface EditorProps {
  initial?: Template
  onSaved: (template: Template) => void
  onCancel: () => void
  /**
   * Where the form lives: the full-screen sheet that opens from Templates (on a large screen the preview stands
   * beside the form), or a post's reply panel. Either way the form scrolls inside, and Save and Back are the
   * sheet's or panel's foot.
   */
  layout: 'sheet' | 'panel'
}

/**
 * A template, as one short, soft form: the reply under the comment, then a row to tick for each thing it can do
 * besides (tag the commenter, several wordings of the reply so each one differs, a private message, a picture);
 * a ticked row opens what it needs, inside the row. That is all a template needs, and the form ends with Save
 * and Back. Two more rows open on request: "More options" (the template's name, which is otherwise taken from
 * its first reply, Arabic replies, the message builder with voice, products and the order of the message's
 * parts: Composer.tsx, and, on a paid plan, answers by question and the order form: TemplateExtras.tsx) and the
 * live preview of what the customer gets (on a wide screen it stands beside the form instead). A template that
 * already uses the builder's parts opens with it.
 */
export function TemplateEditor({ initial, onSaved, onCancel, layout }: EditorProps) {
  const { t, lang } = useSettings()
  const app = useApp()
  const w = shopText[lang]
  const c = composerText[lang]
  const s = t.editor.simple
  // The paid plans' parts: open to an account with a running paid plan on one of its pages.
  const paid = app.pages.some(hasActivePaidPlan)
  const [name, setName] = useState(initial?.name ?? '')
  const [replies, setReplies] = useState<string[]>(initial?.replies.length ? initial.replies : [''])
  const [tag, setTag] = useState(initial?.tag ?? true)
  const [dm, setDm] = useState(initial?.dm ?? false)
  /** The private message: its parts in order, and what each holds (a part taken out keeps what it held). */
  const [message, setMessage] = useState<ComposerState>(() => composerOf(initial))
  const [repliesAr, setRepliesAr] = useState<string[]>(initial?.repliesAr ?? [])
  const [topics, setTopics] = useState<FormTopic[]>(() => (initial?.topics ?? []).map(toFormTopic))
  const [order, setOrder] = useState<OrderForm | null>(initial?.order ?? null)
  // Arabic is on when the template has some.
  const [arabic, setArabic] = useState(() => Boolean(initial?.repliesAr?.length || initial?.dmTextAr || initial?.voice?.mediaAr || initial?.products.some((product) => product.nameAr || product.lineAr) || initial?.topics?.some((topic) => topic.repliesAr.length || topic.messageAr || topic.voice?.mediaAr)))
  // The builder: for a message with a voice or products (it cannot be written in the plain fields), or when
  // this device last used it. "More options": open when the template uses something that is in there.
  const [builder, setBuilder] = useState(() => needsBuilder(composerOf(initial), initial) || editorChoice().builder)
  const [more, setMore] = useState(() => builder || editorChoice().more || Boolean(initial && (initial.repliesAr?.length || initial.topics?.length || initial.order?.on)))
  // The two plain rows: ticked when the template sends that part (a new template sends neither yet).
  const [wantMessage, setWantMessage] = useState(() => Boolean(initial?.dm) && composerOf(initial).text.trim().length > 0)
  const [wantPicture, setWantPicture] = useState(() => Boolean(initial?.dm) && composerOf(initial).images.length > 0)
  // The preview: beside the form where there is room for it (the sheet on a large screen); otherwise a card that
  // opens, as this device left it.
  const sheet = layout === 'sheet'
  const beside = useMediaQuery('(min-width: 1280px)') && sheet
  const [preview, setPreview] = useState(() => editorChoice().preview)
  const [openTopic, setOpenTopic] = useState<string | null>(null)
  const [openProduct, setOpenProduct] = useState<string | null>(null)
  const [extraErrors, setExtraErrors] = useState<ExtraErrors>(NO_EXTRA_ERRORS)
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({})
  /** A save was tried: from then on the message's problems follow what the owner fixes. */
  const [tried, setTried] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const replyRefs = useRef<(HTMLTextAreaElement | null)[]>([])
  /** The other wordings, kept while "several replies" is unticked, so ticking it again brings them back. */
  const sparedReplies = useRef<string[]>([])
  const replyId = useId()

  // What is sent: with the builder, the message as built and its switch; with the plain rows, the words and
  // the pictures of the rows that are ticked (neither ticked: no private message).
  const sent: ComposerState = builder ? message : { ...message, blocks: plainBlocks(wantMessage, wantPicture) }
  const sends = builder ? dm : sent.blocks.length > 0
  const messageErrors = sends && tried ? checkComposer(sent, arabic, c.errors) : NO_ERRORS
  // With products in the message, the order form takes each card's own product and price.
  const hasProducts = sends && sent.blocks.includes('products') && sent.products.length > 0
  const locked = builder && needsBuilder(message, undefined)

  const validate = (): Partial<Record<ErrorKey, string>> => {
    const next: Partial<Record<ErrorKey, string>> = {}
    if (!replies.some((r) => r.trim())) next.reply = t.editor.errors.reply
    return next
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found = validate()
    const asked = sends ? checkComposer(sent, arabic, c.errors) : NO_ERRORS
    const extra = checkExtras(topics, order, arabic, w, c.errors, hasProducts)
    setErrors(found)
    setExtraErrors(extra)
    setTried(true)
    if (Object.keys(found).length > 0 || hasComposerErrors(asked) || hasErrors(extra)) {
      // A product or a question with a problem opens, so its field can take the focus.
      const brokenProduct = sent.products.find((product) => asked.product[product.id])?.id ?? null
      if (brokenProduct && Object.keys(found).length === 0) setOpenProduct(brokenProduct)
      const broken = Object.keys(found).length > 0 || hasComposerErrors(asked) ? null : (topics.find((topic) => extra.topics[topic.id])?.id ?? null)
      if (broken) setOpenTopic(broken)
      // A problem in "More options" (a question, the order form) is shown, not left behind its closed row.
      if (hasErrors(extra)) setMore(true)
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    const kept = cleanComposer(sent, sends, arabic)
    const texts = replies.map((r) => r.trim()).filter(Boolean)
    const saved = saveTemplate({
      id: initial?.id,
      name: name.trim() || nameFromReply(texts[0] ?? ''),
      replies: texts,
      repliesAr: arabic ? repliesAr.map((r) => r.trim()).filter(Boolean) : [],
      tag,
      ...kept,
      topics: cleanTopics(topics, arabic),
      order: cleanOrder(order),
    })
    onSaved(saved)
  }

  const clearError = (key: ErrorKey) => setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e))
  const setReply = (index: number, value: string) => {
    setReplies((list) => list.map((r, i) => (i === index ? value : r)))
    if (value.trim()) clearError('reply')
  }
  const addReply = () => {
    if (replies.length >= MAX_REPLIES) return
    setReplies((list) => [...list, ''])
    requestAnimationFrame(() => replyRefs.current[replies.length]?.focus())
  }
  const removeReply = (index: number) => setReplies((list) => (list.length > 1 ? list.filter((_, i) => i !== index) : list))
  /** Several wordings or one: unticked, the others are put aside (not lost); ticked, they come back, or one empty box does. */
  const toggleSeveral = () => {
    if (replies.length > 1) {
      sparedReplies.current = replies.slice(1)
      setReplies((list) => list.slice(0, 1))
      return
    }
    const back = sparedReplies.current
    sparedReplies.current = []
    setReplies((list) => [list[0] ?? '', ...(back.length > 0 ? back : [''])])
    if (back.length === 0) requestAnimationFrame(() => replyRefs.current[1]?.focus())
  }

  const toggleMore = () => {
    keepEditorChoice({ more: !more })
    setMore(!more)
  }
  const togglePreview = () => {
    keepEditorChoice({ preview: !preview })
    setPreview(!preview)
  }
  const toggleBuilder = () => {
    if (locked) return
    if (!builder) {
      // The builder starts from what the plain rows hold; with neither ticked, from a text, ready to write.
      const blocks = plainBlocks(wantMessage, wantPicture)
      setMessage((current) => ({ ...current, blocks: blocks.length > 0 ? blocks : ['text'] }))
      setDm(blocks.length > 0)
    } else {
      // Back to the plain rows: each is ticked when the built message sends that part.
      setWantMessage(dm && message.blocks.includes('text') && message.text.trim().length > 0)
      setWantPicture(dm && message.blocks.includes('images') && message.images.length > 0)
    }
    keepEditorChoice({ builder: !builder })
    setBuilder(!builder)
  }

  const filledReplies = replies.filter((r) => r.trim()).length
  const firstReply = replies.find((r) => r.trim()) ?? ''
  const bytes = messageBytes(message.text)
  const textArea = (invalid: boolean, tall = false) => cx(inputClass(invalid), tall ? 'max-h-72 min-h-16' : 'max-h-60 min-h-control', 'resize-none py-field-y [field-sizing:content]')
  const replyMissing = Boolean(errors.reply) && !(replies[0] ?? '').trim()

  const actions = (
    <>
      <button type="submit" data-qa="template-save" className={buttonClass('primary', 'w-full sm:w-auto sm:min-w-36')}>
        {t.common.save}
      </button>
      <button type="button" onClick={onCancel} className={buttonClass('secondary', 'w-full sm:w-auto')}>
        {t.common.cancel}
      </button>
    </>
  )

  return (
    <form ref={formRef} onSubmit={submit} noValidate data-qa="template-form" data-builder={builder ? 'true' : 'false'} className="flex min-h-0 flex-1 flex-col">
      {/* The form scrolls inside its sheet or panel, on the sheet's white; Save and Back stay at its foot. */}
      <div data-qa="template-body" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className={cx('p-4', sheet && 'sm:p-6', beside && 'grid grid-cols-[minmax(0,1fr)_340px] items-start gap-8')}>
          <div data-qa="template-fields" className="flex min-w-0 flex-col gap-4">
            {/* The one thing every template has: the reply under the comment. */}
            <div data-qa="reply-field">
              <label htmlFor={replyId} className="mb-1.5 block text-label text-fg">
                {s.replyTitle}
              </label>
              <textarea
                id={replyId}
                ref={(el) => {
                  replyRefs.current[0] = el
                }}
                value={replies[0] ?? ''}
                rows={2}
                maxLength={500}
                data-qa="reply-text"
                aria-invalid={replyMissing}
                aria-describedby={errors.reply ? `${replyId}-error` : undefined}
                placeholder={s.replyPlaceholder}
                onChange={(e) => setReply(0, e.target.value)}
                className={textArea(replyMissing, true)}
              />
              {errors.reply && (
                <p id={`${replyId}-error`} role="alert" className="mt-1.5 text-caption text-danger">
                  {errors.reply}
                </p>
              )}
            </div>

            <CheckRow qa="tag-switch" label={t.editor.tag} checked={tag} onChange={() => setTag((v) => !v)} />

            {/* More wordings of the same reply: each comment gets one of them, so no two replies in a row match. */}
            <CheckRow qa="several-switch" label={s.several} checked={replies.length > 1} onChange={toggleSeveral}>
              <ol className="flex flex-col gap-2">
                {replies.slice(1).map((reply, offset) => {
                  const index = offset + 1
                  return (
                    // Each wording the row's full width, its X inside, at the end.
                    <li key={index} className="relative">
                      <textarea
                        ref={(el) => {
                          replyRefs.current[index] = el
                        }}
                        value={reply}
                        rows={2}
                        maxLength={500}
                        data-qa="reply-text"
                        aria-label={t.editor.replyPlaceholder(index + 1)}
                        placeholder={t.editor.replyPlaceholder(index + 1)}
                        onChange={(e) => setReply(index, e.target.value)}
                        className={cx(textArea(false), 'pe-11')}
                      />
                      <button
                        type="button"
                        aria-label={t.editor.removeReply(index + 1)}
                        onClick={() => removeReply(index)}
                        data-qa="remove-reply"
                        className="absolute end-0 top-0 inline-flex size-control items-center justify-center rounded-control transition-colors duration-100 hover:bg-subtle"
                      >
                        <X size={16} className="text-icon" />
                      </button>
                    </li>
                  )
                })}
              </ol>
              <div className="mt-1 flex items-center gap-3">
                <button
                  type="button"
                  onClick={addReply}
                  disabled={replies.length >= MAX_REPLIES}
                  data-qa="add-reply"
                  className="-ms-2 inline-flex h-control items-center gap-1.5 rounded-control px-2 text-label text-accent-text transition-colors duration-100 hover:bg-tint disabled:pointer-events-none disabled:opacity-45"
                >
                  <Plus size={16} className="text-icon" />
                  {t.editor.addReply}
                </button>
                <span className="ms-auto shrink-0 text-caption text-fg-3 tabular-nums">{t.editor.count(filledReplies, MAX_REPLIES)}</span>
              </div>
              <p className="text-caption text-fg-3">{s.repliesWhy}</p>
            </CheckRow>

            {builder ? (
              <Block
                qa="step-message"
                title={s.messageTitle}
                hint={c.hint}
                aside={
                  <Switch
                    checked={dm}
                    onChange={() => {
                      // Turned on with nothing in the message yet: it starts as a text, ready to write.
                      if (!dm && message.blocks.length === 0) setMessage((current) => ({ ...current, blocks: ['text'] }))
                      setDm((value) => !value)
                    }}
                    label={t.editor.dm}
                    qa="dm-switch"
                  />
                }
              >
                {dm ? (
                  <Composer mode="message" state={message} onChange={(update) => setMessage(update)} arabic={arabic} paid={paid} order={order} errors={messageErrors} openProduct={openProduct} setOpenProduct={setOpenProduct} />
                ) : (
                  <p className="text-label text-fg-3">{t.editor.dmHint}</p>
                )}
              </Block>
            ) : (
              <>
                <CheckRow qa="message-switch" label={t.editor.dm} checked={wantMessage} onChange={() => setWantMessage((v) => !v)}>
                  <Field label={t.editor.dm} hideLabel error={messageErrors.text} hint={bytes > MESSAGE_BYTES * 0.9 && !messageErrors.text ? t.editor.dmNearLimit : undefined}>
                    {({ id, describedBy, invalid }) => (
                      <textarea
                        id={id}
                        aria-describedby={describedBy}
                        aria-invalid={invalid}
                        value={message.text}
                        rows={3}
                        data-qa="message-text"
                        placeholder={s.messagePlaceholder}
                        onChange={(e) => setMessage((current) => ({ ...current, text: e.target.value }))}
                        className={textArea(invalid, true)}
                      />
                    )}
                  </Field>
                </CheckRow>
                <CheckRow qa="picture-switch" label={s.picture} checked={wantPicture} onChange={() => setWantPicture((v) => !v)}>
                  <PictureGrid scope="message" images={message.images} onChange={(update) => setMessage((current) => ({ ...current, images: update(current.images) }))} max={IMAGES_MAX} error={messageErrors.images} />
                </CheckRow>
              </>
            )}

            {/* Everything a template can do besides: closed until asked for. */}
            <OpenRow qa="more-options" toggleQa="more-toggle" label={s.more} open={more} onToggle={toggleMore}>
              <FormSection title={t.editor.name} hint={s.nameHint}>
                <Field label={t.editor.name} hideLabel>
                  {({ id, describedBy, invalid }) => (
                    <input
                      id={id}
                      aria-describedby={describedBy}
                      aria-invalid={invalid}
                      data-qa="template-name"
                      value={name}
                      maxLength={NAME_MAX}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={nameFromReply(firstReply) || t.editor.namePlaceholder}
                      className={cx(inputClass(invalid), 'h-control')}
                    />
                  )}
                </Field>
              </FormSection>

              <FormSection title={t.editor.optionsTitle}>
                <ul className="-my-3 divide-y divide-line">
                  {/* The message made of parts in order: a voice, product cards, a headline (the paid plans' parts
                      show what a plan adds). On while the message has a voice or products. */}
                  <OptionRow icon={Send} title={s.builder} hint={s.builderHint} checked={builder} onChange={toggleBuilder} disabled={locked} qa="builder-switch" />
                  {/* Arabic comments get Arabic replies (paid plans). */}
                  {paid && (
                    <OptionRow icon={Languages} title={w.arabic} hint={w.arabicHint} checked={arabic} onChange={() => setArabic((v) => !v)} qa="arabic-switch">
                      <ArabicFields replies={repliesAr} setReplies={setRepliesAr} />
                    </OptionRow>
                  )}
                </ul>
              </FormSection>

              {/* The paid plans' parts; an account without one sees what they add. */}
              {paid ? (
                <>
                  <TopicsSection topics={topics} setTopics={setTopics} arabic={arabic} errors={extraErrors.topics} open={openTopic} setOpen={setOpenTopic} />
                  <OrderSection order={order} setOrder={setOrder} errors={extraErrors.order} hasProducts={hasProducts} />
                </>
              ) : (
                <PaidLock />
              )}
            </OpenRow>

            {/* What the customer gets, live: a card that opens where the preview has no room beside the form. */}
            {!beside && (
              <OpenRow qa="preview-row" toggleQa="preview-toggle" label={t.editor.preview} open={preview} onToggle={togglePreview} flush>
                <ReplyPreview frame={false} reply={firstReply} replies={replies} tag={tag} dm={sends} state={sent} order={order} />
              </OpenRow>
            )}
          </div>

          {beside && <ReplyPreview reply={firstReply} replies={replies} tag={tag} dm={sends} state={sent} order={order} className="sticky top-6" />}
        </div>
      </div>

      {/* The foot: Save, then Back, each its full width on a phone; in the sheet on its own light band. */}
      <div className={cx('flex shrink-0 flex-col gap-2.5 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))] sm:flex-row', sheet ? 'bg-subtle sm:px-6' : 'bg-surface')}>{actions}</div>
    </form>
  )
}
