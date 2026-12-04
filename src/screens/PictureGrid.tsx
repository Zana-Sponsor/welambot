import { useRef, useState } from 'react'
import { useSettings } from '../app/settings'
import { ImagePlus, X } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { Picture } from '../components/Picture'
import { PRESS } from '../components/ui'
import { keepTemplateImage } from '../data/store'
import { cx } from '../lib/cx'
import { IMAGE_FILE_MAX, prepareImage } from '../lib/images'
import { imageKey, type FormImage } from './compose'

/**
 * Pictures from the device, for a message, a product or a question: each one is checked, made a JPEG of at most
 * 1600 pixels in the browser, shown at once, and then kept (live: sent to Welambot's server, which gives it its id
 * and address; a picture that cannot go is taken out again, with a line saying why). The list changes by an update
 * function, because a picture arrives, or fails, after the list may have changed (another was added, a product
 * was moved).
 */
export function PictureGrid({
  scope,
  images,
  onChange,
  max,
  error,
}: {
  /** Which part of the form these pictures belong to: for the tests, and for telling grids apart. */
  scope: string
  images: FormImage[]
  onChange: (update: (images: FormImage[]) => FormImage[]) => void
  max: number
  /** The check before saving: none, or no picture, or one still on its way. */
  error?: string
}) {
  const { t } = useSettings()
  const fileRef = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  /** Files picked and still being made ready: they are not in the list yet, but they have their place. */
  const pending = useRef(0)

  /** What a picture that could not be added says. */
  const uploadError = (code: string) =>
    code === 'type' || code === 'invalid_image' || code === 'image_required'
      ? t.editor.errors.imageType
      : code === 'size'
        ? t.editor.errors.imageSize
        : code === 'too_many_images'
          ? t.editor.errors.tooManyStored
          : t.editor.errors.upload

  const onFiles = (files: FileList | null) => {
    if (!files?.length) return
    const room = max - images.length - pending.current
    const picked = Array.from(files)
    let failure: string | null = picked.length > room ? t.editor.errors.tooMany(max) : null
    for (const file of picked.slice(0, Math.max(0, room))) {
      if (!file.type.startsWith('image/')) {
        failure = t.editor.errors.imageType
        continue
      }
      if (file.size > IMAGE_FILE_MAX) {
        failure = t.editor.errors.imageSize
        continue
      }
      const key = imageKey()
      pending.current += 1
      const fail = (code: string) => {
        onChange((list) => list.filter((image) => image.key !== key))
        setProblem(uploadError(code))
      }
      void prepareImage(file).then(
        async (prepared) => {
          pending.current -= 1
          onChange((list) => [...list, { key, id: '', url: prepared.dataUrl, uploading: true }])
          try {
            const kept = await keepTemplateImage(prepared)
            onChange((list) => list.map((image) => (image.key === key ? { key, id: kept.id, url: kept.url, uploading: false } : image)))
          } catch (reason) {
            fail(reason instanceof Error ? reason.message : 'failed')
          }
        },
        (reason: unknown) => {
          pending.current -= 1
          fail(reason instanceof Error ? reason.message : 'type')
        },
      )
    }
    setProblem(failure)
    if (fileRef.current) fileRef.current.value = ''
  }

  const message = error ?? problem
  return (
    <div data-qa="pictures" data-scope={scope}>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {images.map((image, index) => (
          <div key={image.key} data-qa="picture-item" data-state={image.uploading ? 'uploading' : 'kept'} className="relative aspect-square overflow-hidden rounded-control border border-line">
            <Picture src={image.url} lazy={false} className="size-full" />
            {image.uploading && (
              <span role="status" data-qa="picture-uploading" className="absolute inset-0 flex items-center justify-center bg-[#ffffffb3] dark:bg-[#101828b3]">
                <LoaderMark size={28} />
                <span className="sr-only">{t.editor.uploading}</span>
              </span>
            )}
            <button
              type="button"
              aria-label={t.editor.removeImage(index + 1)}
              onClick={() => {
                setProblem(null)
                onChange((list) => list.filter((entry) => entry.key !== image.key))
              }}
              data-qa="picture-remove"
              className="group absolute end-0 top-0 inline-flex size-control items-center justify-center"
            >
              <span className="inline-flex size-7 items-center justify-center rounded-pill bg-[#101828b3] text-white transition-transform duration-150 ease-soft group-active:scale-90 group-active:duration-75 motion-reduce:group-active:scale-100">
                <X size={16} />
              </span>
            </button>
          </div>
        ))}
        {images.length < max && (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            data-qa="picture-add"
            aria-invalid={Boolean(error)}
            className={cx(
              'flex aspect-square flex-col items-center justify-center gap-1 rounded-control border border-dashed px-1 text-center text-caption text-accent-text',
              PRESS,
              'hover:border-accent hover:bg-tint active:bg-tint',
              error ? 'border-danger' : 'border-line-strong',
            )}
          >
            <ImagePlus size={22} className="text-icon" />
            {t.editor.addImages}
          </button>
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" data-qa="picture-input" onChange={(event) => onFiles(event.target.files)} />
      <p className="mt-2 text-caption text-fg-3 tabular-nums">{t.editor.count(images.length, max)}</p>
      {message && (
        <p role="alert" data-qa="picture-error" className="mt-1 text-caption text-danger">
          {message}
        </p>
      )}
    </div>
  )
}
