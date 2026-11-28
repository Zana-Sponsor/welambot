import { adminPath, Link, useRouterActions } from '../../app/router'
import { useSettings } from '../../app/settings'
import { formatNumber } from '../../i18n'
import { CircleCheck, Power, Server } from '../../components/icons'
import { buttonClass } from '../../components/ui'
import { cx } from '../../lib/cx'
import { admin } from './api'
import { DayColumns } from './Chart'
import { ListState, Panel, SectionHeader, StatTile, StatusPill, useLoad, useMoney } from './kit'
import { useAdminText } from './text'

/*
 * The first thing a super admin sees: this month's sales as the one big number, then today, waiting
 * orders, running plans, customers and the last day's errors and security events (each opens its
 * section), whether the app is open, the server's health, and the last seven days of sales.
 */

function uptime(seconds: number, a: ReturnType<typeof useAdminText>): string {
  const days = Math.floor(seconds / 86400)
  if (days >= 1) return a.time.days(days)
  const hours = Math.floor(seconds / 3600)
  if (hours >= 1) return a.time.hours(hours)
  return a.time.minutes(Math.max(1, Math.floor(seconds / 60)))
}

export function OverviewSection() {
  const { t } = useSettings()
  const a = useAdminText()
  const money = useMoney()
  const { navigate } = useRouterActions()
  const overview = useLoad(() => admin.overview(), 'overview')
  const data = overview.data

  return (
    <>
      <SectionHeader
        title={a.sections.overview}
        action={
          <button type="button" onClick={overview.reload} data-qa="admin-refresh" className={buttonClass('secondary')}>
            {a.common.refresh}
          </button>
        }
      />
      <ListState loading={overview.loading && !data} error={data ? null : overview.error} empty={false} emptyText="" onRetry={overview.reload}>
        {data && (
          <div data-qa="admin-overview" className={cx('flex flex-col gap-4 transition-opacity duration-150', overview.loading && 'opacity-60')}>
            <div className="grid gap-4 lg:grid-cols-3">
              <section aria-labelledby="hero-label" className="rounded-card border border-line bg-surface p-5 shadow-card lg:col-span-1">
                <h2 id="hero-label" className="text-label text-fg-2">
                  {a.overview.hero}
                </h2>
                <p data-qa="admin-hero" className="mt-2 text-display-lg text-fg">
                  <bdi>{formatNumber(data.sales.thisMonth.amount)}</bdi>
                  <span className="ms-2 text-title text-fg-2">{t.common.currency}</span>
                </p>
                <p className="mt-1 text-label text-fg-3">{a.overview.heroSub(data.sales.thisMonth.count)}</p>
                <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4">
                  <div>
                    <p className="text-caption text-fg-3">{a.sales.today}</p>
                    <p className="mt-0.5 text-title-sm text-fg">
                      <bdi>{money(data.sales.today.amount)}</bdi>
                    </p>
                  </div>
                  <div>
                    <p className="text-caption text-fg-3">{a.sales.all}</p>
                    <p className="mt-0.5 text-title-sm text-fg">
                      <bdi>{money(data.sales.all.amount)}</bdi>
                    </p>
                  </div>
                </div>
              </section>
              <Panel title={a.overview.week} className="lg:col-span-2" action={<Link to={adminPath('sales')} className="inline-flex h-11 items-center text-label text-accent-text hover:underline">{a.overview.seeSales}</Link>}>
                <div className="px-4 pb-4 sm:px-5">
                  <DayColumns data={data.sales.byDay} title={a.overview.week} qa="admin-week-chart" />
                </div>
              </Panel>
            </div>

            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatTile
                label={a.overview.waiting}
                value={formatNumber(data.sales.pending.count)}
                sub={a.overview.waitingSub(money(data.sales.pending.amount))}
                tone={data.sales.pending.count > 0 ? 'warn' : undefined}
                onClick={() => navigate(`${adminPath('orders')}?status=pending`)}
                qa="admin-tile-waiting"
              />
              <StatTile
                label={a.overview.activePlans}
                value={formatNumber(data.pages.active)}
                sub={a.overview.activePlansSub(data.pages.expired)}
                onClick={() => navigate(`${adminPath('pages')}?plan=active`)}
                qa="admin-tile-plans"
              />
              <StatTile
                label={a.overview.customers}
                value={formatNumber(data.users.customers)}
                sub={a.overview.customersSub(data.users.suspended)}
                onClick={() => navigate(adminPath('accounts'))}
                qa="admin-tile-customers"
              />
              <StatTile
                label={a.overview.errors}
                value={formatNumber(data.logs.errors24h)}
                sub={`${a.overview.last24h} · ${a.overview.security}: ${formatNumber(data.logs.security24h)}`}
                tone={data.logs.errors24h > 0 ? 'bad' : undefined}
                onClick={() => navigate(`${adminPath('logs')}?tab=${data.logs.errors24h > 0 ? 'error' : 'security'}`)}
                qa="admin-tile-errors"
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <Panel qa="admin-app-card">
                <div className="flex items-start gap-4 p-4 sm:p-5">
                  <span aria-hidden="true" data-round="" data-tone={data.app.open ? 'good' : 'bad'} className={cx('inline-flex size-11 shrink-0 items-center justify-center rounded-full', data.app.open ? 'bg-tint text-accent-text' : 'bg-danger-tint text-danger')}>
                    <Power size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-title-sm text-fg">{data.app.open ? a.overview.appOpen : a.overview.appClosed}</h2>
                    <p className="mt-0.5 text-label text-fg-2">{data.app.open ? a.overview.appOpenText : a.overview.appClosedText}</p>
                    {!data.app.open && data.app.message && (
                      <p className="mt-2 border-s-2 border-line-strong ps-3 text-label text-fg">
                        <bdi>{data.app.message}</bdi>
                      </p>
                    )}
                  </div>
                  <Link to={adminPath('app')} className={buttonClass('secondary', 'shrink-0')}>
                    {a.overview.manage}
                  </Link>
                </div>
              </Panel>
              <Panel qa="admin-server-card">
                <div className="flex items-start gap-4 p-4 sm:p-5">
                  <span aria-hidden="true" data-round="" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-subtle text-icon">
                    <Server size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-title-sm text-fg">{a.overview.server}</h2>
                      <StatusPill tone={data.server.db === 'up' ? 'good' : 'bad'} icon={data.server.db === 'up' ? CircleCheck : undefined} qa="admin-db-status">
                        {a.overview.database}: {data.server.db === 'up' ? a.overview.dbUp : a.overview.dbDown}
                      </StatusPill>
                    </div>
                    <dl className="mt-3 grid grid-cols-3 gap-3">
                      <div className="min-w-0">
                        <dt className="text-caption text-fg-3">{a.overview.release}</dt>
                        <dd className="mt-0.5 break-words text-label tabular-nums text-fg" dir="ltr">
                          {data.server.release.slice(0, 7)}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-caption text-fg-3">{a.overview.uptime}</dt>
                        <dd className="mt-0.5 break-words text-label tabular-nums text-fg">{uptime(data.server.uptimeSeconds, a)}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-caption text-fg-3">{a.overview.memory}</dt>
                        <dd className="mt-0.5 break-words text-label tabular-nums text-fg" dir="ltr">
                          {formatNumber(data.server.memoryMb)} MB
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </Panel>
            </div>
          </div>
        )}
      </ListState>
    </>
  )
}
