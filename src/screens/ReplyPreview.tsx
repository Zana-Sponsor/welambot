import { useState, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { ExternalLink, Heart, HeartActive, MessageCircle, Play, Send, ThumbsUp, ThumbsUpActive } from '../components/icons'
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

/** A message in the private chat: a bubble on the chat's grey ground. */
const bubble = 'min-w-0 rounded-bubble bg-surface px-3 py-1.5 shadow-button'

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
      <div data-qa="preview-voice" role="img" aria-label={c.voice(item.seconds)} className="flex items-center gap-2.5 rounded-bubble bg-surface px-3 py-2 shadow-button">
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
      <div data-qa="preview-album" role="group" aria-label={c.album(item.images.length)} className="grid w-full max-w-[260px] grid-cols-3 gap-0.5 overflow-hidden rounded-control">
        {item.images.map((src, index) => (
          <Picture key={`${index}-${src.length}`} src={src} lazy={false} className="aspect-square w-full" mark="w-1/2" />
        ))}
      </div>
    )
  }
  return (
    <div data-qa="preview-card" className="w-full max-w-[260px] overflow-hidden rounded-bubble border border-line bg-surface shadow-button">
      {item.image && <Picture src={item.image} lazy={false} className="aspect-[16/10] w-full" mark="w-[22%]" />}
      <div className="px-3 py-2">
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
            <span key={label} dir="auto" data-qa="preview-button" className="border-b border-line px-3 py-2 text-center text-label text-accent-text last:border-b-0">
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
            <span key={label} dir="auto" data-qa="preview-button" className="inline-flex min-h-7 max-w-full items-center rounded-pill border border-accent bg-surface px-3 text-caption text-accent-text">
              <bdi className="truncate">{label}</bdi>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * A word under a comment that can be pressed (Like, Reply), drawn as small as the platforms draw theirs. Its
 * touch area is a full control's (negative margins give the room back), so a finger still finds it.
 */
const LINK = '-mx-2 -my-2.5 inline-flex h-control min-w-control items-center justify-center rounded-mark text-caption transition-colors duration-100 hover:text-fg'

/** The sample post's likes before the preview's own: a number that reads as a real, small post's. */
const SAMPLE_LIKES = 12

/**
 * The row under a post where the platform has like, comment and share, with the post's counts as the platform
 * shows them (Facebook: over the row; Instagram: under it). Like works, and the count follows it; the other two
 * are drawn only.
 */
function PostActions({ platform, liked, onLike }: { platform: Platform; liked: boolean; onLike: () => void }) {
  const { lang } = useSettings()
  const c = composerText[lang].preview
  const likes = SAMPLE_LIKES + (liked ? 1 : 0)
  if (platform === 'instagram') {
    // Instagram: three outline icons at the start, no words; the likes in a line under them.
    return (
      <>
        <div className="flex items-center px-1">
          <button type="button" aria-pressed={liked} aria-label={c.like} onClick={onLike} data-qa="preview-like" className="inline-flex size-control items-center justify-center rounded-control hover:bg-subtle">
            {liked ? <HeartActive size={20} className="text-danger" /> : <Heart size={20} className="text-fg-2" />}
          </button>
          <span aria-hidden="true" className="inline-flex size-control items-center justify-center">
            <MessageCircle size={20} className="text-fg-2" />
          </span>
          <span aria-hidden="true" className="inline-flex size-control items-center justify-center">
            <Send size={20} className="text-fg-2" />
          </span>
        </div>
        <p data-qa="preview-likes" className="px-3 pb-1 text-caption text-fg tabular-nums">
          {c.likes(likes)}
        </p>
      </>
    )
  }
  const cell = 'flex h-control flex-1 items-center justify-center gap-1.5 text-caption'
  return (
    <>
      <p className="mx-3 flex items-center justify-between gap-3 pb-2 text-caption text-fg-3">
        <span data-qa="preview-likes" className="inline-flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" data-round="" className="inline-flex size-4 items-center justify-center rounded-pill bg-accent">
            <ThumbsUpActive size={10} className="text-on-accent" />
          </span>
          {likes}
        </span>
        <span>{c.comments}</span>
      </p>
      <div className="mx-3 flex border-y border-line">
        <button type="button" aria-pressed={liked} onClick={onLike} data-qa="preview-like" className={cx(cell, 'rounded-control transition-colors duration-100 hover:bg-subtle', liked ? 'text-accent-text' : 'text-fg-2')}>
          {liked ? <ThumbsUpActive size={16} className="text-accent dark:text-accent-text" /> : <ThumbsUp size={16} className="text-fg-2" />}
          {c.like}
        </button>
        <span aria-hidden="true" className={cx(cell, 'text-fg-2')}>
          <MessageCircle size={16} className="text-fg-2" />
          {c.comment}
        </span>
        <span aria-hidden="true" className={cx(cell, 'text-fg-2')}>
          <ExternalLink size={16} className="text-fg-2" />
          {c.share}
        </span>
      </div>
    </>
  )
}

/**
 * One comment of the thread. Facebook: a grey bubble with the name over the words, and Like · Reply · time under
 * it. Instagram: the name and the words on the page itself, time and Reply under them, a small heart at the end.
 */
function Comment({
  platform,
  avatar,
  name,
  time,
  liked,
  onLike,
  onReply,
  nested = false,
  children,
}: {
  platform: Platform
  avatar: ReactNode
  name: string
  time: string
  liked: boolean
  onLike: () => void
  onReply?: () => void
  nested?: boolean
  children: ReactNode
}) {
  const { lang } = useSettings()
  const c = composerText[lang].preview
  const reply = onReply ? (
    <button type="button" onClick={onReply} data-qa="preview-reply-link" className={cx(LINK, 'text-fg-2')}>
      {c.reply}
    </button>
  ) : (
    <span className="text-caption text-fg-3">{c.reply}</span>
  )
  if (platform === 'instagram') {
    return (
      <div className={cx('flex items-start gap-2.5', nested && 'ps-9')}>
        {avatar}
        <div className="min-w-0 flex-1">
          <p className="text-caption text-fg-2">
            <bdi>{name}</bdi>
          </p>
          {children}
          <p className="mt-0.5 flex items-center gap-3 text-caption text-fg-3">
            <span className="tabular-nums">{time}</span>
            {reply}
          </p>
        </div>
        <button type="button" aria-pressed={liked} aria-label={c.like} onClick={onLike} className="-m-2.5 inline-flex size-control shrink-0 items-center justify-center rounded-mark">
          {liked ? <HeartActive size={14} className="text-danger" /> : <Heart size={14} className="text-fg-3" />}
        </button>
      </div>
    )
  }
  return (
    <div className={cx('flex items-start gap-2', nested && 'ps-9')}>
      {avatar}
      <div className="min-w-0">
        <div className="inline-block max-w-full rounded-bubble bg-subtle px-3 py-1.5">
          <p className="text-caption text-fg-2">
            <bdi>{name}</bdi>
          </p>
          {children}
        </div>
        <p className="mt-0.5 flex items-center gap-3 ps-3 text-caption text-fg-3">
          <button type="button" aria-pressed={liked} onClick={onLike} className={cx(LINK, liked ? 'text-accent-text' : 'text-fg-2')}>
            {c.like}
          </button>
          {reply}
          <span className="tabular-nums">{time}</span>
          {/* Liked: the platform's small count, after the row's words. */}
          {liked && (
            <span aria-hidden="true" data-round="" className="inline-flex h-[18px] items-center gap-1 rounded-pill border border-line bg-surface pe-1.5 ps-0.5 text-[11px] leading-[14px] text-fg-2 shadow-button">
              <span className="inline-flex size-3.5 items-center justify-center rounded-pill bg-accent">
                <ThumbsUpActive size={9} className="text-on-accent" />
              </span>
              1
            </span>
          )}
        </p>
      </div>
    </div>
  )
}

/**
 * What the customer sees, drawn as the platform shows it: the page's post, a person's comment under it, the
 * page's reply to that comment (with their name when tagging), and, when one is sent, the private message as the
 * buyer gets it: the first message, and what follows once they tap its button or write a first reply. Facebook
 * and Instagram differ, so the preview has a tab for each; the message follows the server's own rules
 * (screens/compose.ts `previewOf`). Like and Reply work, as on the platform: Like marks the post or a comment
 * liked (what "like comments" does to a real one), and Reply under the person's comment shows the template's next
 * reply text, as each comment gets one of them at random.
 */
export function ReplyPreview({
  reply,
  replies,
  tag,
  dm,
  state,
  order,
  className,
  frame = true,
}: {
  reply: string
  /** Every reply text of the template that has words (the first one is `reply`). */
  replies?: readonly string[]
  tag: boolean
  dm: boolean
  state: ComposerState
  order: OrderForm | null
  className?: string
  /** A card of its own with its title (beside the form); false: bare, inside a row that already names it. */
  frame?: boolean
}) {
  const { t, lang } = useSettings()
  const c = composerText[lang].preview
  const app = useApp()
  const page = selectedPage(app)
  const pageName = page?.name ?? 'Welambot'
  const [chosen, setChosen] = useState<Platform | null>(null)
  const [stepChosen, setStepChosen] = useState<'first' | 'after'>('first')
  const [liked, setLiked] = useState({ post: false, comment: true, reply: false })
  const [turn, setTurn] = useState(0)
  const platform: Platform = chosen ?? (page?.platform === 'instagram' ? 'instagram' : 'facebook')
  const instagram = platform === 'instagram'
  const preview = previewOf(previewInput(state, order, platform))
  const hasAfter = preview.after.length > 0
  const step = hasAfter ? stepChosen : 'first'
  // The reply shown: the first one until Reply is pressed, then the next of those that have words, in turn.
  const texts = (replies ?? []).filter((text) => text.trim())
  const index = texts.length > 0 ? turn % texts.length : 0
  const shown = (texts[index] ?? reply).trim()
  const account = instagram && page?.handle ? page.handle : pageName
  const pageAvatar = (size: number) => <PageAvatar page={{ name: pageName, picture: page?.picture, platform: page?.platform }} size={size} />

  const messages = (
    <div className="mt-2.5 flex flex-col gap-2 rounded-control bg-subtle p-3" data-qa="preview-messages" data-step={step}>
      {step === 'first' && <Bubble bubble={preview.first} empty={t.editor.previewEmpty} />}
      {step === 'first' && preview.tap && (
        <p data-qa="preview-note" className="text-caption text-fg-3">
          {c.tapNote(preview.tap)}
        </p>
      )}
      {step === 'after' && preview.after.map((message, at) => <Bubble key={at} bubble={message} empty={t.editor.previewEmpty} />)}
      {instagram && (
        <p data-qa="preview-platform-note" className="text-caption text-fg-3">
          {c.instagramNote}
        </p>
      )}
    </div>
  )

  return (
    <section
      aria-labelledby={frame ? 'preview-title' : undefined}
      aria-label={frame ? undefined : t.editor.preview}
      data-qa="reply-preview"
      className={cx('overflow-hidden bg-surface', frame && 'rounded-card border border-line shadow-card', className)}
    >
      {frame && (
        <div className="px-3 pt-2.5">
          <h2 id="preview-title" className="text-label text-fg">
            {t.editor.preview}
          </h2>
          <p className="text-caption text-fg-3">{t.editor.previewHint}</p>
        </div>
      )}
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
        className="mt-1"
      >
        {/* The post, as the platform lays one out: who posted, the words, a picture, and its row of actions. */}
        <div data-qa="preview-post" data-platform={platform}>
          <div className="flex items-center gap-2.5 px-3 pt-3">
            {pageAvatar(32)}
            <div className="min-w-0 flex-1">
              <p className="break-words text-label text-fg">
                <bdi>{account}</bdi>
              </p>
              {!instagram && <p className="text-caption text-fg-3">{c.now}</p>}
            </div>
            <BrandMark brand={platform} size={18} className="shrink-0" />
          </div>
          {!instagram && (
            <p dir="auto" className="px-3 pt-2 text-start text-label text-fg">
              {c.post}
            </p>
          )}
          <div className={cx('mt-2.5', !instagram && 'mb-2')}>
            <Picture className={cx('w-full border-y border-line', instagram ? 'aspect-[16/9]' : 'aspect-[2.4/1]')} mark="w-[14%] min-w-6 max-w-10" />
          </div>
          <PostActions platform={platform} liked={liked.post} onLike={() => setLiked((was) => ({ ...was, post: !was.post }))} />
          {instagram && (
            <p dir="auto" className="px-3 text-start text-label text-fg">
              {c.post}
            </p>
          )}
        </div>

        {/* The comment and the page's reply to it. */}
        <div className="flex flex-col gap-2.5 px-3 pb-3 pt-3">
          <Comment
            platform={platform}
            avatar={<Avatar name={t.editor.sampleName} size={28} tone={1} />}
            name={t.editor.sampleName}
            time={t.notifications.minutesAgo(2)}
            liked={liked.comment}
            onLike={() => setLiked((was) => ({ ...was, comment: !was.comment }))}
            onReply={texts.length > 1 ? () => setTurn((n) => n + 1) : undefined}
          >
            <p className="text-label text-fg">{t.editor.sampleComment}</p>
          </Comment>
          <Comment platform={platform} avatar={pageAvatar(28)} name={account} time={c.now} liked={liked.reply} onLike={() => setLiked((was) => ({ ...was, reply: !was.reply }))} nested>
            <p dir={shown ? textDir(shown) : undefined} className="whitespace-pre-line break-words text-start text-label text-fg" data-qa="preview-reply">
              {tag && (
                <>
                  <bdi className="text-accent-text">{t.editor.sampleName}</bdi>{' '}
                </>
              )}
              {shown ? shown : <span className="text-fg-3">{t.editor.previewEmpty}</span>}
            </p>
          </Comment>
          {texts.length > 1 && (
            <p data-qa="preview-reply-turn" className="ps-9 text-caption text-fg-3">
              {c.replyOf(index + 1, texts.length)}
            </p>
          )}
        </div>

        {/* The private message: the chat as the buyer's app shows it. */}
        {dm && (
          <div className="border-t border-line px-3 pb-3 pt-2.5" data-qa="preview-dm" data-platform={platform}>
            <p className="flex items-center gap-2 text-caption text-fg-3">
              <Send size={14} className="shrink-0 text-icon" />
              {t.editor.previewDm(t.editor.sampleName)}
            </p>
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
                className="mt-1"
              >
                {messages}
              </Tabs>
            ) : (
              messages
            )}
          </div>
        )}
      </Tabs>
    </section>
  )
}
