import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { AtSign, ImageIcon, ImagePlus, Plus, Send, X, type IconComponent } from '../components/icons'
import { Avatar, buttonClass, Field, inputClass, Switch } from '../components/ui'
import { Picture } from '../components/Picture'
import { saveTemplate, selectedPage, useApp, type Template } from '../data/store'
import type { Messages } from '../i18n'
import { cx } from '../lib/cx'

export const MAX_REPLIES = 10
export const MAX_IMAGES = 5
const MAX_BYTES = 5 * 1024 * 1024

/** One quiet line: how many replies, and which extras are on. */
export function templateSummary(template: Template, t: Messages): string {
  const parts = [t.summary.replies(template.replies.length)]
  if (template.tag) parts.push(t.summary.tag)
  if (template.dm) parts.push(t.summary.dm)
  if (template.sendImages && template.images.length > 0) parts.push(t.summary.images(template.images.length))
  return parts.join(' · ')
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
          <Avatar name={pageName} src={page?.picture} size={32} />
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
              {dmText.trim() ? dmText.trim() : empty}
            </p>
            {images.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {images.map((src, index) => (
                  <Picture key={`${index}-${src.length}`} src={src} lazy={false} className="size-12" mark="w-1/2" />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

/** The full-screen editor's form, so a save button outside it (in the title row) can send it. */
export const TEMPLATE_FORM_ID = 'template-form'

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
                        className={cx(inputClass(invalid), 'max-h-72 min-h-24 resize-none py-[11px] [field-sizing:content]')}
                      />
                    )}
                  </Field>
                </OptionRow>

                {/* Live, Facebook allows one private message per comment, and that one is the text: images
                    come in a later version. */}
                {!__LIVE__ && (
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
                        <Picture src={src} lazy={false} className="size-full" />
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
                )}
              </ul>
            </FormSection>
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
