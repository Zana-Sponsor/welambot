import { useState, type ReactNode } from 'react'
import { Activity, Bug, ChevronDown, ShieldAlert, UserRound } from '../../components/icons'
import { Tabs } from '../../components/ui'
import { cx } from '../../lib/cx'
import { admin, type AuditEntry, type LogEvent, type People } from './api'
import { ListState, LoadMore, Panel, personName, SectionHeader, useDates, usePaged, When } from './kit'
import { useAdminText, type LogTab } from './text'

/*
 * The logs: server errors (with the request id the visitor was given), security events (wrong passwords,
 * floods, refused requests), customers' activity, and every admin's change with what it changed. Newest
 * first; each entry opens to its details. Passwords and cookies are never logged.
 */

const TABS: readonly LogTab[] = ['error', 'security', 'activity', 'admin']

const initialTab = (): LogTab => {
  const tab = new URLSearchParams(window.location.search).get('tab')
  return TABS.find((name) => name === tab) ?? 'error'
}

export function LogsSection() {
  const a = useAdminText()
  const [tab, setTab] = useState<LogTab>(initialTab)
  return (
    <>
      <SectionHeader title={a.sections.logs} />
      <Tabs label={a.sections.logs} value={tab} onChange={setTab} qa="admin-log-tabs" options={TABS.map((value) => ({ value, label: a.logs.tabs[value] }))}>
        <p className="mt-4 text-label text-fg-2">{a.logs.hints[tab]}</p>
        <div className="mt-4">{tab === 'admin' ? <AuditList /> : <EventList key={tab} kind={tab} />}</div>
      </Tabs>
    </>
  )
}

const ICONS = { error: Bug, security: ShieldAlert, activity: Activity }

function EventList({ kind }: { kind: 'error' | 'security' | 'activity' }) {
  const a = useAdminText()
  const list = usePaged(async (before) => {
    const page = await admin.logs(kind, before)
    return { items: page.events, next: page.next, people: page.people }
  }, kind)
  const Icon = ICONS[kind]
  return (
    <Panel qa="admin-log" className="overflow-hidden">
      <ListState framed loading={list.state === 'loading'} error={list.state === 'failed' ? list.error : null} empty={list.items.length === 0} emptyText={a.logs.empty[kind]} emptyBody={a.logs.emptyBody} onRetry={list.reload}>
        <ul className="divide-y divide-line">
          {list.items.map((event) => (
            <LogRow
              key={event.id}
              icon={<Icon size={18} className={cx(kind === 'error' ? 'text-danger' : kind === 'security' ? 'text-warn' : 'text-icon')} />}
              tone={kind === 'error' ? 'bad' : kind === 'security' ? 'warn' : undefined}
              title={a.actions[event.action] ?? event.action}
              at={event.at}
              who={event.userId ? personName(list.people, event.userId, a) : null}
              ip={event.ip}
              details={<EventDetails event={event} people={list.people} />}
            />
          ))}
        </ul>
        {list.next && (
          <div className="px-5 pb-5">
            <LoadMore next={list.next} busy={list.state === 'more'} onMore={list.more} />
          </div>
        )}
      </ListState>
    </Panel>
  )
}

function AuditList() {
  const a = useAdminText()
  const list = usePaged(async (before) => {
    const page = await admin.audit(before)
    return { items: page.entries, next: page.next, people: page.people }
  }, 'audit')
  return (
    <Panel qa="admin-log" className="overflow-hidden">
      <ListState framed loading={list.state === 'loading'} error={list.state === 'failed' ? list.error : null} empty={list.items.length === 0} emptyText={a.logs.empty.admin} emptyBody={a.logs.emptyBody} onRetry={list.reload}>
        <ul className="divide-y divide-line">
          {list.items.map((entry) => (
            <LogRow
              key={entry.id}
              icon={<UserRound size={18} className="text-icon" />}
              title={a.actions[entry.action] ?? entry.action}
              at={entry.at}
              who={personName(list.people, entry.actorId, a)}
              ip={entry.ip}
              target={entry.target ? (list.people[entry.target]?.name ?? null) : null}
              details={<AuditDetails entry={entry} />}
            />
          ))}
        </ul>
        {list.next && (
          <div className="px-5 pb-5">
            <LoadMore next={list.next} busy={list.state === 'more'} onMore={list.more} />
          </div>
        )}
      </ListState>
    </Panel>
  )
}

