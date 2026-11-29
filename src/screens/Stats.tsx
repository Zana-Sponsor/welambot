import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { DayChart } from '../components/DayChart'
import { Info, MessageCircle, MessagesSquare, Send, ThumbsUp, type IconComponent } from '../components/icons'
import { ScreenLoader } from '../components/Loader'
import { MediaArt } from '../components/MediaArt'
import { buttonClass, EmptyState, ScreenHeader, Tabs } from '../components/ui'
import { selectedPage, useApp, type Post } from '../data/store'
import { useStats, type PageStats, type StatsPeriod } from '../data/stats'
import { formatNumber } from '../i18n'
import { cx } from '../lib/cx'

/*
 * What Welambot did for the selected page over the last 30 or 7 days: the four figures that matter, replies
 * per day as columns (every value one tap away, or as a table), and the posts that answered most. A separate
 * download, fetched ahead like Plans.
 */

const percent = (part: number, whole: number) => (whole > 0 ? formatNumber(Math.round((part / whole) * 100)) : '0')

function Figure({ icon: Icon, label, value, foot, tone, qa }: { icon: IconComponent; label: string; value: string; foot: string; tone?: 'warn'; qa: string }) {
  return (
    <div data-qa={qa} className="min-w-0 rounded-card border border-line bg-surface p-4 shadow-card">
      <dt className="flex items-center gap-2.5 text-label text-fg-2">
        <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-control bg-tint">
          <Icon size={17} className="text-icon" />
        </span>
        <span className="min-w-0 break-words">{label}</span>
      </dt>
      <dd data-qa="figure-value" className="mt-3 text-display-sm text-fg tabular-nums">
        {value}
      </dd>
      <dd data-tone={tone} className={cx('mt-0.5 text-caption', tone === 'warn' ? 'text-warn' : 'text-fg-3')}>
        {foot}
      </dd>
    </div>
  )
}

function TopPosts({ stats, posts }: { stats: PageStats; posts: readonly Post[] }) {
  const { t } = useSettings()
  const byId = new Map(posts.map((post) => [post.id, post]))
  if (stats.posts.length === 0) return null
  return (
    <section aria-labelledby="top-posts-title" className="rounded-card border border-line bg-surface shadow-card">
      <h2 id="top-posts-title" className="flex min-h-14 items-center border-b border-line px-4 text-title-sm text-fg sm:px-5">
        {t.stats.topPosts}
      </h2>
      <ol data-qa="stats-posts" className="divide-y divide-line">
        {stats.posts.map((row, index) => {
          const post = byId.get(row.postId)
          return (
            <li key={row.postId} data-qa="stats-post" className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <span className="w-6 shrink-0 text-center text-label text-fg-3 tabular-nums">{formatNumber(index + 1)}</span>
              <div className="w-12 shrink-0 overflow-hidden rounded-mark">
                <MediaArt seed={post?.art ?? index} type={post?.type ?? 'post'} label={post?.caption ?? t.stats.post} src={post?.image} thumb />
              </div>
              <p dir="auto" className="line-clamp-2 min-w-0 flex-1 text-start text-label text-fg">
                {post?.caption || t.stats.post}
              </p>
              <p className="shrink-0 text-end">
                <span className="block text-body text-fg tabular-nums">{formatNumber(row.replied)}</span>
                <span className="block text-caption text-fg-3">{t.stats.replied}</span>
              </p>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function StatsBody({ stats }: { stats: PageStats }) {
  const { t } = useSettings()
  const app = useApp()
  const { totals } = stats
  return (
    <div className="mt-5 flex flex-col gap-4">
      <dl data-qa="stats-figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure qa="figure-comments" icon={MessagesSquare} label={t.stats.comments} value={formatNumber(totals.comments)} foot={t.stats.commentsFoot} />
        <Figure qa="figure-replied" icon={MessageCircle} label={t.stats.replied} value={formatNumber(totals.replied)} foot={t.stats.replyRate(percent(totals.replied, totals.comments))} />
        <Figure qa="figure-liked" icon={ThumbsUp} label={t.stats.liked} value={formatNumber(totals.liked)} foot={t.stats.replyRate(percent(totals.liked, totals.comments))} />
        <Figure
          qa="figure-messaged"
          icon={Send}
          label={t.stats.messaged}
          value={formatNumber(totals.messaged)}
          foot={totals.notMessaged > 0 ? t.stats.notSent(formatNumber(totals.notMessaged)) : t.stats.replyRate(percent(totals.messaged, totals.comments))}
          tone={totals.notMessaged > 0 ? 'warn' : undefined}
        />
      </dl>
      {totals.notMessaged > 0 && (
        <p data-qa="stats-message-note" className="flex items-start gap-2.5 rounded-card border border-line bg-surface px-4 py-3 text-label text-fg-2">
          <Info size={18} className="mt-0.5 shrink-0 text-icon" />
          <span>{t.stats.messageNote}</span>
        </p>
      )}
      <section aria-labelledby="stats-chart-title" className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
        <DayChart
          data={stats.daily.map((day) => ({ day: day.day, value: day.replied }))}
          title={t.stats.chartTitle}
          format={formatNumber}
          heading={
            <h2 id="stats-chart-title" className="text-title-sm text-fg">
              {t.stats.chartTitle}
            </h2>
          }
          labels={{ day: t.stats.day, value: t.stats.replied, showTable: t.stats.showTable, showChart: t.stats.showChart, empty: t.stats.emptyTitle }}
          extra={{ label: t.stats.comments, cell: (index) => formatNumber(stats.daily[index]?.comments ?? 0), tip: (index) => `${t.stats.comments}: ${formatNumber(stats.daily[index]?.comments ?? 0)}` }}
          qa="stats-chart"
        />
      </section>
      <TopPosts stats={stats} posts={app.posts} />
    </div>
  )
}

export function StatsScreen({ period }: { period: StatsPeriod }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate } = useRouterActions()
  const page = selectedPage(app)
  const { status, stats, retry } = useStats(page?.id ?? '', period, app.posts)
  if (!page) return null

  let body
  if (!stats && status === 'loading') body = <ScreenLoader label={t.common.loading} className="mt-5 rounded-card border border-line bg-surface py-16" />
  else if (!stats) {
    body = (
      <div className="mt-5">
        <EmptyState
          title={t.stats.failed}
          action={
            <button type="button" onClick={retry} data-qa="stats-retry" className={buttonClass('secondary')}>
              {t.stats.retry}
            </button>
          }
        />
      </div>
    )
  } else if (stats.totals.comments === 0) {
    body = (
      <div data-qa="stats-empty" className="mt-5">
        <EmptyState
          title={t.stats.emptyTitle}
          body={t.stats.emptyBody}
          action={
            <Link to="/posts" className={buttonClass('primary')}>
              {t.stats.emptyAction}
            </Link>
          }
        />
      </div>
    )
  } else body = <StatsBody stats={stats} />

  return (
    <div data-qa="stats-screen" data-period={period}>
      <ScreenHeader title={t.stats.title} sub={<bdi>{page.name}</bdi>} />
      <Tabs
        value={String(period) as '30' | '7'}
        onChange={(value) => navigate(value === '7' ? '/stats/week' : '/stats', { replace: true })}
        label={t.stats.title}
        qa="stats-period"
        options={[
          { value: '30', label: t.stats.period30 },
          { value: '7', label: t.stats.period7 },
        ]}
      />
      {body}
    </div>
  )
}
