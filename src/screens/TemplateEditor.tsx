import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { AtSign, ImageIcon, ImagePlus, Plus, Send, X, type IconComponent } from '../components/icons'
import { Avatar, buttonClass, CheckBadge, Field, inputClass, Pill, Switch } from '../components/ui'
import { saveTemplate, selectedPage, useApp, type Template } from '../data/store'
import type { Messages } from '../i18n'
import { cx } from '../lib/cx'

export const MAX_REPLIES = 10
export const MAX_IMAGES = 5
const MAX_BYTES = 5 * 1024 * 1024

/** Small summary chips: how many replies, and which extras are on. */
export function TemplateChips({ template, t }: { template: Template; t: Messages }) {
  const chip = 'inline-flex h-7 items-center gap-1.5 rounded-pill border border-line bg-surface px-2.5 text-caption text-fg-2'
  return (
    <span className="flex flex-wrap gap-1.5">
      <span className={chip}>{t.summary.replies(template.replies.length)}</span>
      {template.tag && (
        <span className={chip}>
          <CheckBadge size={14} />
          {t.summary.tag}
        </span>
      )}
      {template.dm && (
        <span className={chip}>
          <CheckBadge size={14} />
          {t.summary.dm}
        </span>
      )}
      {template.sendImages && template.images.length > 0 && <span className={chip}>{t.summary.images(template.images.length)}</span>}
    </span>
  )
}

type ErrorKey = 'name' | 'reply' | 'dm' | 'images' | 'file'

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsDataURL(file)
  })
}

/** A reply field that looks like a comment bubble: soft fill, the number at the start, remove at the end. */
const bubbleClass = (invalid: boolean) =>
  cx(
    'block max-h-60 min-h-[52px] w-full resize-none rounded-control border bg-subtle py-3 pe-12 ps-11 text-body text-fg placeholder:text-fg-3 [field-sizing:content]',
    'transition-[border-color,box-shadow,background-color] duration-100 focus:border-accent focus:bg-surface focus:shadow-[0_0_0_4px_var(--c-tint)] focus-visible:outline-offset-0',
    invalid ? 'border-danger' : 'border-transparent',
  )