function LogRow({ icon, tone, title, at, who, ip, target, details }: { icon: ReactNode; tone?: 'bad' | 'warn'; title: string; at: string; who: string | null; ip: string | null; target?: string | null; details: ReactNode }) {
  return (
    <li data-qa="log-row">
      <details className="group">
        <summary className="flex min-h-16 cursor-pointer list-none items-start gap-3 px-5 py-3 transition-colors duration-150 ease-soft hover:bg-subtle [&::-webkit-details-marker]:hidden">
          {/* Its kind's mark, level with the first line (no circle round it). */}
          <span aria-hidden="true" className="mt-0.5 inline-flex shrink-0" data-tone={tone}>
            {icon}
          </span>
          {/* Addresses (who, what) have no spaces: they break anywhere rather than widen a phone's page. */}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <span className="block text-label text-fg">
              {title}
              {target && (
                <>
                  {' · '}
                  <bdi>{target}</bdi>
                </>
              )}
            </span>
            <span className="mt-0.5 flex flex-wrap gap-x-2 text-caption text-fg-3">
              <When iso={at} />
              {who && (
                <span>
                  · <bdi>{who}</bdi>
                </span>
              )}
              {ip && (
                <span>
                  ·{' '}
                  <bdi dir="ltr" className="tabular-nums">
                    {ip}
                  </bdi>
                </span>
              )}
            </span>
          </span>
          <ChevronDown size={18} className="mt-0.5 shrink-0 text-icon transition-transform duration-200 ease-soft group-open:rotate-180" />
        </summary>
        <div className="border-t border-line bg-subtle px-5 py-3">{details}</div>
      </details>
    </li>
  )
}

function Pairs({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 text-caption sm:grid-cols-[max-content_minmax(0,1fr)]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-fg-3">{label}</dt>
          <dd className="min-w-0 break-words text-fg" dir="auto">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

const show = (value: unknown): string => {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value)
}

function detailRows(details: Record<string, unknown>, skip: readonly string[] = []): [string, ReactNode][] {
  return Object.entries(details)
    .filter(([key]) => !skip.includes(key))
    .map(([key, value]) => [key, <span key={key} dir="auto" className="text-caption">{show(value)}</span>])
}

function EventDetails({ event, people }: { event: LogEvent; people: People }) {
  const a = useAdminText()
  const dates = useDates()
  const stack = Array.isArray(event.details.stack) ? (event.details.stack as string[]) : null
  return (
    <div className="flex flex-col gap-3">
      {event.message && (
        <p dir="ltr" className="break-words text-caption text-danger">
          {event.message}
        </p>
      )}
      <Pairs
        rows={[
          [a.logs.time, dates.dateTime(event.at)],
          ...(event.userId ? ([[a.logs.who, <bdi key="who">{personName(people, event.userId, a)}</bdi>]] as [string, ReactNode][]) : []),
          ...(event.path ? ([[a.logs.path, <span key="path" dir="ltr" className="text-caption">{event.path}</span>]] as [string, ReactNode][]) : []),
          ...(event.status ? ([[a.logs.code, <span key="status" className="tabular-nums">{event.status}</span>]] as [string, ReactNode][]) : []),
          ...(event.requestId ? ([[a.logs.request, <span key="request" dir="ltr" className="text-caption tabular-nums">{event.requestId}</span>]] as [string, ReactNode][]) : []),
          ...detailRows(event.details, ['stack']),
        ]}
      />
      {stack && stack.length > 0 && (
        <div dir="ltr" className="overflow-x-auto whitespace-pre rounded-control border border-line bg-surface p-3 text-caption text-fg-2">
          {stack.join('\n')}
        </div>
      )}
    </div>
  )
}

function AuditDetails({ entry }: { entry: AuditEntry }) {
  const a = useAdminText()
  const dates = useDates()
  return (
    <Pairs
      rows={[
        [a.logs.time, dates.dateTime(entry.at)],
        ...(entry.target ? ([[a.logs.what, <span key="target" dir="ltr" className="text-caption">{entry.target}</span>]] as [string, ReactNode][]) : []),
        ...detailRows(entry.details),
      ]}
    />
  )
}

