import { useEffect, useMemo, useRef, useState } from 'react'
import { mediaPath, useRouterActions, type MediaFilter } from '../app/router'
import { useSettings } from '../app/settings'
import { Clapperboard, FileText, Search } from '../components/icons'
import { buttonClass, EmptyState, inputClass, ScreenHeader, Tabs, toast } from '../components/ui'
import { activeCount, deactivateAll, planInfo, postsState, restoreActive, selectedPage, useApp, type MediaType, type Post } from '../data/store'
import { isUnlimited } from '../data/catalog'
import { formatNumber } from '../i18n'
import { cx } from '../lib/cx'
import { sortNewest } from './Home'
import { PostsWaiting, Reconnect } from './LiveBits'
import { PostCard } from './PostCard'

const PAGE_SIZE = 6

/** Active and inactive are published posts; scheduled ones are not live yet, whatever their switch. */
export function matchesFilter(post: Post, filter: MediaFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'scheduled') return Boolean(post.scheduledAt)
  return !post.scheduledAt && post.active === (filter === 'active')
}

/**
 * Turns every post and reel of the page off with one tap: a quiet blue link at the end of the line under Posts'
 * title that counts the posts on (the same link as Home's “See all”: 14/22, 8px either side, a 40px place to tap
 * kept inside the 22px line). Shown only while something is on; Undo in the message covers a slip.
 */
function TurnOffAll({ pageId }: { pageId: string }) {
  const { t } = useSettings()
  return (
    <button
      type="button"
      data-qa="deactivate-all"
      onClick={() => {
        const ids = deactivateAll(pageId)
        toast(t.toast.allDeactivated(ids.length), {
          label: t.common.undo,
          run: () => toast(t.toast.restored(restoreActive(ids))),
        })
      }}
      className="-my-2.25 -ms-2 inline-flex min-h-control items-center rounded-control px-2 text-label text-accent-text hover:bg-tint active:bg-tint"
    >
      {t.media.turnOffAll}
    </button>
  )
}

/** Posts or reels of the selected page only: search, a status filter with its own address, and one-click on/off. */
export function MediaScreen({ type, filter }: { type: MediaType; filter: MediaFilter }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate } = useRouterActions()
  const page = selectedPage(app)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const [shown, setShown] = useState(PAGE_SIZE)
  useEffect(() => setShown(PAGE_SIZE), [filter])
  const info = planInfo(app, page)
  const templateNames = useMemo(() => new Map(app.templates.map((tpl) => [tpl.id, tpl.name])), [app.templates])

  const all = useMemo(() => (page ? sortNewest(app.posts.filter((p) => p.pageId === page.id && p.type === type)) : []), [app.posts, page, type])
  const items = useMemo(() => {
    const q = query.trim().toLowerCase()
    return all.filter((p) => matchesFilter(p, filter) && (!q || p.caption.toLowerCase().includes(q)))
  }, [all, filter, query])
  const loading = postsState(app, page?.id)
  if (!page) return null

  const title = type === 'post' ? t.nav.posts : t.nav.reels
  return (
    <div data-qa={`${type}s-screen`}>
      <ScreenHeader
        title={title}
        sub={
          // What is on, then (Posts, while something is) the way to turn it all off.
          <span className="flex flex-wrap items-center gap-x-1.5">
            <span className="tabular-nums">{isUnlimited(info.limit) ? t.media.usageUnlimited(formatNumber(info.used)) : t.media.usage(formatNumber(info.used), formatNumber(info.limit))}</span>
            {type === 'post' && activeCount(app, page.id) > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <TurnOffAll pageId={page.id} />
              </>
            )}
          </span>
        }
      />
      {__LIVE__ && <Reconnect page={page} />}
      <input
        ref={search}
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setShown(PAGE_SIZE)
        }}
        placeholder={type === 'post' ? t.media.searchPosts : t.media.searchReels}
        aria-label={type === 'post' ? t.media.searchPosts : t.media.searchReels}
        data-qa="media-search"
        className={cx(inputClass(), 'mb-4 h-control')}
      />
      <Tabs
        value={filter}
        onChange={(value) => navigate(mediaPath(type, value), { replace: true })}
        label={title}
        qa="media-filter"
        options={[
          { value: 'all', label: t.media.all },
          { value: 'active', label: t.media.active },
          { value: 'inactive', label: t.media.inactive },
          { value: 'scheduled', label: t.media.scheduled },
        ]}
      >
        <div className="mt-4">
          {__LIVE__ && loading !== 'ready' ? (
            <PostsWaiting state={loading} pageId={page.id} instagram={page.platform === 'instagram'} />
          ) : all.length === 0 ? (
            <EmptyState
              icon={type === 'post' ? FileText : Clapperboard}
              title={type === 'post' ? t.media.emptyPosts : t.media.emptyReels}
              body={type === 'post' ? t.media.emptyPostsBody : t.media.emptyReelsBody}
            />
          ) : items.length === 0 && query.trim() ? (
            <EmptyState
              icon={Search}
              title={t.media.noResults}
              body={t.media.noResultsBody}
              action={{
                label: t.media.clearSearch,
                onClick: () => {
                  setQuery('')
                  search.current?.focus()
                },
                qa: 'search-clear',
              }}
            />
          ) : items.length === 0 ? (
            // Nothing with this status (no word searched): the way back to all of them.
            <EmptyState
              icon={type === 'post' ? FileText : Clapperboard}
              title={t.media.noResults}
              body={t.media.noneInFilter}
              action={{ label: t.common.seeAll, onClick: () => navigate(mediaPath(type, 'all'), { replace: true }), qa: 'filter-clear' }}
            />
          ) : (
            <div className="grid items-start gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
              {items.slice(0, shown).map((post) => (
                <PostCard key={post.id} post={post} page={page} templateName={post.templateId ? (templateNames.get(post.templateId) ?? null) : null} canLike={page?.canLike !== false} />
              ))}
            </div>
          )}
          {items.length > shown && (
            <div className="mt-6 flex justify-center">
              <button type="button" onClick={() => setShown((n) => n + PAGE_SIZE)} data-qa="load-more" className={buttonClass('secondary', 'min-w-40')}>
                {t.common.loadMore}
              </button>
            </div>
          )}
        </div>
      </Tabs>
    </div>
  )
}
