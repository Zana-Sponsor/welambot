import { useEffect } from 'react'
import { useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { DayChart } from '../components/DayChart'
import { Info, MessageCircle, MessagesSquare, Send, ThumbsUp, type IconComponent } from '../components/icons'
import { Bone, SKELETON_CARD } from '../components/Skeleton'
import { MediaArt } from '../components/MediaArt'
import { EmptyNote, ScreenHeader, Tabs } from '../components/ui'
import { selectedPage, useApp, type Post, type Template } from '../data/store'
import { prefetchStats, topicKey, useStats, type PageStats, type StatCounts, type StatsPeriod } from '../data/stats'
import { formatNumber } from '../i18n'
import { EMPTY } from '../i18n/empty'
import { statsText } from '../i18n/stats'
import { cx } from '../lib/cx'

/*
 * What Welambot did for the selected page over the last 30 or 7 days: the four figures that matter, replies
 * per day as columns (every value one tap away, or as a table), and the posts that answered most. A separate
 * download, fetched ahead like Plans.
 */

const percent = (part: number, whole: number) => (whole > 0 ? formatNumber(Math.round((part / whole) * 100)) : '0')

/** A question's name, from its key: the app's name for its kind, or the owner's for their own (gone: said so). */
function useTopicName(templates: readonly Template[]) {
  const { lang } = useSettings()
  const w = statsText[lang]
  const own = new Map(templates.flatMap((template) => (template.topics ?? []).filter((topic) => topic.kind === 'custom').map((topic) => [topicKey(topic), topic.name] as const)))
  return (key: string) => (key.startsWith('c:') ? own.get(key) || w.removedTopic : (w.topics[key as keyof typeof w.topics] ?? w.removedTopic))
}

/** What a post's (or the page's) comments asked, most first. */
const askedOf = (counts: StatCounts) =>
  Object.entries(counts.topics ?? {})
    .filter(([, count]) => count > 0)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))

/**
 * What the comments asked about: each question of the templates, as a share of the comments (a comment may ask
 * more than one). Bars of one colour, their numbers written beside them.
 */
