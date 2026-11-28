import { useMemo } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { buttonClass, Card, CheckBadge, ScreenHeader, SectionTitle, Tabs } from '../components/ui'
import { planInfo, selectedPage, useApp, type MediaType, type Page, type PlanInfo } from '../data/store'
import { formatNumber, parseDate } from '../i18n'
import { cx } from '../lib/cx'
import { useMediaQuery } from '../lib/hooks'
import { PostCard } from './PostCard'

export function StatusBadge({ info }: { info: PlanInfo }) {
  const { t } = useSettings()
  if (info.status === 'active') {
    return (
      <span data-qa="plan-status" className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-pill bg-tint pe-3 ps-1.5 text-label text-accent-text">
        <CheckBadge size={14} />
        {t.plan.active}
      </span>
    )
  }
  const text = info.status === 'ending' ? t.plan.endingSoon : info.status === 'expired' ? t.plan.expired : t.plan.none
  return (
    <span
      data-qa="plan-status"
      className={cx('inline-flex h-7 shrink-0 items-center rounded-pill px-3 text-label', info.status === 'ending' ? 'bg-warn-tint text-warn' : 'bg-danger-tint text-danger')}
    >
      {text}
    </span>
  )
}

/**
 * The page's plan at a glance. On top: the plan, its status and the one action. Below: the two figures that
 * matter, time left and posts in use. And when something needs attention, one line saying what happens next.
 */
export function PlanCard({ page, info, showAction = true }: { page: Page; info: PlanInfo; showAction?: boolean }) {
  const { t } = useSettings()
  const running = info.status === 'active' || info.status === 'ending'
  const percent = info.limit > 0 ? Math.min(100, (info.used / info.limit) * 100) : 0
  const note = info.status === 'none' ? t.plan.noneText : info.status === 'expired' ? t.plan.expiredText : info.status === 'ending' ? t.plan.endingText : null
  const label = 'text-caption text-fg-3'
  const figure = 'mt-1 text-title tabular-nums'

  return (
    <Card qa="plan-card">
      <div className="flex items-center gap-4 p-4">
        <div className="min-w-0 flex-1">
          <p className={label}>
            {t.plan.title} · <bdi>{page.name}</bdi>
          </p>
          {info.pkg ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <p className="text-title text-fg">{t.packages[info.pkg.id]}</p>
              <StatusBadge info={info} />
            </div>
          ) : (
            // No plan: the name itself is the status, so it is not said twice.
            <p data-qa="plan-status" className="mt-1 text-title text-fg">
              {t.plan.none}
            </p>
          )}
        </div>
        {showAction && (
          <Link to="/plans" data-qa="plan-action" className={buttonClass(info.status === 'active' ? 'secondary' : 'primary')}>
            {info.status === 'active' ? t.plan.viewPlans : t.plan.buy}
          </Link>
        )}
      </div>
      {running && info.endsAt && (
        <dl className="grid grid-cols-2 border-t border-line">
          <div className="p-4">
            <dt className={label}>{t.plan.timeLeft}</dt>
            <dd data-qa="plan-days" className={cx(figure, info.status === 'ending' ? 'text-warn' : 'text-fg')}>
              {info.daysLeft === 0 ? t.plan.today : t.plan.days(info.daysLeft)}
            </dd>
            <dd className="mt-0.5 text-caption text-fg-3">{t.plan.until(t.formatDate(parseDate(info.endsAt)))}</dd>
          </div>
          <div className="border-s border-line p-4">
            <dt className={label}>{t.plan.activePosts}</dt>
            <dd className={cx(figure, 'text-fg')} data-qa="plan-usage">
              {t.common.usage(formatNumber(info.used), formatNumber(info.limit))}
            </dd>
            <dd aria-hidden="true" className="mt-2.5 h-1.5 overflow-hidden rounded-pill bg-tint">
              <div className="h-full rounded-pill bg-accent" style={{ width: `${percent.toFixed(1)}%` }} />
            </dd>
          </div>
        </dl>
      )}
      {note && (
        <p data-qa="plan-note" className={cx('border-t border-line px-4 py-3 text-label', info.status === 'ending' ? 'bg-warn-tint text-warn' : 'bg-danger-tint text-danger')}>
          {note}
        </p>
      )}
    </Card>
  )
}

export function sortNewest<T extends { date: string; id: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : b.date.localeCompare(a.date)))
}

/** Welcome, the page's plan and status, and its newest posts and reels. No numbers to read. */
export function HomeScreen({ tab }: { tab: MediaType }) {
  const { t } = useSettings()
  const app = useApp()
  const { navigate, openOverlay } = useRouterActions()
  const page = selectedPage(app)
  // Whole rows only: 3 cards in one column, 4 in two, 6 in three.
  const wide = useMediaQuery('(min-width: 1280px)')
  const medium = useMediaQuery('(min-width: 768px)')
  const count = wide ? 6 : medium ? 4 : 3
  const info = planInfo(app, page)
  const templateNames = useMemo(() => new Map(app.templates.map((tpl) => [tpl.id, tpl.name])), [app.templates])
  const latest = useMemo(
    // Published only: scheduled posts wait in Posts and Reels until they go live.
    () => (page ? sortNewest(app.posts.filter((p) => p.pageId === page.id && p.type === tab && !p.scheduledAt)).slice(0, count) : []),
    [app.posts, page, tab, count],
  )
  if (!page || !app.session) return null

  return (
    <div data-qa="home">
      <ScreenHeader
        title={t.home.welcome(app.session.firstName)}
        sub={
          <button type="button" onClick={() => openOverlay('pages')} data-qa="home-page-switch" className="-mx-1 inline-flex min-h-11 items-center gap-1 px-1 text-label text-accent-text hover:underline">
            <bdi>{t.home.page(page.name)}</bdi>
            <span aria-hidden="true">·</span>
            {t.menu.switchPage}
          </button>
        }
      />
      <PlanCard page={page} info={info} />
      <section aria-labelledby="latest-title" className="mt-8">
        <SectionTitle
          id="latest-title"
          action={
            <Link to={tab === 'post' ? '/posts' : '/reels'} data-qa="see-all" className="-me-2 inline-flex min-h-11 items-center px-2 text-label text-accent-text hover:underline">
              {t.common.seeAll}
            </Link>
          }
        >
          {t.home.latest}
        </SectionTitle>
        <Tabs
          value={tab}
          onChange={(value) => navigate(value === 'post' ? '/home' : '/home/reels', { replace: true })}
          label={t.home.latest}
          qa="home-tabs"
          options={[
            { value: 'post', label: t.nav.posts },
            { value: 'reel', label: t.nav.reels },
          ]}
        />
        {latest.length === 0 ? (
          <p className="mt-4 rounded-card border border-dashed border-line-strong px-4 py-10 text-center text-label text-fg-2">
            {tab === 'post' ? t.media.emptyPosts : t.media.emptyReels}
          </p>
        ) : (
          <div className={cx('mt-4 grid gap-4', 'md:grid-cols-2 xl:grid-cols-3')}>
            {latest.map((post) => (
              <PostCard key={post.id} post={post} templateName={post.templateId ? (templateNames.get(post.templateId) ?? null) : null} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
