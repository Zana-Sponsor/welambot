import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { AtSign, ImagePlus, Languages, Plus, Send, X, type IconComponent } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { Avatar, buttonClass, Field, inputClass, Switch } from '../components/ui'
import { PageAvatar } from '../components/PageAvatar'
import { Picture } from '../components/Picture'
import { hasActivePaidPlan, keepTemplateImage, saveTemplate, selectedPage, useApp, type OrderForm, type ReplySend, type Template } from '../data/store'
import type { Messages } from '../i18n'
import { shopText } from '../i18n/shop'
import { cx } from '../lib/cx'
import { IMAGE_FILE_MAX, prepareImage } from '../lib/images'
import {
  ArabicFields,
  BUTTON_MAX,
  checkExtras,
  cleanOrder,
  cleanTopics,
  type ExtraErrors,
  type FormImage,
  type FormTopic,
  hasErrors,
  MESSAGE_BYTES as DM_BYTES,
  messageBytes as dmBytes,
  OrderSection,
  PaidLock,
  SendChoice,
  toFormTopic,
  TopicsSection,
} from './TemplateExtras'
import { TEMPLATE_FORM_ID } from './templateParts'

export const MAX_REPLIES = 10
export const MAX_IMAGES = 5

type ErrorKey = 'name' | 'reply' | 'dm' | 'dmAr' | 'images' | 'file' | 'button'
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

