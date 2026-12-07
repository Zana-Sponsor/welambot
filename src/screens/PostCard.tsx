import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Clock, ExternalLink, Heart, HeartActive, LayoutTemplate, MessageCircle, MessageCircleActive, ThumbsUp, ThumbsUpActive } from '../components/icons'
import { MediaArt } from '../components/MediaArt'
import { PageAvatar } from '../components/PageAvatar'
import { CheckBadge, Switch, toast } from '../components/ui'
import { setAutoLike, togglePost, type Page, type Post } from '../data/store'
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

/** One action of the row under a post, as the platforms draw theirs: flat, its icon solid and blue when on. */
const ACTION = 'flex h-control min-w-0 items-center justify-center gap-2 px-2 text-label transition-colors duration-150 ease-soft hover:bg-subtle active:bg-tint'

/**
 * One post or reel, laid out as its platform shows it, so the owner recognises it at a glance, on one 12px grid:
 * the card's sides 12px in. Facebook: the header (the page's 40px picture, its name over the post's state and
 * date, the switch at the end; 12px above it, 8px under it), the words, the picture across the card 12px under
 * them (a post of words alone has none, as on Facebook); then, where Facebook counts reactions, the template
 * that answers it as a chip; then, where the platform has like, comment and share, this app's own three: comment
 * likes on or off in one click, the replies (one click away), and the post itself on the platform. Instagram: the
 * account, the picture (square; a reel taller), the actions, the words, then the template. The switch turns its
 * replies on or off; the tick shows what is on at a glance. `canLike` false (an Instagram account whose business
 * did not allow liking): no like.
 */
export const PostCard = memo(function PostCard({
  post,
  page,
  templateName,
  canLike = true,
}: {
  post: Post
  page: Pick<Page, 'name' | 'picture' | 'platform' | 'handle'>
  templateName: string | null
  canLike?: boolean
}) {
  const { t } = useSettings()
  const { openOverlay } = useRouterActions()
  const instagram = page.platform === 'instagram'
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

  const Like = instagram ? Heart : ThumbsUp
  const LikeActive = instagram ? HeartActive : ThumbsUpActive
  const on = 'text-accent-text'
  const off = 'text-fg-2'

  const words: ReactNode = (
    <p dir="auto" className={cx('px-3 text-start text-label text-fg', instagram ? 'line-clamp-2 pt-2.5' : 'line-clamp-3')}>
      {post.caption}
    </p>
  )
  // A Facebook post of words alone has no picture, so its card has no empty box either; a reel and every
  // Instagram post always have one (the Welambot mark holds its place until it arrives, or if it cannot).
  const hasPicture = instagram || post.type === 'reel' || Boolean(post.image)
  const picture: ReactNode = hasPicture && (
    <div data-qa="post-picture" className={cx('border-y border-line', !instagram && 'mt-3')}>
      <MediaArt type={post.type} label={post.caption} src={post.image} shape={instagram ? (post.type === 'reel' ? 'tall' : 'square') : post.type === 'reel' ? 'square' : 'wide'} />
    </div>
  )
  const actions: ReactNode = (
    <div className={cx('flex', instagram ? 'border-b border-line' : 'border-t border-line')}>
      {canLike && (
        <button type="button" aria-pressed={post.autoLike} onClick={() => setAutoLike(post.id, !post.autoLike)} data-qa="auto-like" className={cx(ACTION, 'flex-1', post.autoLike ? on : off)}>
          {post.autoLike ? (
            <LikeActive size={18} onAnimationEnd={endLikePop} className={cx('shrink-0 text-accent dark:text-accent-text', likePop && 'animate-pop')} />
          ) : (
            <Like size={18} className="shrink-0 text-icon" />
          )}
          <span className="min-w-0">{t.card.autoLike}</span>
        </button>
      )}
      <button type="button" onClick={() => openOverlay('reply', post.id)} aria-haspopup="dialog" data-qa="reply-button" className={cx(ACTION, 'flex-1', post.active ? on : off)}>
        {post.active ? (
          <MessageCircleActive size={18} onAnimationEnd={endReplyPop} className={cx('shrink-0 text-accent dark:text-accent-text', replyPop && 'animate-pop')} />
        ) : (
          <MessageCircle size={18} className="shrink-0 text-icon" />
        )}
        <span className="min-w-0">{t.card.reply}</span>
      </button>
      {/* Where the platform has "share": the post itself, on the platform (live posts have its address). */}
      {post.link && (
        <a
          href={post.link}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={instagram ? t.menu.openInstagram : t.card.openFacebook}
          title={instagram ? t.menu.openInstagram : t.card.openFacebook}
          data-qa="post-open"
          className={cx(ACTION, 'w-control shrink-0', off)}
        >
          <ExternalLink size={18} className="shrink-0 text-icon" />
        </a>
      )}
    </div>
  )
  // The template that answers it, as a chip where Facebook counts reactions: blue while the post replies, quiet
  // while it is off; none chosen yet, said quietly.
  const note: ReactNode = (
    <div data-qa="post-template" className={cx('flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 px-3', instagram ? 'pb-3 pt-2' : 'py-2')}>
      {templateName ? (
        <>
          <span className="text-caption text-fg-3">{t.card.templateLabel}</span>{' '}
          <span
            data-qa="post-template-chip"
            className={cx('inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-mark px-2.5 text-caption', post.active ? 'bg-tint text-accent-text' : 'bg-subtle text-fg-2')}
          >
            <LayoutTemplate size={14} className="shrink-0 text-icon" />
            <bdi className="truncate">{templateName}</bdi>
          </span>
        </>
      ) : (
        <span className="inline-flex h-7 items-center rounded-mark border border-dashed border-line-strong px-2.5 text-caption text-fg-3">{t.card.noTemplate}</span>
      )}
      {post.scheduledAt && post.active && <span className="text-caption text-fg-3">· {t.card.startsOnPublish}</span>}
    </div>
  )

  return (
    <article
      data-qa="post-card"
      data-post={post.id}
      data-active={post.active}
      data-scheduled={post.scheduledAt ? 'true' : undefined}
      data-platform={instagram ? 'instagram' : 'facebook'}
      className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card"
    >
      <header className="flex items-center gap-2.5 px-3 pb-2 pt-3">
        <PageAvatar page={page} size={40} />
        <div className="min-w-0 flex-1">
          <p className="break-words text-label text-fg">
            <bdi>{instagram && page.handle ? page.handle : page.name}</bdi>
          </p>
          {/* Under the name, where the platform has the time: this post's state, then when it was (or will be) published. */}
          <p className="flex flex-wrap items-center gap-x-1.5 text-caption text-fg-3">
            {post.scheduledAt ? (
              <>
                <Clock size={14} className="shrink-0 text-icon" />
                <span className="text-fg-2">{t.media.scheduled}</span>
                <span className="tabular-nums">{when}</span>
              </>
            ) : (
              <>
                {post.active && <CheckBadge size={14} />}
                <span className={post.active ? 'text-accent-text' : undefined}>{post.active ? t.card.active : t.card.inactive}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{when}</span>
              </>
            )}
          </p>
        </div>
        <Switch checked={post.active} onChange={onToggle} label={`${t.card.toggle}: ${post.caption}`} qa="post-switch" />
      </header>
      {instagram ? (
        <>
          <div className="mt-2">{picture}</div>
          {actions}
          {words}
          {note}
        </>
      ) : (
        <>
          {words}
          {picture}
          {note}
          {actions}
        </>
      )}
    </article>
  )
})
