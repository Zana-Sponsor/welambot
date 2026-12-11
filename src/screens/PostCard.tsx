import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ExternalLink, Heart, HeartActive, Info, MessageCircle, MessageCircleActive, ThumbsUp, ThumbsUpActive } from '../components/icons'
import { MediaArt } from '../components/MediaArt'
import { PageAvatar } from '../components/PageAvatar'
import { Switch, toast } from '../components/ui'
import { setAutoLike, togglePost, type Page, type Post } from '../data/store'
import { parseDate, type Messages } from '../i18n'
import { cx } from '../lib/cx'
import { buzz } from '../lib/motion'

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
 * A post's state (scheduled, on or off) and when it was published (or will be: its day and time), as its card and
 * the reply sheet say them: a day of this year without its year.
 */
export function postStateLine(t: Messages, post: Pick<Post, 'date' | 'scheduledAt' | 'active'>): { state: string; when: string } {
  const published = parseDate(post.date)
  const when = post.scheduledAt
    ? t.formatDayTime(new Date(post.scheduledAt))
    : published.getFullYear() === new Date().getFullYear()
      ? t.formatDay(published)
      : t.formatDate(published)
  return { state: post.scheduledAt ? t.media.scheduled : post.active ? t.card.active : t.card.inactive, when }
}

/** One action of the row under a post, as the platforms draw theirs: flat, its icon solid and blue when on. */
const ACTION = 'flex h-control min-w-0 items-center justify-center gap-2 px-2 text-label transition-colors duration-150 ease-soft hover:bg-subtle active:bg-tint'

/**
 * One post or reel, laid out as its platform shows it but kept to what matters here, on one 12px grid: the card's
 * sides 12px in. The header (the page's 40px picture, its name over the post's state and date in one quiet grey
 * line, the switch at the end; 12px above and under it); while Welambot (not its owner) has its replies off, why
 * and what to do, in a quiet line under the header; the picture across the card (a Facebook post of words
 * alone has none); then, where the platform has like, comment and share, this app's own three: comment likes on or
 * off in one click, the replies (one click away), and the post itself on the platform. The post's words and its
 * template are not shown (the words still name the picture and the switch for screen readers). Instagram: the
 * picture, then the actions. `canLike` false (an Instagram account whose business did not allow liking): no like.
 */
export const PostCard = memo(function PostCard({
  post,
  page,
  canLike = true,
}: {
  post: Post
  page: Pick<Page, 'name' | 'picture' | 'platform' | 'handle'>
  canLike?: boolean
}) {
  const { t } = useSettings()
  const { openOverlay } = useRouterActions()
  const instagram = page.platform === 'instagram'
  const { state, when } = postStateLine(t, post)
  const [likePop, endLikePop] = usePop(post.autoLike)
  const [replyPop, endReplyPop] = usePop(post.active)
  // Why Welambot turned its replies off (its plan ended, its template was deleted, its page has no plan), while off.
  const offReason = !post.active && post.offReason ? post.offReason : null

  const onToggle = () => {
    const result = togglePost(post.id)
    if (result === 'on') buzz('enable')
    else if (result === 'needsTemplate') openOverlay('reply', `${post.id}:activate`)
    else if (result === 'limit') toast(t.toast.limit)
    else if (result === 'noPlan') toast(t.toast.noPlan)
  }

  const Like = instagram ? Heart : ThumbsUp
  const LikeActive = instagram ? HeartActive : ThumbsUpActive
  const on = 'text-accent-text'
  const off = 'text-fg-2'

  // A Facebook post of words alone has no picture, so its card has no empty box either; a reel and every
  // Instagram post always have one (the Welambot mark holds its place until it arrives, or if it cannot).
  const hasPicture = instagram || post.type === 'reel' || Boolean(post.image)
  const art = <MediaArt type={post.type} label={post.caption} src={post.image} shape={instagram ? (post.type === 'reel' ? 'tall' : 'square') : post.type === 'reel' ? 'square' : 'wide'} />
  // A reel's picture is the way to watch it: one tap opens it across the window, playing.
  const picture: ReactNode = hasPicture && (
    <div data-qa="post-picture" className="border-y border-line">
      {post.type === 'reel' ? (
        <button
          type="button"
          data-qa="reel-play"
          aria-haspopup="dialog"
          aria-label={`${t.card.watchReel}: ${post.caption}`}
          onClick={() => openOverlay('reel', post.id)}
          className="group block w-full outline-offset-[-3px]"
        >
          {art}
        </button>
      ) : (
        art
      )}
    </div>
  )
  const actions: ReactNode = (
    <div className={cx('flex', !hasPicture && 'border-t border-line')}>
      {canLike && (
        <button
          type="button"
          aria-pressed={post.autoLike}
          onClick={() => {
            if (!post.autoLike) buzz('enable')
            setAutoLike(post.id, !post.autoLike)
          }}
          data-qa="auto-like"
          className={cx(ACTION, 'flex-1', post.autoLike ? on : off)}
        >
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
  return (
    <article
      data-qa="post-card"
      data-post={post.id}
      data-active={post.active}
      data-scheduled={post.scheduledAt ? 'true' : undefined}
      data-platform={instagram ? 'instagram' : 'facebook'}
      data-template={post.templateId ?? undefined}
      className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card"
    >
      <header className="flex items-center gap-3 p-3">
        <PageAvatar page={page} size={40} />
        <div className="min-w-0 flex-1">
          {/* One line: a long name ends in "…" (all of it on hover), so every card's header is one height. */}
          <p className="truncate text-body text-fg" title={instagram && page.handle ? page.handle : page.name}>
            <bdi>{instagram && page.handle ? page.handle : page.name}</bdi>
          </p>
          {/* Under the name, where the platform has the time: this post's state, then when it was (or will be)
              published; one quiet grey line, on or off alike (the switch says which at a glance). */}
          <p data-qa="post-state" className="flex flex-wrap items-center gap-x-1.5 text-caption text-fg-3">
            <span>{state}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{when}</span>
          </p>
        </div>
        <Switch checked={post.active} onChange={onToggle} label={`${t.card.toggle}: ${post.caption}`} qa="post-switch" />
      </header>
      {offReason && (
        <p data-qa="post-off-reason" data-reason={offReason} className="mx-3 mb-3 flex items-start gap-2 rounded-control bg-subtle px-3 py-2 text-caption text-fg-2">
          <Info size={16} className="mt-0.5 shrink-0 text-icon" />
          <span>{t.card.offReasons[offReason]}</span>
        </p>
      )}
      {picture}
      {actions}
    </article>
  )
})
