import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { AtSign, Languages, Plus, Send, X, type IconComponent } from '../components/icons'
import { buttonClass, Field, inputClass, Switch } from '../components/ui'
import { hasActivePaidPlan, saveTemplate, useApp, type OrderForm, type Template } from '../data/store'
import { composerText } from '../i18n/composer'
import { shopText } from '../i18n/shop'
import { cx } from '../lib/cx'
import { checkComposer, cleanComposer, composerOf, hasComposerErrors, NO_ERRORS, type ComposerState } from './compose'
import { Composer } from './Composer'
import { ReplyPreview } from './ReplyPreview'
import { ArabicFields, checkExtras, cleanOrder, cleanTopics, type ExtraErrors, type FormTopic, hasErrors, OrderSection, PaidLock, toFormTopic, TopicsSection } from './TemplateExtras'
import { TEMPLATE_FORM_ID } from './templateParts'

export const MAX_REPLIES = 10

type ErrorKey = 'name' | 'reply'
const NO_EXTRA_ERRORS: ExtraErrors = { topics: {}, order: {} }

/** A titled part of the form. Parts are separated by a line, not boxed, so the form reads as one page. */
function FormSection({ title, hint, aside, children }: { title: string; hint?: string; aside?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="border-b border-line py-6 first:pt-0 last:border-b-0 last:pb-0">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className="text-title-sm text-fg">
            {title}
          </h2>
          {hint && <p className="mt-1 text-label text-fg-3">{hint}</p>}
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
  qa,
  children,
}: {
  icon: IconComponent
  title: string
  hint: string
  checked: boolean
  onChange: () => void
  qa: string
  children?: ReactNode
}) {
  return (
    <li className="py-3.5">
      <div className="flex items-center gap-3">
        <Icon size={20} className="shrink-0 text-icon" />
        <div className="min-w-0 flex-1">
          <p className="text-body text-fg">{title}</p>
          <p className="text-caption text-fg-3">{hint}</p>
        </div>
        <Switch checked={checked} onChange={onChange} label={title} qa={qa} />
      </div>
      {checked && children && <div className="mt-3 ps-8">{children}</div>}
    </li>
  )
}

export interface EditorProps {
  initial?: Template
  onSaved: (template: Template) => void
  onCancel: () => void
  /** Inside a panel the form scrolls in the panel; on its own screen it scrolls with the page. */
  embedded?: boolean
}

/**
 * Name, random reply texts (up to 10), tag, the private message (made of text, voice, pictures and products in
 * the order the buyer gets them: Composer.tsx), and a preview. On a paid plan: Arabic replies, answers by question
 * and the order form (TemplateExtras.tsx).
 */