/** One extra that goes with the reply: an icon, what it does, and its switch. Its settings open below when on. */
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
    <li className="px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className={cx('inline-flex size-10 shrink-0 items-center justify-center rounded-pill transition-colors duration-150', checked ? 'bg-tint' : 'bg-subtle')}>
          <Icon size={20} className={checked ? 'text-accent' : 'text-icon'} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body text-fg">{title}</p>
          <p className="text-caption text-fg-3">{hint}</p>
        </div>
        <Switch checked={checked} onChange={onChange} label={title} qa={qa} />
      </div>
      {checked && children && <div className="mt-3 sm:ps-[52px]">{children}</div>}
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
  className,
}: {
  t: Messages
  reply: string
  tag: boolean
  dm: boolean
  dmText: string
  images: string[]
  className?: string
}) {
  const app = useApp()
  const page = selectedPage(app)
  const pageName = page?.name ?? 'Welambot'
  const empty = <span className="text-fg-3">{t.editor.previewEmpty}</span>
  return (
    <section aria-labelledby="preview-title" data-qa="reply-preview" className={cx('rounded-card bg-subtle p-4', className)}>
      <h2 id="preview-title" className="text-title-sm text-fg">
        {t.editor.preview}
      </h2>
      <p className="text-caption text-fg-3">{t.editor.previewHint}</p>
      <div className="mt-4 flex flex-col gap-3">
        <div className="flex items-start gap-2.5">
          <Avatar name={t.editor.sampleName} size={32} tone={1} />
          <div className="min-w-0 rounded-card bg-surface px-3.5 py-2 shadow-card">
            <p className="text-caption text-fg">{t.editor.sampleName}</p>
            <p className="text-label text-fg-2">{t.editor.sampleComment}</p>
          </div>
        </div>
        <div className="flex items-start gap-2.5 ps-10">
          <Avatar name={pageName} src={page?.picture} size={32} />
          <div className="min-w-0 rounded-card bg-surface px-3.5 py-2 shadow-card">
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
          <div className="rounded-card bg-surface p-3.5 shadow-card" data-qa="preview-dm">
            <p className="flex items-center gap-2 text-caption text-fg-3">
              <Send size={16} className="text-icon" />
              {t.editor.previewDm(t.editor.sampleName)}
            </p>
            <p dir="auto" className="mt-1.5 whitespace-pre-line break-words text-start text-label text-fg">
              {dmText.trim() ? dmText.trim() : empty}
            </p>
            {images.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {images.map((src, index) => (
                  <img key={`${index}-${src.length}`} src={src} alt="" className="size-12 rounded-mark object-cover" />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

interface EditorProps {
  initial?: Template
  onSaved: (template: Template) => void
  onCancel: () => void
  /** Inside a panel the form scrolls in the panel; on its own screen it scrolls with the page. */
  embedded?: boolean
}

/** Name, random reply texts (up to 10), tag, private message, up to 5 images, and a preview. */
export function TemplateEditor({ initial, onSaved, onCancel, embedded = false }: EditorProps) {
  const { t } = useSettings()
  const [name, setName] = useState(initial?.name ?? '')
  const [replies, setReplies] = useState<string[]>(initial?.replies.length ? initial.replies : [''])
  const [tag, setTag] = useState(initial?.tag ?? true)
  const [dm, setDm] = useState(initial?.dm ?? false)
  const [dmText, setDmText] = useState(initial?.dmText ?? '')
  const [sendImages, setSendImages] = useState(initial?.sendImages ?? false)
  const [images, setImages] = useState<string[]>(initial?.images ?? [])
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({})
  const formRef = useRef<HTMLFormElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const replyRefs = useRef<(HTMLTextAreaElement | null)[]>([])
  const repliesTitle = useId()
  const optionsTitle = useId()

  const validate = (): Partial<Record<ErrorKey, string>> => {
    const next: Partial<Record<ErrorKey, string>> = {}
    if (!name.trim()) next.name = t.editor.errors.name
    if (!replies.some((r) => r.trim())) next.reply = t.editor.errors.reply
    if (dm && !dmText.trim()) next.dm = t.editor.errors.dm
    if (sendImages && images.length === 0) next.images = t.editor.errors.images
    return next
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length > 0) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    const saved = saveTemplate({
      id: initial?.id,
      name: name.trim(),
      replies: replies.map((r) => r.trim()).filter(Boolean),
      tag,
      dm,
      dmText: dm ? dmText.trim() : '',
      sendImages,
      images: sendImages ? images : [],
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

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return
    const room = MAX_IMAGES - images.length
    const picked = Array.from(files)
    let error: string | undefined
    if (picked.length > room) error = t.editor.errors.tooMany(MAX_IMAGES)
    const accepted: File[] = []
    for (const file of picked.slice(0, Math.max(0, room))) {
      if (!file.type.startsWith('image/')) error = t.editor.errors.imageType
      else if (file.size > MAX_BYTES) error = t.editor.errors.imageSize
      else accepted.push(file)
    }
    try {
      const urls = await Promise.all(accepted.map(readAsDataUrl))
      setImages((list) => [...list, ...urls].slice(0, MAX_IMAGES))
    } catch {
      error = t.editor.errors.imageType
    }
    setErrors((e) => ({ ...e, file: error, images: undefined }))
    if (fileRef.current) fileRef.current.value = ''
  }

  const filledReplies = replies.filter((r) => r.trim()).length
  const firstReply = replies.find((r) => r.trim()) ?? ''

  return (
    <form ref={formRef} onSubmit={submit} noValidate data-qa="template-form" className={cx('flex flex-col', embedded && 'min-h-0 flex-1')}>
      <div className={cx(embedded ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain p-4' : 'pb-6')}>
        <div className={cx('flex flex-col gap-5', !embedded && 'xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start xl:gap-8')}>
          <div className="flex min-w-0 flex-col gap-5">
            <Field label={t.editor.name} error={errors.name}>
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

            <section aria-labelledby={repliesTitle} className="rounded-card border border-line bg-surface p-4 shadow-card">
              <div className="flex items-center justify-between gap-3">
                <h2 id={repliesTitle} className="text-title-sm text-fg">
                  {t.editor.replies}
                </h2>
                <Pill tone="tint" className="tabular-nums">
                  {t.editor.count(filledReplies, MAX_REPLIES)}
                </Pill>
              </div>
              <p className="mt-1 text-caption text-fg-3">{t.editor.repliesHint}</p>
              <ol className="mt-4 flex flex-col gap-2.5">
                {replies.map((reply, index) => {
                  const invalid = Boolean(errors.reply) && index === 0 && !reply.trim()
                  return (
                    <li key={index} className="relative">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute start-3 top-[13px] inline-flex size-6 items-center justify-center rounded-pill bg-tint text-caption text-accent-text tabular-nums"
                      >
                        {index + 1}
                      </span>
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
                        className={bubbleClass(invalid)}
                      />
                      <button
                        type="button"
                        aria-label={t.editor.removeReply(index + 1)}
                        disabled={replies.length === 1}
                        onClick={() => removeReply(index)}
                        data-qa="remove-reply"
                        className="absolute end-1 top-1 inline-flex size-11 items-center justify-center rounded-pill transition-colors duration-100 hover:bg-line disabled:invisible"
                      >
                        <X size={18} className="text-icon" />
                      </button>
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
                className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-control border border-dashed border-line-strong text-label text-accent-text transition-colors duration-100 hover:border-accent hover:bg-tint disabled:pointer-events-none disabled:opacity-45"
              >
                <Plus size={18} className="text-icon" />
                {t.editor.addReply}
              </button>
            </section>

            <section aria-labelledby={optionsTitle} className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
              <h2 id={optionsTitle} className="px-4 pt-4 text-title-sm text-fg">
                {t.editor.optionsTitle}
              </h2>
              <ul className="mt-1 divide-y divide-line">
                <OptionRow icon={AtSign} title={t.editor.tag} hint={t.editor.tagHint} checked={tag} onChange={() => setTag((v) => !v)} qa="tag-switch" />

                <OptionRow
                  icon={Send}
                  title={t.editor.dm}
                  hint={t.editor.dmHint}
                  checked={dm}
                  onChange={() => {
                    setDm((v) => !v)
                    clearError('dm')
                  }}
                  qa="dm-switch"
                >
                  <Field label={t.editor.dmPlaceholder} error={errors.dm}>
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
                          if (e.target.value.trim()) clearError('dm')
                        }}
                        className={cx(inputClass(invalid), 'max-h-72 min-h-[96px] resize-none py-3 [field-sizing:content]')}
                      />
                    )}
                  </Field>
                </OptionRow>

                <OptionRow
                  icon={ImageIcon}
                  title={t.editor.images}
                  hint={t.editor.imagesHint(MAX_IMAGES)}
                  checked={sendImages}
                  onChange={() => {
                    setSendImages((v) => !v)
                    setErrors((e) => ({ ...e, images: undefined, file: undefined }))
                  }}
                  qa="images-switch"
                >
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {images.map((src, index) => (
                      <div key={`${index}-${src.length}`} className="relative aspect-square overflow-hidden rounded-control border border-line">
                        <img src={src} alt="" className="size-full object-cover" />
                        <button
                          type="button"
                          aria-label={t.editor.removeImage(index + 1)}
                          onClick={() => setImages((list) => list.filter((_, i) => i !== index))}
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
                  <input ref={fileRef} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" data-qa="image-input" onChange={(e) => void onFiles(e.target.files)} />
                  <p className="mt-2 text-caption text-fg-3 tabular-nums">{t.editor.count(images.length, MAX_IMAGES)}</p>
                  {(errors.images || errors.file) && (
                    <p role="alert" data-qa="image-error" className="mt-1 text-caption text-danger">
                      {errors.images ?? errors.file}
                    </p>
                  )}
                </OptionRow>
              </ul>
            </section>
          </div>

          <ReplyPreview
            t={t}
            reply={firstReply}
            tag={tag}
            dm={dm}
            dmText={dmText}
            images={sendImages ? images : []}
            className={cx(!embedded && 'xl:sticky xl:top-24')}
          />
        </div>
      </div>

      <div className={cx('flex gap-3 border-t border-line bg-surface p-4', !embedded && 'sticky bottom-0 -mx-4 lg:-mx-8 lg:px-8')}>
        <button type="submit" data-qa="template-save" className={buttonClass('primary', 'flex-1')}>
          {t.common.save}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass('secondary')}>
          {t.common.cancel}
        </button>
      </div>
    </form>
  )
}
