import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { ImagePlus, X } from '../components/icons'
import { buttonClass, CheckBadge, Field, inputClass, Switch } from '../components/ui'
import { saveTemplate, type Template } from '../data/store'
import type { Messages } from '../i18n'
import { cx } from '../lib/cx'

export const MAX_REPLIES = 10
export const MAX_IMAGES = 5
const MAX_BYTES = 5 * 1024 * 1024

/** Small summary chips: how many replies, and which extras are on. */
export function TemplateChips({ template, t }: { template: Template; t: Messages }) {
  const chip = 'inline-flex h-6 items-center gap-1 border border-line px-2 text-caption text-fg-2'
  return (
    <span className="flex flex-wrap gap-1.5">
      <span className={chip}>{t.summary.replies(template.replies.length)}</span>
      {template.tag && (
        <span className={chip}>
          <CheckBadge size={12} />
          {t.summary.tag}
        </span>
      )}
      {template.dm && (
        <span className={chip}>
          <CheckBadge size={12} />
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

function SwitchRow({ title, hint, checked, onChange, qa, children }: { title: string; hint: string; checked: boolean; onChange: () => void; qa: string; children?: ReactNode }) {
  return (
    <div className="border border-line">
      <div className="flex items-center gap-3 py-2 pe-1 ps-4">
        <div className="min-w-0 flex-1">
          <p className="text-body text-fg">{title}</p>
          <p className="text-caption text-fg-3">{hint}</p>
        </div>
        <Switch checked={checked} onChange={onChange} label={title} qa={qa} />
      </div>
      {checked && children && <div className="border-t border-line p-4">{children}</div>}
    </div>
  )
}

interface EditorProps {
  initial?: Template
  onSaved: (template: Template) => void
  onCancel: () => void
  /** Inside a panel the form scrolls in the panel; on its own screen it scrolls with the page. */
  embedded?: boolean
}

/** Name, random reply texts (up to 10), tag, private message, up to 5 images. */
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

  return (
    <form ref={formRef} onSubmit={submit} noValidate data-qa="template-form" className={cx('flex flex-col', embedded && 'min-h-0 flex-1')}>
      <div className={cx('flex flex-col gap-6', embedded ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain p-4' : 'pb-6')}>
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
              className={cx(inputClass(invalid), 'h-11')}
            />
          )}
        </Field>

        <fieldset className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <legend className="text-label text-fg">{t.editor.replies}</legend>
            <span className="text-caption text-fg-3 tabular-nums">{t.editor.count(filledReplies, MAX_REPLIES)}</span>
          </div>
          <p className="text-caption text-fg-3">{t.editor.repliesHint}</p>
          <ol className="flex flex-col gap-2">
            {replies.map((reply, index) => (
              <li key={index} className="flex items-start gap-2">
                <textarea
                  ref={(el) => {
                    replyRefs.current[index] = el
                  }}
                  value={reply}
                  rows={2}
                  maxLength={500}
                  data-qa="reply-text"
                  aria-label={t.editor.replyPlaceholder(index + 1)}
                  aria-invalid={Boolean(errors.reply) && !reply.trim() && index === 0}
                  placeholder={t.editor.replyPlaceholder(index + 1)}
                  onChange={(e) => setReply(index, e.target.value)}
                  className={cx(inputClass(Boolean(errors.reply) && index === 0 && !reply.trim()), 'min-h-[68px] flex-1 resize-y py-2')}
                />
                <button
                  type="button"
                  aria-label={t.editor.removeReply(index + 1)}
                  disabled={replies.length === 1}
                  onClick={() => removeReply(index)}
                  data-qa="remove-reply"
                  className="inline-flex size-11 shrink-0 items-center justify-center border border-line-strong hover:bg-subtle disabled:opacity-40"
                >
                  <X size={18} className="text-icon" />
                </button>
              </li>
            ))}
          </ol>
          {errors.reply && (
            <p role="alert" className="text-caption text-danger">
              {errors.reply}
            </p>
          )}
          <button type="button" onClick={addReply} disabled={replies.length >= MAX_REPLIES} data-qa="add-reply" className={buttonClass('secondary', 'w-full')}>
            {t.editor.addReply}
          </button>
        </fieldset>

        <div className="flex flex-col gap-3">
          <SwitchRow title={t.editor.tag} hint={t.editor.tagHint} checked={tag} onChange={() => setTag((v) => !v)} qa="tag-switch" />

          <SwitchRow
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
                  className={cx(inputClass(invalid), 'resize-y py-2')}
                />
              )}
            </Field>
          </SwitchRow>

          <SwitchRow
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
                <div key={`${index}-${src.length}`} className="relative aspect-square border border-line">
                  <img src={src} alt="" className="size-full object-cover" />
                  <button
                    type="button"
                    aria-label={t.editor.removeImage(index + 1)}
                    onClick={() => setImages((list) => list.filter((_, i) => i !== index))}
                    data-qa="remove-image"
                    className="absolute end-0 top-0 inline-flex size-11 items-center justify-center bg-[#101828b3] text-white"
                  >
                    <X size={18} />
                  </button>
                </div>
              ))}
              {images.length < MAX_IMAGES && (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  data-qa="add-images"
                  aria-invalid={Boolean(errors.images)}
                  className="flex aspect-square flex-col items-center justify-center gap-1 border border-dashed border-line-strong text-caption text-accent-text hover:bg-tint"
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
          </SwitchRow>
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