function Asked({ stats, templates }: { stats: PageStats; templates: readonly Template[] }) {
  const { lang } = useSettings()
  const w = statsText[lang]
  const name = useTopicName(templates)
  const rows: [string, string, number][] = askedOf(stats.totals).map(([key, count]) => [key, name(key), count])
  if (!rows.length) return null
  const most = Math.max(...rows.map(([, , count]) => count))
  return (
    <section aria-labelledby="stats-asked-title" data-qa="stats-asked" className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
      <h2 id="stats-asked-title" className="text-body text-fg">
        {w.askedTitle}
      </h2>
      <p className="mt-0.5 text-caption text-fg-3">{w.askedHint}</p>
      <ul className="mt-4 flex flex-col gap-3.5">
        {rows.map(([key, label, count]) => (
          <li key={key} data-qa="asked-row" data-key={key}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-label text-fg">
                <bdi>{label}</bdi>
              </span>
              <span className="shrink-0 text-label text-fg-2 tabular-nums">
                {formatNumber(count)}
                <span className="text-fg-3"> · {w.share(percent(count, stats.totals.comments))}</span>
              </span>
            </div>
            <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-pill bg-subtle">
              <div className="h-full bg-accent" style={{ width: `${Math.max(2, (count / most) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Figure({ icon: Icon, label, value, foot, tone, qa }: { icon: IconComponent; label: string; value: string; foot: string; tone?: 'warn'; qa: string }) {
  return (
    <div data-qa={qa} className="min-w-0 rounded-card border border-line bg-surface p-4 shadow-card">
      <dt className="flex items-center gap-2.5 text-label text-fg-2">
        <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-control bg-tint">
          <Icon size={17} className="text-icon" />
        </span>
        <span className="min-w-0 break-words">{label}</span>
      </dt>
      <dd data-qa="figure-value" className="mt-3 text-title text-fg tabular-nums">
        {value}
      </dd>
      <dd data-tone={tone} className={cx('mt-0.5 text-caption', tone === 'warn' ? 'text-warn' : 'text-fg-3')}>
        {foot}
      </dd>
    </div>
  )
}

function TopPosts({ stats, posts, templates }: { stats: PageStats; posts: readonly Post[]; templates: readonly Template[] }) {
  const { lang } = useSettings()
  const w = statsText[lang]
  const name = useTopicName(templates)
  const byId = new Map(posts.map((post) => [post.id, post]))
  if (stats.posts.length === 0) return null
  return (
    <section aria-labelledby="top-posts-title" className="rounded-card border border-line bg-surface shadow-card">
      <h2 id="top-posts-title" className="flex min-h-13 items-center border-b border-line px-4 text-body text-fg sm:px-5">
        {w.topPosts}
      </h2>
      <ol data-qa="stats-posts" className="divide-y divide-line">
        {stats.posts.map((row, index) => {
          const post = byId.get(row.postId)
          return (
            <li key={row.postId} data-qa="stats-post" className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <span className="w-6 shrink-0 text-center text-label text-fg-3 tabular-nums">{formatNumber(index + 1)}</span>
              <div className="w-12 shrink-0 overflow-hidden rounded-mark">
                <MediaArt type={post?.type ?? 'post'} label={post?.caption ?? w.post} src={post?.image} thumb />
              </div>
              <div className="min-w-0 flex-1">
                <p dir="auto" className="line-clamp-2 text-start text-label text-fg [overflow-wrap:anywhere]">
                  {post?.caption || w.post}
                </p>
                {/* What this post's comments asked most. */}
                {askedOf(row).length > 0 && (
                  <p data-qa="post-asked" className="mt-0.5 truncate text-caption text-fg-3">
                    {askedOf(row)
                      .slice(0, 2)
                      .map(([key, count]) => `${name(key)} ${formatNumber(count)}`)
                      .join(' · ')}
                  </p>
                )}
              </div>
              <p className="shrink-0 text-end">
                <span className="block text-label text-fg tabular-nums">{formatNumber(row.replied)}</span>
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
        <p data-qa="stats-message-note" className="flex items-start gap-2.5 rounded-card border border-line bg-surface px-4 py-3 text-label text-fg-2 shadow-card">
          <Info size={18} className="mt-0.5 shrink-0 text-icon" />
          <span>{w.messageNote}</span>
        </p>
      )}
      <section aria-labelledby="stats-chart-title" className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-5">
        <DayChart
          data={stats.daily.map((day) => ({ day: day.day, value: day.replied }))}
          title={w.chartTitle}
          format={formatNumber}
          heading={
            <h2 id="stats-chart-title" className="text-body text-fg">
              {w.chartTitle}
            </h2>
          }
          labels={{ day: w.day, value: w.replied, showTable: w.showTable, showChart: w.showChart, empty: w.emptyTitle }}
          extra={{ label: w.comments, cell: (index) => formatNumber(stats.daily[index]?.comments ?? 0), tip: (index) => `${w.comments}: ${formatNumber(stats.daily[index]?.comments ?? 0)}` }}
          qa="stats-chart"
        />
      </section>
      <Asked stats={stats} templates={app.templates} />
      <TopPosts stats={stats} posts={app.posts} templates={app.templates} />
    </div>
  )
}

/** The statistics on their way (as Stats draws them): four figures, then the chart's card. */
function FiguresSkeleton({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" aria-label={label} data-qa="stats-loading" className={cx('flex flex-col gap-4', className)}>
      <div aria-hidden="true" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className={cx('p-4', SKELETON_CARD)}>
            <span className="flex items-center gap-2.5">
              <Bone className="size-8 shrink-0 rounded-control" />
              <Bone className="h-3 w-1/2" />
            </span>
            <Bone className="mt-4 h-6 w-2/5" />
            <Bone className="mt-2 h-3 w-3/5" />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className={cx('p-4 sm:p-5', SKELETON_CARD)}>
        <Bone className="h-3.5 w-1/3" />
        <Bone className="mt-5 h-40 w-full rounded-control" />
      </div>
    </div>
  )
}

export function StatsScreen({ period }: { period: StatsPeriod }) {
  const { t, lang } = useSettings()
  const w = statsText[lang]
  const app = useApp()
  const { navigate } = useRouterActions()
  const page = selectedPage(app)
  const { status, stats, before, retry } = useStats(page?.id ?? '', period, app.posts, app.templates)
  const pageId = page?.id ?? ''
  // Live: the other period's figures, fetched once these are here (its tab is the likely next tap).
  useEffect(() => {
    if (status === 'ready') prefetchStats(pageId, period === 30 ? 7 : 30)
  }, [status, pageId, period])
  if (!page) return null

  let body
  // Another period on its way: the figures shown until now stay in view, faded, until it comes; the first time,
  // the shapes of the figures and the chart.
  if (!stats && status === 'loading' && before && before.totals.comments > 0)
    body = (
      <div aria-busy="true" className="pointer-events-none opacity-50">
        <StatsBody stats={before} />
      </div>
    )
  else if (!stats && status === 'loading') body = <FiguresSkeleton label={t.common.loading} className="mt-5" />
  else if (!stats) body = <EmptyNote qa="stats-failed" text={EMPTY.statsFailed} retry={{ onClick: retry, qa: 'stats-retry' }} className="mt-5" />
  else if (stats.totals.comments === 0) body = <EmptyNote qa="stats-empty" text={EMPTY.stats} className="mt-5" />
  else body = <StatsBody stats={stats} />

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
      >
        {body}
      </Tabs>
    </div>
  )
}