/** Direction of a text from its first strong letter, so a tagged name in another script does not flip the reply. */
function textDir(text: string): 'rtl' | 'ltr' | 'auto' {
  const first = text.match(/[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]|[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/)?.[0]
  if (!first) return 'auto'
  return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(first) ? 'rtl' : 'ltr'
}

/** What the customer sees: their comment, the page's reply (with their name when tagging), and the message. */
function ReplyPreview({
  t,
  reply,
  tag,
  dm,
  dmText,
  images,
  button,
  imagesOnly,
  className,
}: {
  t: Messages
  reply: string
  tag: boolean
  dm: boolean
  dmText: string
  images: string[]
  /** Pictures only: the short words the app sends with their button. */
  imagesOnly: string | null
  /** The message's button for its pictures (shown with them). */
  button: string
  className?: string
}) {
  const app = useApp()
  const page = selectedPage(app)
  const pageName = page?.name ?? 'Welambot'
  const empty = <span className="text-fg-3">{t.editor.previewEmpty}</span>
  const bubble = 'min-w-0 rounded-bubble bg-surface px-3.5 py-2 shadow-card'
  return (
    <section aria-labelledby="preview-title" data-qa="reply-preview" className={cx('rounded-card border border-line bg-subtle p-4', className)}>
      <h2 id="preview-title" className="text-label text-fg">
        {t.editor.preview}
      </h2>
      <p className="text-caption text-fg-3">{t.editor.previewHint}</p>
      <div className="mt-4 flex flex-col gap-3">
        <div className="flex items-start gap-2.5">
          <Avatar name={t.editor.sampleName} size={32} tone={1} />
          <div className={bubble}>
            <p className="text-caption text-fg">{t.editor.sampleName}</p>
            <p className="text-label text-fg-2">{t.editor.sampleComment}</p>
          </div>
        </div>
        <div className="flex items-start gap-2.5 ps-10">
          <PageAvatar page={{ name: pageName, picture: page?.picture, platform: page?.platform }} size={32} />
          <div className={bubble}>
            <p className="text-caption text-fg">
              <bdi>{pageName}</bdi>
            </p>
            <p dir={reply.trim() ? textDir(reply) : undefined} className="whitespace-pre-line break-words text-start text-label text-fg" data-qa="preview-reply">
              {tag && (
                <>
                  <bdi className="text-accent-text">{t.editor.sampleName}</bdi>{' '}
                </>
              )}
              {reply.trim() ? reply.trim() : empty}
            </p>
          </div>
        </div>
        {dm && (
          <div className="rounded-control border border-line bg-surface p-3.5" data-qa="preview-dm">
            <p className="flex items-center gap-2 text-caption text-fg-3">
              <Send size={16} className="text-icon" />
              {t.editor.previewDm(t.editor.sampleName)}
            </p>
            <p dir="auto" className="mt-1.5 whitespace-pre-line break-words text-start text-label text-fg">
              {imagesOnly ?? (dmText.trim() ? dmText.trim() : empty)}
            </p>
            {images.length > 0 && (
              <>
                {/* Meta's one message per comment: the text, with a button that brings the pictures. */}
                <p dir="auto" data-qa="preview-button" className="mt-2.5 inline-flex min-h-8 max-w-full items-center rounded-pill border border-accent px-3 text-caption text-accent-text">
                  <bdi className="truncate">{button.trim() || t.editor.imageButtonDefault}</bdi>
                </p>
                <p className="mt-2.5 text-caption text-fg-3">{t.editor.previewAfterTap}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {images.map((src, index) => (
                    <Picture key={`${index}-${src.length}`} src={src} lazy={false} className="size-12 rounded-mark" mark="w-1/2" />
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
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
 * Name, random reply texts (up to 10), tag, private message (its text, up to 5 pictures offered with it and the
 * words on the button that brings them, or both), and a preview. On a paid plan: Arabic replies, answers by
 * question and the order form (TemplateExtras.tsx).
 */
export function TemplateEditor({ initial, onSaved, onCancel, embedded = false }: EditorProps) {
  const { t, lang } = useSettings()
  const app = useApp()
  const w = shopText[lang]
  // The paid plans' parts: open to an account with a running paid plan on one of its pages.
  const paid = app.pages.some(hasActivePaidPlan)
  const [name, setName] = useState(initial?.name ?? '')
  const [replies, setReplies] = useState<string[]>(initial?.replies.length ? initial.replies : [''])
  const [tag, setTag] = useState(initial?.tag ?? true)
  const [dm, setDm] = useState(initial?.dm ?? false)
  const [dmText, setDmText] = useState(initial?.dmText ?? '')
  const [dmSend, setDmSend] = useState<ReplySend>(initial?.dmSend ?? 'text')
  const sendImages = dmSend !== 'text'
  const [images, setImages] = useState<FormImage[]>(() => (initial?.images ?? []).map((image) => ({ ...image, key: image.id, uploading: false })))
  const [imageButton, setImageButton] = useState(initial?.imageButton || t.editor.imageButtonDefault)
  const [repliesAr, setRepliesAr] = useState<string[]>(initial?.repliesAr ?? [])
  const [dmTextAr, setDmTextAr] = useState(initial?.dmTextAr ?? '')
  const [topics, setTopics] = useState<FormTopic[]>(() => (initial?.topics ?? []).map(toFormTopic))
  const [order, setOrder] = useState<OrderForm | null>(initial?.order ?? null)
  // Arabic is on when the template has some.
  const [arabic, setArabic] = useState(() => Boolean(initial?.repliesAr?.length || initial?.dmTextAr || initial?.topics?.some((topic) => topic.repliesAr.length || topic.messageAr)))
  const [openTopic, setOpenTopic] = useState<string | null>(null)
  const [extraErrors, setExtraErrors] = useState<ExtraErrors>(NO_EXTRA_ERRORS)
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({})
  const formRef = useRef<HTMLFormElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const replyRefs = useRef<(HTMLTextAreaElement | null)[]>([])
  /** The pictures in the form, those still on their way included (a second pick counts the first). */
  const keysRef = useRef(new Set(images.map((image) => image.key)))
  const keyRef = useRef(0)

  const uploading = images.some((image) => image.uploading)
  const dmUsed = dmBytes(dmText)

  const validate = (): Partial<Record<ErrorKey, string>> => {
    const next: Partial<Record<ErrorKey, string>> = {}
    if (!name.trim()) next.name = t.editor.errors.name
    if (!replies.some((r) => r.trim())) next.reply = t.editor.errors.reply
    // Pictures only: the app writes the message's few words itself.
    if (dm && dmSend !== 'images' && !dmText.trim()) next.dm = t.editor.errors.dm
    else if (dm && dmSend !== 'images' && dmUsed > DM_BYTES) next.dm = t.editor.errors.dmLong
    if (dm && arabic && dmSend !== 'images' && dmBytes(dmTextAr) > DM_BYTES) next.dmAr = t.editor.errors.dmLong
    if (dm && sendImages && images.length === 0) next.images = t.editor.errors.images
    else if (dm && sendImages && uploading) next.images = t.editor.errors.uploading
    if (dm && sendImages && !imageButton.trim()) next.button = t.editor.errors.imageButton
    return next
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found = validate()
    const extra = checkExtras(topics, order, arabic, w, t)
    setErrors(found)
    setExtraErrors(extra)
    if (Object.keys(found).length > 0 || hasErrors(extra)) {
      // A question with a problem opens, so its field can take the focus.
      const broken = Object.keys(found).length > 0 ? null : (topics.find((topic) => extra.topics[topic.id])?.id ?? null)
      if (broken) setOpenTopic(broken)
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    const kept = sendImages && dm ? images.map(({ id, url }) => ({ id, url })) : []
    const saved = saveTemplate({
      id: initial?.id,
      name: name.trim(),
      replies: replies.map((r) => r.trim()).filter(Boolean),
      repliesAr: arabic ? repliesAr.map((r) => r.trim()).filter(Boolean) : [],
      tag,
      dm,
      dmText: dm && dmSend !== 'images' ? dmText.trim() : '',
      dmTextAr: dm && arabic && dmSend !== 'images' ? dmTextAr.trim() : '',
      // Pictures that are not there (taken out) leave the text.
      dmSend: dm && sendImages && kept.length === 0 ? 'text' : dmSend,
      images: kept,
      imageButton: kept.length ? imageButton.trim() : '',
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

  /** What a picture that could not be added says. */
  const uploadError = (code: string) =>
    code === 'type' || code === 'invalid_image' || code === 'image_required'
      ? t.editor.errors.imageType
      : code === 'size'
        ? t.editor.errors.imageSize
        : code === 'too_many_images'
          ? t.editor.errors.tooManyStored
          : t.editor.errors.upload

  /**
   * Each picked file: checked, made a JPEG of at most 1600 pixels in the browser, shown at once, then kept
   * (live: sent to Welambot's server, which gives it its address; a picture that cannot go is taken out again).
   */
  const onFiles = (files: FileList | null) => {
    if (!files?.length) return
    const room = MAX_IMAGES - keysRef.current.size
    const picked = Array.from(files)
    let error: string | undefined
    if (picked.length > room) error = t.editor.errors.tooMany(MAX_IMAGES)
    for (const file of picked.slice(0, Math.max(0, room))) {
      if (!file.type.startsWith('image/')) {
        error = t.editor.errors.imageType
        continue
      }
      if (file.size > IMAGE_FILE_MAX) {
        error = t.editor.errors.imageSize
        continue
      }
      const key = `new-${(keyRef.current += 1)}`
      keysRef.current.add(key)
      const drop = (code: string) => {
        // Taken out meanwhile: nothing to say.
        if (!keysRef.current.delete(key)) return
        setImages((list) => list.filter((image) => image.key !== key))
        setErrors((e) => ({ ...e, file: uploadError(code) }))
      }
      void prepareImage(file).then(
        async (prepared) => {
          setImages((list) => [...list, { key, id: '', url: prepared.dataUrl, uploading: true }])
          try {
            const kept = await keepTemplateImage(prepared)
            setImages((list) => list.map((image) => (image.key === key ? { key, id: kept.id, url: kept.url, uploading: false } : image)))
          } catch (failure) {
            drop(failure instanceof Error ? failure.message : 'failed')
          }
        },
        (failure: unknown) => drop(failure instanceof Error ? failure.message : 'type'),
      )
    }
    setErrors((e) => ({ ...e, file: error, images: undefined }))
    if (fileRef.current) fileRef.current.value = ''
  }

  const removeImage = (key: string) => {
    keysRef.current.delete(key)
    setImages((list) => list.filter((image) => image.key !== key))
  }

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
                    setDm((v) => !v)
                    setErrors((e) => ({ ...e, dm: undefined, dmAr: undefined, images: undefined, file: undefined, button: undefined }))
                  }}
                  qa="dm-switch"
                >
                  <div className="flex flex-col gap-4">
                    <SendChoice
                      name="dm-send"
                      value={dmSend}
                      onChange={(value) => {
                        setDmSend(value)
                        setErrors((e) => ({ ...e, dm: undefined, images: undefined, file: undefined, button: undefined }))
                      }}
                      w={w}
                    />
                    {dmSend !== 'images' && (
                      <Field label={t.editor.dmPlaceholder} error={errors.dm} hint={dmUsed > DM_BYTES * 0.85 && dmUsed <= DM_BYTES ? t.editor.dmNearLimit : undefined}>
                        {({ id, describedBy, invalid }) => (
                          <textarea
                            id={id}
                            aria-describedby={describedBy}
                            aria-invalid={invalid}
                            data-qa="dm-text"
                            rows={3}
                            maxLength={1000}
                            value={dmText}
                            onChange={(e) => {
                              setDmText(e.target.value)
                              if (e.target.value.trim() && dmBytes(e.target.value) <= DM_BYTES) clearError('dm')
                            }}
                            className={cx(inputClass(invalid), 'max-h-72 min-h-24 resize-none py-[11px] [field-sizing:content]')}
                          />
                        )}
                      </Field>
                    )}
                    {/* Meta allows one private message per comment, and that one is the text: the pictures come
                        when the person taps the button the message carries. */}
                    {sendImages && (
                      <div data-qa="dm-images">
                        <p className="mb-1.5 text-label text-fg">{t.editor.images}</p>
                        <p className="mb-2.5 text-caption text-fg-3">{t.editor.imagesHint(MAX_IMAGES)}</p>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                          {images.map((image, index) => (
                            <div key={image.key} data-qa="template-image" data-state={image.uploading ? 'uploading' : 'kept'} className="relative aspect-square overflow-hidden rounded-control border border-line">
                              <Picture src={image.url} lazy={false} className="size-full" />
                              {image.uploading && (
                                <span role="status" data-qa="image-uploading" className="absolute inset-0 flex items-center justify-center bg-[#ffffffb3] dark:bg-[#101828b3]">
                                  <LoaderMark size={28} />
                                  <span className="sr-only">{t.editor.uploading}</span>
                                </span>
                              )}
                              <button
                                type="button"
                                aria-label={t.editor.removeImage(index + 1)}
                                onClick={() => removeImage(image.key)}
                                data-qa="remove-image"
                                className="absolute end-0 top-0 inline-flex size-11 items-center justify-center"
                              >
                                <span className="inline-flex size-7 items-center justify-center rounded-pill bg-[#101828b3] text-white">
                                  <X size={16} />
                                </span>
                              </button>
                            </div>
                          ))}
                          {images.length < MAX_IMAGES && (
                            <button
                              type="button"
                              onClick={() => fileRef.current?.click()}
                              data-qa="add-images"
                              aria-invalid={Boolean(errors.images)}
                              className="flex aspect-square flex-col items-center justify-center gap-1 rounded-control border border-dashed border-line-strong text-caption text-accent-text transition-colors duration-100 hover:border-accent hover:bg-tint"
                            >
                              <ImagePlus size={22} className="text-icon" />
                              {t.editor.addImages}
                            </button>
                          )}
                        </div>
                        <input ref={fileRef} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" data-qa="image-input" onChange={(e) => onFiles(e.target.files)} />
                        <p className="mt-2 text-caption text-fg-3 tabular-nums">{t.editor.count(images.length, MAX_IMAGES)}</p>
                        {(errors.images || errors.file) && (
                          <p role="alert" data-qa="image-error" className="mt-1 text-caption text-danger">
                            {errors.images ?? errors.file}
                          </p>
                        )}
                        <div className="mt-4">
                          <Field label={t.editor.imageButton} hint={t.editor.imageButtonHint} error={errors.button}>
                            {({ id, describedBy, invalid }) => (
                              <input
                                id={id}
                                aria-describedby={describedBy}
                                aria-invalid={invalid}
                                data-qa="image-button"
                                dir="auto"
                                value={imageButton}
                                maxLength={BUTTON_MAX}
                                onChange={(e) => {
                                  setImageButton(e.target.value)
                                  if (e.target.value.trim()) clearError('button')
                                }}
                                className={cx(inputClass(invalid), 'h-12')}
                              />
                            )}
                          </Field>
                        </div>
                        {dmSend === 'images' && <p className="mt-3 text-caption text-fg-3">{w.imagesOnlyNote}</p>}
                      </div>
                    )}
                  </div>
                </OptionRow>

                {/* Arabic comments get Arabic replies (paid plans). */}
                {paid && (
                  <OptionRow icon={Languages} title={w.arabic} hint={w.arabicHint} checked={arabic} onChange={() => setArabic((v) => !v)} qa="arabic-switch">
                    <ArabicFields replies={repliesAr} setReplies={setRepliesAr} dm={dm && dmSend !== 'images'} dmTextAr={dmTextAr} setDmTextAr={setDmTextAr} dmError={errors.dmAr} />
                  </OptionRow>
                )}
              </ul>
            </FormSection>

            {/* The paid plans' parts; an account without one sees what they add. */}
            {paid ? (
              <>
                <TopicsSection topics={topics} setTopics={setTopics} arabic={arabic} errors={extraErrors.topics} open={openTopic} setOpen={setOpenTopic} />
                <OrderSection order={order} setOrder={setOrder} errors={extraErrors.order} />
              </>
            ) : (
              <PaidLock />
            )}
          </div>

          <ReplyPreview
            t={t}
            reply={firstReply}
            tag={tag}
            dm={dm}
            dmText={dmText}
            images={dm && sendImages ? images.map((image) => image.url) : []}
            button={imageButton}
            imagesOnly={dm && dmSend === 'images' ? w.imagesOnlyText : null}
            className={cx(!embedded && 'xl:sticky xl:top-24')}
          />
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
