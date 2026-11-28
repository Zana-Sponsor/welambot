import { memo, useEffect, useRef, useState } from 'react'
import { useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Clock, MessageCircle, MessageCircleActive, ThumbsUp, ThumbsUpActive } from '../components/icons'
import { MediaArt } from '../components/MediaArt'
import { CheckBadge, Switch, toast } from '../components/ui'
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
 * The tick shows what is on at a glance.
 */
export const PostCard = memo(function PostCard({ post, templateName }: { post: Post; templateName: string | null }) {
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
      <header className="flex min-h-14 items-center gap-2 px-4">
        <p className="flex min-w-0 flex-1 items-center gap-2 text-label">
          {post.scheduledAt ? (
            // Scheduled: the status and when it goes live on two lines, so the time is never cut off.
            <>
              <Clock size={18} className="shrink-0 text-icon" />
              <span className="min-w-0">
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
        <Switch checked={post.active} onChange={onToggle} label={`${t.card.toggle}: ${post.caption}`} qa="post-switch" />
      </header>
      {/* Phones: a thumbnail beside the caption keeps the card short. Wider screens: the image on top. */}
      <div className="flex flex-1 gap-3 px-4 pb-4 md:flex-col md:gap-0 md:p-0">
        <div className="w-[88px] shrink-0 overflow-hidden rounded-control md:w-full md:rounded-none">
          <MediaArt seed={post.art} type={post.type} label={post.caption} />
        </div>
        <div className="min-w-0 flex-1 md:px-4 md:pb-3 md:pt-3">
          <p dir="auto" className="line-clamp-3 text-start text-body text-fg md:line-clamp-2">
            {post.caption}
          </p>
          <p className="mt-1 line-clamp-2 text-caption text-fg-3">
            {templateName ? t.card.template(templateName) : t.card.noTemplate}
            {post.scheduledAt && post.active && ` · ${t.card.startsOnPublish}`}
          </p>
        </div>
      </div>
      {/* Off: an outline icon. On: the icon turns solid and icon and text turn blue. */}
      <div className="grid grid-cols-2 border-t border-line">
        <button
          type="button"
          aria-pressed={post.autoLike}
          onClick={() => setAutoLike(post.id, !post.autoLike)}
          data-qa="auto-like"
          className={cx(
            'flex h-12 items-center justify-center gap-2 text-label transition-colors duration-100 hover:bg-subtle active:bg-tint',
            post.autoLike ? 'text-accent-text' : 'text-fg',
          )}
        >
          {post.autoLike ? (
            <ThumbsUpActive size={20} onAnimationEnd={endLikePop} className={cx('shrink-0 text-accent dark:text-accent-text', likePop && 'animate-pop')} />
          ) : (
            <ThumbsUp size={20} className="shrink-0 text-icon" />
          )}
          {t.card.autoLike}
        </button>
        <button
          type="button"
          onClick={() => openOverlay('reply', post.id)}
          aria-haspopup="dialog"
          data-qa="reply-button"
          className={cx(
            'flex h-12 items-center justify-center gap-2 border-s border-line text-label transition-colors duration-100 hover:bg-subtle active:bg-tint',
            post.active ? 'text-accent-text' : 'text-fg',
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
    </article>
  )
})
