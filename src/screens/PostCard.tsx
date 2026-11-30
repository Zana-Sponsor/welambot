import { memo, useEffect, useRef, useState } from 'react'
import { useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Clock, MessageCircle, MessageCircleActive, ThumbsUp, ThumbsUpActive } from '../components/icons'
import { MediaArt } from '../components/MediaArt'
import { CheckBadge, PRESS, Switch, toast } from '../components/ui'
import { setAutoLike, togglePost, type Post } from '../data/store'
import { parseDate } from '../i18n'
import { cx } from '../lib/cx'

/** True for one short animation when a value turns on (not when the card first appears already on). */
function usePop(on: boolean): [boolean, () => void] {
  const [pop, setPop] = useState(false)
  const previous = useRef(on)
  useEffect(() => {
    if (on && !previous.current) setPop(true)
    if (!on) setPop(false)
    previous.current = on
  }, [on])
  return [pop, () => setPop(false)]
}

/**
 * One post or reel: on/off in one click, comment likes in one click, replies one click away.
 * The tick shows what is on at a glance; the two actions are soft buttons that turn blue when on.
 * `canLike` false (an Instagram account whose business did not allow liking): replies only.
 */
export const PostCard = memo(function PostCard({ post, templateName, canLike = true }: { post: Post; templateName: string | null; canLike?: boolean }) {
  const { t } = useSettings()
  const { openOverlay } = useRouterActions()
  const published = parseDate(post.date)
  const when = post.scheduledAt
    ? t.formatDayTime(new Date(post.scheduledAt))
    : published.getFullYear() === new Date().getFullYear()
      ? t.formatDay(published)
      : t.formatDate(published)
  const [likePop, endLikePop] = usePop(post.autoLike)
  const [replyPop, endReplyPop] = usePop(post.active)

  const onToggle = () => {
    const result = togglePost(post.id)
    if (result === 'needsTemplate') openOverlay('reply', `${post.id}:activate`)
    else if (result === 'limit') toast(t.toast.limit)
    else if (result === 'noPlan') toast(t.toast.noPlan)
  }

  return (
    <article
      data-qa="post-card"
      data-post={post.id}
      data-active={post.active}
      data-scheduled={post.scheduledAt ? 'true' : undefined}
      className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card"
    >
      {/* The picture across the top, the same shape in every card; the rest in the middle under it. */}
      <MediaArt type={post.type} label={post.caption} src={post.image} banner />
      <div className="flex flex-1 flex-col items-center gap-3 p-4 text-center lg:p-5">
        {/* On/off beside its state, together in the middle: the switch, then ✓ (or the clock) and the words. */}
        <header className="flex min-h-11 max-w-full items-center justify-center gap-3">
          <Switch checked={post.active} onChange={onToggle} label={`${t.card.toggle}: ${post.caption}`} qa="post-switch" edge={false} />
          <p className="flex min-w-0 items-center gap-2 text-label">
            {post.scheduledAt ? (
              // Scheduled: the status and when it goes live on two lines, so the time is never cut off.
              <>
                <Clock size={18} className="shrink-0 text-icon" />
                <span className="min-w-0 text-start">
                  <span className="block text-fg">{t.media.scheduled}</span>
                  <span className="block text-caption text-fg-3 tabular-nums">{when}</span>
                </span>
              </>
            ) : (
              <>
                {post.active && <CheckBadge size={16} />}
                {/* One run of text, so the space either side of the dot is the same. */}
                <span className="min-w-0 truncate">
                  <span className={post.active ? 'text-accent-text' : 'text-fg-3'}>{post.active ? t.card.active : t.card.inactive}</span>
                  <span className="text-fg-3"> · {when}</span>
                </span>
              </>
            )}
          </p>
        </header>
        <div className="w-full flex-1">
          <p dir="auto" className="line-clamp-2 text-center text-body text-fg">
            {post.caption}
          </p>
          <p className="mt-1 line-clamp-2 text-caption text-fg-3">
            {templateName ? t.card.template(templateName) : t.card.noTemplate}
            {post.scheduledAt && post.active && ` · ${t.card.startsOnPublish}`}
          </p>
        </div>
      {/* Off: an outline button and icon. On: a soft blue button, the icon solid. */}
      {/* Two actions side by side; in a narrow card (a phone under 360px, three cards across a desktop) each
          shows its icon over its words, so no word is ever cut or wrapped. */}
      <div className={cx('@container grid w-full gap-2', canLike ? 'grid-cols-2' : 'grid-cols-1')}>
        {canLike && (
        <button
          type="button"
          aria-pressed={post.autoLike}
          onClick={() => setAutoLike(post.id, !post.autoLike)}
          data-qa="auto-like"
          className={cx(
            'flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-control border px-2 text-center text-label @max-[20rem]:h-14 @max-[20rem]:flex-col @max-[20rem]:gap-0.5 @max-[20rem]:text-caption',
            PRESS,
            post.autoLike ? 'border-transparent bg-tint text-accent-text' : 'border-line text-fg hover:bg-subtle',
          )}
        >
          {post.autoLike ? (
            <ThumbsUpActive size={20} onAnimationEnd={endLikePop} className={cx('shrink-0 text-accent dark:text-accent-text', likePop && 'animate-pop')} />
          ) : (
            <ThumbsUp size={20} className="shrink-0 text-icon" />
          )}
          {t.card.autoLike}
        </button>
        )}
        <button
          type="button"
          onClick={() => openOverlay('reply', post.id)}
          aria-haspopup="dialog"
          data-qa="reply-button"
          className={cx(
            'flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-control border px-2 text-center text-label @max-[20rem]:h-14 @max-[20rem]:flex-col @max-[20rem]:gap-0.5 @max-[20rem]:text-caption',
            PRESS,
            post.active ? 'border-transparent bg-tint text-accent-text' : 'border-line text-fg hover:bg-subtle',
          )}
        >
          {post.active ? (
            <MessageCircleActive size={20} onAnimationEnd={endReplyPop} className={cx('shrink-0 text-accent dark:text-accent-text', replyPop && 'animate-pop')} />
          ) : (
            <MessageCircle size={20} className="shrink-0 text-icon" />
          )}
          {t.card.reply}
        </button>
      </div>
      </div>
    </article>
  )
})
