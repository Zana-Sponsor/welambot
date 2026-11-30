import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { DayChart } from '../components/DayChart'
import { ChartColumn, Info, MessageCircle, MessagesSquare, Send, ThumbsUp, type IconComponent } from '../components/icons'
import { ScreenLoader } from '../components/Loader'
import { MediaArt } from '../components/MediaArt'
import { buttonClass, EmptyState, ScreenHeader, Tabs } from '../components/ui'
import { selectedPage, useApp, type Post } from '../data/store'
import { useStats, type PageStats, type StatsPeriod } from '../data/stats'
import { formatNumber } from '../i18n'
import { statsText } from '../i18n/stats'
import { cx } from '../lib/cx'

/*
 * What Welambot did for the selected page over the last 30 or 7 days: the four figures that matter, replies
 * per day as columns (every value one tap away, or as a table), and the posts that answered most. A separate
 * download, fetched ahead like Plans.
 */

const percent = (part: number, whole: number) => (whole > 0 ? formatNumber(Math.round((part / whole) * 100)) : '0')

function Figure({ icon: Icon, label, value, foot, tone, qa }: { icon: IconComponent; label: string; value: string; foot: string; tone?: 'warn'; qa: string }) {
  return (
    // The sign, the figure's name, the number and its note, one under the other in the middle of the tile.
    <div data-qa={qa} className="flex min-w-0 flex-col items-center rounded-card border border-line bg-surface p-4 text-center shadow-card lg:p-5">
      <dt className="flex flex-col items-center gap-2 text-label text-fg-2">
        <span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-control bg-tint">
          <Icon size={18} className="text-icon" />
        </span>
        <span className="min-w-0 break-words">{label}</span>
      </dt>
      <dd data-qa="figure-value" className="mt-2 text-display-sm text-fg tabular-nums">
        {value}
      </dd>
      <dd data-tone={tone} className={cx('mt-0.5 text-caption', tone === 'warn' ? 'text-warn' : 'text-fg-3')}>
        {foot}
      </dd>
    </div>
  )
}

function TopPosts({ stats, posts }: { stats: PageStats; posts: readonly Post[] }) {
  const { lang } = useSettings()
  const w = statsText[lang]
  const byId = new Map(posts.map((post) => [post.id, post]))
  if (stats.posts.length === 0) return null
  return (
    <section aria-labelledby="top-posts-title" className="rounded-card border border-line bg-surface shadow-card">
      <h2 id="top-posts-title" className="flex min-h-14 items-center justify-center border-b border-line px-4 text-center text-title-sm text-fg sm:px-5">
        {w.topPosts}
      </h2>
      <ol data-qa="stats-posts" className="divide-y divide-line">
        {stats.posts.map((row, index) => {
          const post = byId.get(row.postId)
          return (
            // Its place and picture at the start, its words in the middle, its replies at the end: the two sides
            // are as wide, so the words sit in the row's middle.
            <li key={row.postId} data-qa="stats-post" className="grid grid-cols-[5.25rem_minmax(0,1fr)_5.25rem] items-center gap-3 px-4 py-3 sm:px-5">
              <span className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-center text-label text-fg-3 tabular-nums">{formatNumber(index + 1)}</span>
                <span className="block w-12 shrink-0 overflow-hidden rounded-mark">
                  <MediaArt type={post?.type ?? 'post'} label={post?.caption ?? w.post} src={post?.image} thumb />
                </span>
              </span>
              <p dir="auto" className="line-clamp-2 min-w-0 text-center text-label text-fg">
                {post?.caption || w.post}
              </p>
              <p className="text-center">
                <span className="block text-body text-fg tabular-nums">{formatNumber(row.replied)}</span>
                <span className="block text-caption text-fg-3">{w.replied}</span>
              </p>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function StatsBody({ stats }: { stats: PageStats }) {
  const { lang } = useSettings()
  const w = statsText[lang]
  const app = useApp()
  const { totals } = stats
  return (
    <div className="mt-5 flex flex-col gap-4">
      <dl data-qa="stats-figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure qa="figure-comments" icon={MessagesSquare} label={w.comments} value={formatNumber(totals.comments)} foot={w.commentsFoot} />
        <Figure qa="figure-replied" icon={MessageCircle} label={w.replied} value={formatNumber(totals.replied)} foot={w.replyRate(percent(totals.replied, totals.comments))} />
        <Figure qa="figure-liked" icon={ThumbsUp} label={w.liked} value={formatNumber(totals.liked)} foot={w.replyRate(percent(totals.liked, totals.comments))} />
        <Figure
          qa="figure-messaged"
          icon={Send}
          label={w.messaged}
          value={formatNumber(totals.messaged)}
          foot={totals.notMessaged > 0 ? w.notSent(formatNumber(totals.notMessaged)) : w.replyRate(percent(totals.messaged, totals.comments))}
          tone={totals.notMessaged > 0 ? 'warn' : undefined}
        />
      </dl>
      {totals.notMessaged > 0 && (
        <p data-qa="stats-message-note" className="flex flex-col items-center gap-1.5 rounded-card border border-line bg-surface px-4 py-3.5 text-center text-label text-fg-2">
          <Info size={18} className="shrink-0 text-icon" />
          <span className="max-w-prose">{w.messageNote}</span>
        </p>
      )}
      <section aria-labelledby="stats-chart-title" className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
        <DayChart
          data={stats.daily.map((day) => ({ day: day.day, value: day.replied }))}
          title={w.chartTitle}
          format={formatNumber}
          heading={
            <h2 id="stats-chart-title" className="text-title-sm text-fg">
              {w.chartTitle}
            </h2>
          }
          labels={{ day: w.day, value: w.replied, showTable: w.showTable, showChart: w.showChart, empty: w.emptyTitle }}
          extra={{ label: w.comments, cell: (index) => formatNumber(stats.daily[index]?.comments ?? 0), tip: (index) => `${w.comments}: ${formatNumber(stats.daily[index]?.comments ?? 0)}` }}
          qa="stats-chart"
        />
      </section>
      <TopPosts stats={stats} posts={app.posts} />
    </div>
  )
}

export function StatsScreen({ period }: { period: StatsPeriod }) {
  const { t, lang } = useSettings()
  const w = statsText[lang]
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
          title={w.failed}
          action={
            <button type="button" onClick={retry} data-qa="stats-retry" className={buttonClass('secondary')}>
              {w.retry}
            </button>
          }
        />
      </div>
    )
  } else if (stats.totals.comments === 0) {
    body = (
      <div data-qa="stats-empty" className="mt-5">
        <EmptyState
          icon={ChartColumn}
          title={w.emptyTitle}
          body={w.emptyBody}
          action={
            <Link to="/posts" className={buttonClass('secondary')}>
              {w.emptyAction}
            </Link>
          }
        />
      </div>
    )
  } else body = <StatsBody stats={stats} />

  return (
    <div data-qa="stats-screen" data-period={period}>
      <ScreenHeader title={w.title} sub={<bdi>{page.name}</bdi>} />
      <Tabs
        value={String(period) as '30' | '7'}
        onChange={(value) => navigate(value === '7' ? '/stats/week' : '/stats', { replace: true })}
        label={w.title}
        qa="stats-period"
        options={[
          { value: '30', label: w.period30 },
          { value: '7', label: w.period7 },
        ]}
      />
      {body}
    </div>
  )
}
