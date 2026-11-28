import { useMemo, useState } from 'react'
import { useSettings } from '../app/settings'
import { buttonClass, EmptyState, inputClass, ScreenHeader, Tabs } from '../components/ui'
import { planInfo, selectedPage, useApp, type MediaType } from '../data/store'
import { formatNumber } from '../i18n'
import { cx } from '../lib/cx'
import { sortNewest } from './Home'
import { PostCard } from './PostCard'

type Filter = 'all' | 'active' | 'inactive'
const PAGE_SIZE = 6

/** Posts or reels of the selected page only: search, filter, and one-click on/off on each card. */
export function MediaScreen({ type }: { type: MediaType }) {
  const { t } = useSettings()
  const app = useApp()
  const page = selectedPage(app)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)
  const info = planInfo(app, page)
  const templateNames = useMemo(() => new Map(app.templates.map((tpl) => [tpl.id, tpl.name])), [app.templates])

  const all = useMemo(() => (page ? sortNewest(app.posts.filter((p) => p.pageId === page.id && p.type === type)) : []), [app.posts, page, type])
  const items = useMemo(() => {
    const q = query.trim().toLowerCase()
    return all.filter((p) => (filter === 'all' || (filter === 'active') === p.active) && (!q || p.caption.toLowerCase().includes(q)))
  }, [all, filter, query])
  if (!page) return null

  const title = type === 'post' ? t.nav.posts : t.nav.reels
  return (
    <div data-qa={`${type}s-screen`}>
      <ScreenHeader title={title} sub={<span className="tabular-nums">{t.media.usage(formatNumber(info.used), formatNumber(info.limit))}</span>} />
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setShown(PAGE_SIZE)
        }}
        placeholder={type === 'post' ? t.media.searchPosts : t.media.searchReels}
        aria-label={type === 'post' ? t.media.searchPosts : t.media.searchReels}
        data-qa="media-search"
        className={cx(inputClass(), 'mb-4 h-11')}
      />
      <Tabs
        value={filter}
        onChange={(value) => {
          setFilter(value)
          setShown(PAGE_SIZE)
        }}
        label={title}
        qa="media-filter"
        options={[
          { value: 'all', label: t.media.all },
          { value: 'active', label: t.media.active },
          { value: 'inactive', label: t.media.inactive },
        ]}
      />
      <div className="mt-4">
        {all.length === 0 ? (
          <EmptyState title={type === 'post' ? t.media.emptyPosts : t.media.emptyReels} />
        ) : items.length === 0 ? (
          <EmptyState title={t.media.noResults} />
        ) : (
          <div className={cx('grid gap-4', 'md:grid-cols-2 xl:grid-cols-3')}>
            {items.slice(0, shown).map((post) => (
              <PostCard key={post.id} post={post} templateName={post.templateId ? (templateNames.get(post.templateId) ?? null) : null} />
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
    </div>
  )
}