export function TemplateEditor({ initial, onSaved, onCancel, embedded = false }: EditorProps) {
  const { t, lang } = useSettings()
  const app = useApp()
  const w = shopText[lang]
  const c = composerText[lang]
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
  const [openTopic, setOpenTopic] = useState<string | null>(null)
  const [openProduct, setOpenProduct] = useState<string | null>(null)
  const [extraErrors, setExtraErrors] = useState<ExtraErrors>(NO_EXTRA_ERRORS)
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({})
  /** A save was tried: from then on the message's problems follow what the owner fixes. */
  const [tried, setTried] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const replyRefs = useRef<(HTMLTextAreaElement | null)[]>([])

  const messageErrors = dm && tried ? checkComposer(message, arabic, c.errors) : NO_ERRORS
  // With products in the message, the order form takes each card's own product and price.
  const hasProducts = dm && message.blocks.includes('products') && message.products.length > 0

  const validate = (): Partial<Record<ErrorKey, string>> => {
    const next: Partial<Record<ErrorKey, string>> = {}
    if (!name.trim()) next.name = t.editor.errors.name
    if (!replies.some((r) => r.trim())) next.reply = t.editor.errors.reply
    return next
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found = validate()
    const asked = dm ? checkComposer(message, arabic, c.errors) : NO_ERRORS
    const extra = checkExtras(topics, order, arabic, w, c.errors, hasProducts)
    setErrors(found)
    setExtraErrors(extra)
    setTried(true)
    if (Object.keys(found).length > 0 || hasComposerErrors(asked) || hasErrors(extra)) {
      // A product or a question with a problem opens, so its field can take the focus.
      const brokenProduct = message.products.find((product) => asked.product[product.id])?.id ?? null
      if (brokenProduct && Object.keys(found).length === 0) setOpenProduct(brokenProduct)
      const broken = Object.keys(found).length > 0 || hasComposerErrors(asked) ? null : (topics.find((topic) => extra.topics[topic.id])?.id ?? null)
      if (broken) setOpenTopic(broken)
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    const kept = cleanComposer(message, dm, arabic)
    const saved = saveTemplate({
      id: initial?.id,
      name: name.trim(),
      replies: replies.map((r) => r.trim()).filter(Boolean),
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

  const filledReplies = replies.filter((r) => r.trim()).length
  const firstReply = replies.find((r) => r.trim()) ?? ''

  return (
    <form ref={formRef} id={embedded ? undefined : TEMPLATE_FORM_ID} onSubmit={submit} noValidate data-qa="template-form" className={cx('flex flex-col', embedded && 'min-h-0 flex-1')}>
      <div className={cx(embedded ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain p-4' : 'pb-6')}>
        <div className={cx('flex flex-col gap-6', !embedded && 'xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start xl:gap-10')}>
          <div className="min-w-0">
            <FormSection title={t.editor.name}>
              <Field label={t.editor.name} error={errors.name} hideLabel>
                {({ id, describedBy, invalid }) => (
                  <input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid}
                    data-qa="template-name"
                    value={name}
                    maxLength={60}
                    onChange={(e) => {
                      setName(e.target.value)
                      if (e.target.value.trim()) clearError('name')
                    }}
                    placeholder={t.editor.namePlaceholder}
                    className={cx(inputClass(invalid), 'h-12')}
                  />
                )}
              </Field>
            </FormSection>

            <FormSection
              title={t.editor.replies}
              hint={t.editor.repliesHint}
              aside={<span className="shrink-0 pt-1 text-label text-fg-3 tabular-nums">{t.editor.count(filledReplies, MAX_REPLIES)}</span>}
            >
              <ol className="flex flex-col gap-2.5">
                {replies.map((reply, index) => {
                  const invalid = Boolean(errors.reply) && index === 0 && !reply.trim()
                  return (
                    // Every text box as wide as the name above it; with more than one, each has its X inside, at the end.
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
                        aria-invalid={invalid}
                        placeholder={t.editor.replyPlaceholder(index + 1)}
                        onChange={(e) => setReply(index, e.target.value)}
                        className={cx(inputClass(invalid), 'max-h-60 min-h-12 resize-none py-[11px] [field-sizing:content]', replies.length > 1 && 'pe-12')}
                      />
                      {replies.length > 1 && (
                        <button
                          type="button"
                          aria-label={t.editor.removeReply(index + 1)}
                          onClick={() => removeReply(index)}
                          data-qa="remove-reply"
                          className="absolute end-0.5 top-0.5 inline-flex size-11 items-center justify-center rounded-control transition-colors duration-100 hover:bg-subtle"
                        >
                          <X size={18} className="text-icon" />
                        </button>
                      )}
                    </li>
                  )
                })}
              </ol>
              {errors.reply && (
                <p role="alert" className="mt-2 text-caption text-danger">
                  {errors.reply}
                </p>
              )}
              <button
                type="button"
                onClick={addReply}
                disabled={replies.length >= MAX_REPLIES}
                data-qa="add-reply"
                className="-ms-2 mt-3 inline-flex h-11 items-center gap-2 rounded-control px-2 text-label text-accent-text transition-colors duration-100 hover:bg-tint disabled:pointer-events-none disabled:opacity-45"
              >
                <Plus size={18} className="text-icon" />
                {t.editor.addReply}
              </button>
            </FormSection>

            <FormSection title={t.editor.optionsTitle}>
              <ul className="-mt-3.5 divide-y divide-line">
                <OptionRow icon={AtSign} title={t.editor.tag} hint={t.editor.tagHint} checked={tag} onChange={() => setTag((v) => !v)} qa="tag-switch" />

                <OptionRow
                  icon={Send}
                  title={t.editor.dm}
                  hint={t.editor.dmHint}
                  checked={dm}
                  onChange={() => {
                    // Turned on with nothing in the message yet: it starts as a text, ready to write.
                    if (!dm && message.blocks.length === 0) setMessage((current) => ({ ...current, blocks: ['text'] }))
                    setDm((value) => !value)
                  }}
                  qa="dm-switch"
                />

                {/* Arabic comments get Arabic replies (paid plans). */}
                {paid && (
                  <OptionRow icon={Languages} title={w.arabic} hint={w.arabicHint} checked={arabic} onChange={() => setArabic((v) => !v)} qa="arabic-switch">
                    <ArabicFields replies={repliesAr} setReplies={setRepliesAr} />
                  </OptionRow>
                )}
              </ul>
            </FormSection>

            {dm && (
              <FormSection title={c.title} hint={c.hint}>
                <Composer
                  mode="message"
                  state={message}
                  onChange={(update) => setMessage(update)}
                  arabic={arabic}
                  paid={paid}
                  order={order}
                  errors={messageErrors}
                  openProduct={openProduct}
                  setOpenProduct={setOpenProduct}
                />
              </FormSection>
            )}

            {/* The paid plans' parts; an account without one sees what they add. */}
            {paid ? (
              <>
                <TopicsSection topics={topics} setTopics={setTopics} arabic={arabic} errors={extraErrors.topics} open={openTopic} setOpen={setOpenTopic} />
                <OrderSection order={order} setOrder={setOrder} errors={extraErrors.order} hasProducts={hasProducts} />
              </>
            ) : (
              <PaidLock />
            )}
          </div>

          <ReplyPreview reply={firstReply} tag={tag} dm={dm} state={message} order={order} className={cx(!embedded && 'xl:sticky xl:top-24')} />
        </div>
      </div>

      {/* In the reply panel: its footer. On its own screen: the end of the form, in the flow (nothing pinned while
          the form scrolls; the title row has a save button too). */}
      <div className={cx('flex gap-3 border-t border-line', embedded ? 'bg-surface p-4 pb-[max(16px,env(safe-area-inset-bottom))]' : 'pt-5')}>
        <button type="submit" data-qa="template-save" className={buttonClass('primary', 'flex-1 sm:flex-none sm:min-w-40')}>
          {t.common.save}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass('secondary')}>
          {t.common.cancel}
        </button>
      </div>
    </form>
  )
}
