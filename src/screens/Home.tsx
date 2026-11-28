import { useMemo, useState } from 'react'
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
  const text = info.status === 'ending' ? t.plan.ending(info.daysLeft) : info.status === 'expired' ? t.plan.expired : t.plan.none
  return (
    <span
      data-qa="plan-status"
      className={cx('inline-flex h-7 shrink-0 items-center rounded-pill px-3 text-label', info.status === 'ending' ? 'bg-warn-tint text-warn' : 'bg-danger-tint text-danger')}
    >
      {text}
    </span>
  )
}

/** Plan name, status, end date and how many of the page's slots are in use. */
export function PlanCard({ page, info, showAction = true }: { page: Page; info: PlanInfo; showAction?: boolean }) {
  const { t } = useSettings()
  const running = info.status === 'active' || info.status === 'ending'
  const percent = info.limit > 0 ? Math.min(100, (info.used / info.limit) * 100) : 0
  const note =
    info.status === 'none' ? t.plan.noneText : info.status === 'expired' ? t.plan.expiredText : info.status === 'ending' ? t.plan.endingText(info.daysLeft) : null
  // Phones: label and value on one line. From md: a label above its value, side by side.
  const row = 'flex items-center justify-between gap-3 border-t border-line pt-3 md:block md:border-0 md:pt-0'
  const label = 'text-label text-fg-2 md:text-caption md:text-fg-3'
  const value = 'text-label text-fg md:mt-0.5 md:text-body'

  return (
    <Card qa="plan-card" className="p-4 md:px-5">
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:gap-x-10 md:gap-y-4">
        <div className="min-w-0 md:min-w-[200px]">
          <p className="text-caption text-fg-3">
            {t.plan.title} · <bdi>{page.name}</bdi>
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="truncate text-title-sm text-fg">{info.pkg ? t.packages[info.pkg.id] : t.plan.none}</p>
            <StatusBadge info={info} />
          </div>
        </div>
        {info.endsAt && (
          <dl className={row}>
            <dt className={label}>{t.plan.endsOn}</dt>
            <dd className={value}>{t.formatDate(parseDate(info.endsAt))}</dd>
          </dl>
        )}
        {running && (
          <div className="border-t border-line pt-3 md:min-w-[220px] md:flex-1 md:border-0 md:pt-0">
            <dl className="flex items-center justify-between gap-3">
              <dt className={label}>{t.plan.activePosts}</dt>
              <dd className="text-label text-fg tabular-nums md:text-body" data-qa="plan-usage">
                {t.common.usage(formatNumber(info.used), formatNumber(info.limit))}
              </dd>
            </dl>
            <div aria-hidden="true" className="mt-2 h-2 overflow-hidden rounded-pill bg-tint">
              <div className="h-full rounded-pill bg-accent" style={{ width: `${percent.toFixed(1)}%` }} />
            </div>
          </div>
        )}
        {showAction && (
          <div className="pt-1 md:ms-auto md:pt-0">
            <Link to="/plans" data-qa="plan-action" className={buttonClass(info.status === 'active' ? 'secondary' : 'primary')}>
              {info.status === 'active' ? t.plan.viewPlans : t.plan.buy}
            </Link>
          </div>
        )}
      </div>
      {note && <p className={cx('mt-4 text-label', info.status === 'ending' ? 'text-warn' : 'text-danger')}>{note}</p>}
    </Card>
  )
}

export function sortNewest<T extends { date: string; id: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : b.date.localeCompare(a.date)))
}

/** Welcome, the page's plan and status, and its newest posts and reels. No numbers to read. */
export function HomeScreen() {
  const { t } = useSettings()
  const app = useApp()
  const { openOverlay } = useRouterActions()
  const page = selectedPage(app)
  const [tab, setTab] = useState<MediaType>('post')
  // Whole rows only: 3 cards in one column, 4 in two, 6 in three.
  const wide = useMediaQuery('(min-width: 1280px)')
  const medium = useMediaQuery('(min-width: 768px)')
  const count = wide ? 6 : medium ? 4 : 3
  const info = planInfo(app, page)
  const templateNames = useMemo(() => new Map(app.templates.map((tpl) => [tpl.id, tpl.name])), [app.templates])
  const latest = useMemo(
    () => (page ? sortNewest(app.posts.filter((p) => p.pageId === page.id && p.type === tab)).slice(0, count) : []),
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
            <Link to={tab === 'post' ? '/posts' : '/reels'} data-qa="see-all" className="inline-flex min-h-11 items-center px-2 text-label text-accent-text hover:underline">
              {t.common.seeAll}
            </Link>
          }
        >
          {t.home.latest}
        </SectionTitle>
        <Tabs
          value={tab}
          onChange={setTab}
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
