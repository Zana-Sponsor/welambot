import { useState } from 'react'
import { useSettings } from '../app/settings'
import { Play, Send } from '../components/icons'
import { Picture } from '../components/Picture'
import { PageAvatar } from '../components/PageAvatar'
import { Avatar, Tabs } from '../components/ui'
import { selectedPage, useApp, type OrderForm } from '../data/store'
import { composerText } from '../i18n/composer'
import { cx } from '../lib/cx'
import { previewInput, previewOf, type ComposerState, type Platform, type PreviewBubble, type PreviewItem } from './compose'

/** Direction of a text from its first strong letter, so a tagged name in another script does not flip the reply. */
function textDir(text: string): 'rtl' | 'ltr' | 'auto' {
  const first = text.match(/[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]|[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/)?.[0]
  if (!first) return 'auto'
  return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(first) ? 'rtl' : 'ltr'
}

const bubble = 'min-w-0 rounded-bubble bg-surface px-3.5 py-2 shadow-card'

/** Heights of the bars that stand for the sound in a voice message (the same for every recording: it is a picture, not the wave). */
const WAVE = [6, 11, 17, 9, 19, 13, 20, 10, 15, 7, 12, 6, 9, 14, 8]

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** One message the buyer gets, drawn as Messenger or Instagram show it. */
function Item({ item, empty }: { item: PreviewItem; empty: string }) {
  const { lang } = useSettings()
  const c = composerText[lang].preview
  if (item.kind === 'text') {
    return (
      <div data-qa="preview-text" className={cx(bubble, 'max-w-full')}>
        <p dir="auto" className="whitespace-pre-line break-words text-start text-label text-fg">
          {item.text.trim() ? item.text : <span className="text-fg-3">{empty}</span>}
        </p>
      </div>
    )
  }
  if (item.kind === 'voice') {
    return (
      <div data-qa="preview-voice" role="img" aria-label={c.voice(item.seconds)} className="flex items-center gap-2.5 rounded-bubble bg-surface px-3 py-2 shadow-card">
        <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-pill bg-accent text-on-accent">
          <Play size={14} fill="currentColor" />
        </span>
        <span aria-hidden="true" className="flex h-5 items-center gap-0.5">
          {WAVE.map((height, index) => (
            <span key={index} className="w-[3px] rounded-pill bg-line-strong" style={{ height }} />
          ))}
        </span>
        <span dir="ltr" aria-hidden="true" className="shrink-0 text-caption text-fg-3 tabular-nums">
          {clock(item.seconds)}
        </span>
      </div>
    )
  }
  if (item.kind === 'album') {
    return (
      <div data-qa="preview-album" role="group" aria-label={c.album(item.images.length)} className="grid w-full max-w-[260px] grid-cols-3 gap-1 overflow-hidden rounded-control">
        {item.images.map((src, index) => (
          <Picture key={`${index}-${src.length}`} src={src} lazy={false} className="aspect-square w-full" mark="w-1/2" />
        ))}
      </div>
    )
  }
  return (
    <div data-qa="preview-card" className="w-full max-w-[260px] overflow-hidden rounded-control border border-line bg-surface shadow-card">
      {item.image && <Picture src={item.image} lazy={false} className="aspect-[16/10] w-full" mark="w-[22%]" />}
      <div className="px-3 py-2.5">
        <p dir="auto" data-qa="preview-card-title" className="break-words text-start text-label text-fg">
          {item.title || <span className="text-fg-3">{empty}</span>}
        </p>
        {item.subtitle && (
          <p dir="auto" data-qa="preview-card-subtitle" className="mt-0.5 break-words text-start text-caption text-fg-3">
            {item.subtitle}
          </p>
        )}
      </div>
      {item.buttons.length > 0 && (
        <div className="flex flex-col border-t border-line">
          {item.buttons.map((label) => (
            <span key={label} dir="auto" data-qa="preview-button" className="border-b border-line px-3 py-2.5 text-center text-label text-accent-text last:border-b-0">
              {label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** A message and the quick replies under it. */
function Bubble({ bubble: message, empty }: { bubble: PreviewBubble; empty: string }) {
  return (
    <div data-qa="preview-message" className="flex min-w-0 flex-col items-start gap-1.5">
      <Item item={message.item} empty={empty} />
      {message.replies.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {message.replies.map((label) => (
            <span key={label} dir="auto" data-qa="preview-button" className="inline-flex min-h-8 max-w-full items-center rounded-pill border border-accent px-3 text-caption text-accent-text">
              <bdi className="truncate">{label}</bdi>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * What the customer sees: their comment, the page's reply (with their name when tagging), and the private message
 * as the buyer gets it: the first message, and what follows once they tap its button or write a first reply, on
 * Facebook or on Instagram (they differ). It follows the server's own rules (screens/compose.ts `previewOf`).
 */
export function ReplyPreview({ reply, tag, dm, state, order, className }: { reply: string; tag: boolean; dm: boolean; state: ComposerState; order: OrderForm | null; className?: string }) {
  const { t, lang } = useSettings()
  const c = composerText[lang].preview
  const app = useApp()
  const page = selectedPage(app)
  const pageName = page?.name ?? 'Welambot'
  const [chosen, setChosen] = useState<Platform | null>(null)
  const [stepChosen, setStepChosen] = useState<'first' | 'after'>('first')
  const platform: Platform = chosen ?? (page?.platform === 'instagram' ? 'instagram' : 'facebook')
  const empty = <span className="text-fg-3">{t.editor.previewEmpty}</span>
  const preview = previewOf(previewInput(state, order, platform))
  const hasAfter = preview.after.length > 0
  const step = hasAfter ? stepChosen : 'first'
  const body = (
    <>
      {step === 'first' && <Bubble bubble={preview.first} empty={t.editor.previewEmpty} />}
      {step === 'first' && preview.tap && (
        <p data-qa="preview-note" className="text-caption text-fg-3">
          {c.tapNote(preview.tap)}
        </p>
      )}
      {step === 'after' && preview.after.map((message, index) => <Bubble key={index} bubble={message} empty={t.editor.previewEmpty} />)}
      {platform === 'instagram' && (
        <p data-qa="preview-platform-note" className="text-caption text-fg-3">
          {c.instagramNote}
        </p>
      )}
    </>
  )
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
          <div className="flex flex-col gap-3 rounded-control border border-line bg-surface p-3.5" data-qa="preview-dm" data-platform={platform}>
            <p className="flex items-center gap-2 text-caption text-fg-3">
              <Send size={16} className="text-icon" />
              {t.editor.previewDm(t.editor.sampleName)}
            </p>
            {/* The platform's panel holds the step's tabs (when there is a second step) and the messages. */}
            <Tabs
              value={platform}
              onChange={(value) => {
                setChosen(value)
                setStepChosen('first')
              }}
              options={[
                { value: 'facebook', label: c.facebook },
                { value: 'instagram', label: c.instagram },
              ]}
              label={c.platform}
              qa="preview-platform"
            >
              {hasAfter ? (
                <Tabs
                  value={step}
                  onChange={setStepChosen}
                  options={[
                    { value: 'first', label: c.first },
                    { value: 'after', label: c.after },
                  ]}
                  label={t.editor.previewDm(t.editor.sampleName)}
                  qa="preview-step"
                  className="mt-3"
                >
                  <div className="mt-3 flex flex-col gap-2.5" data-qa="preview-messages" data-step={step}>
                    {body}
                  </div>
                </Tabs>
              ) : (
                <div className="mt-3 flex flex-col gap-2.5" data-qa="preview-messages" data-step={step}>
                  {body}
                </div>
              )}
            </Tabs>
          </div>
        )}
      </div>
    </section>
  )
}
