import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { createIcon, LogOut, type IconComponent } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { buttonClass, Card, inputClass, PRESS, toast } from '../components/ui'
import { clearCache, loadActivity, loadDevices, signOutDevice, signOutOthers, type Activity, type Device } from '../data/account'
import { accountText } from '../i18n/account'
import { cx } from '../lib/cx'

/*
 * Profile's account tools, in the same download as Profile: the devices signed in (this one marked) with a way
 * to sign the others out, what was done on each (a timeline by day), and clearing cached data.
 *
 * Measures, shared by every card here: 16px padding (20px from 640px), a title (18/28) with its line (14/22)
 * 4px under it, content 16px below. Rows are 64px: a 40px mark, 12px gap, two lines (14/22 + 12/18).
 */

// Lucide outlines, kept with the only screen that shows them.
const Smartphone = /* @__PURE__ */ createIcon('smartphone', [
  ['rect', { width: '14', height: '20', x: '5', y: '2', rx: '2', ry: '2' }],
  ['path', { d: 'M12 18h.01' }],
])
const Tablet = /* @__PURE__ */ createIcon('tablet', [
  ['rect', { width: '16', height: '20', x: '4', y: '2', rx: '2', ry: '2' }],
  ['line', { x1: '12', x2: '12.01', y1: '18', y2: '18' }],
])
const Monitor = /* @__PURE__ */ createIcon('monitor', [
  ['rect', { width: '20', height: '14', x: '2', y: '3', rx: '2' }],
  ['line', { x1: '8', x2: '16', y1: '21', y2: '21' }],
  ['line', { x1: '12', x2: '12', y1: '17', y2: '21' }],
])
const BrushCleaning = /* @__PURE__ */ createIcon('brush-cleaning', [
  ['path', { d: 'm16 22-1-4' }],
  ['path', { d: 'M19 13.99a1 1 0 0 0 1-1V12a2 2 0 0 0-2-2h-3a1 1 0 0 1-1-1V4a2 2 0 0 0-4 0v5a1 1 0 0 1-1 1H6a2 2 0 0 0-2 2v.99a1 1 0 0 0 1 1' }],
  ['path', { d: 'M5 14h14l1.973 6.767A1 1 0 0 1 20 22H4a1 1 0 0 1-.973-1.233z' }],
  ['path', { d: 'm8 22 1-4' }],
])

const KIND_ICON: Record<Device['kind'], IconComponent> = { phone: Smartphone, tablet: Tablet, desktop: Monitor }

/**
 * An icon tile, the app's one shape for them (a soft blue rounded square, as on the plan cards): 44px beside a
 * card's title, 40px in a list row.
 */
function Mark({ icon: Icon, large = false }: { icon: IconComponent; large?: boolean }) {
  return (
    <span aria-hidden="true" className={cx('flex shrink-0 items-center justify-center rounded-control bg-tint', large ? 'size-11' : 'size-10')}>
      <Icon size={large ? 22 : 20} className="text-icon" />
    </span>
  )
}

function CardHead({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    // The card's title and its line in the middle; what goes with them (a filter) under them, in the middle too.
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="min-w-0">
        <h2 className="text-title-sm text-fg">{title}</h2>
        {body && <p className="mx-auto mt-1 max-w-prose text-label text-fg-2">{body}</p>}
      </div>
      {children}
    </div>
  )
}

/** A setting that is one action, all in the middle of its card: its mark, title and line, then its button. */
export function ActionCard({ qa, icon, title, body, action, children }: { qa: string; icon: IconComponent; title: string; body: string; action: ReactNode; children?: ReactNode }) {
  return (
    <Card qa={qa} className="p-4 sm:p-5 lg:p-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex min-w-0 flex-col items-center gap-2">
          <Mark icon={icon} large />
          <div className="min-w-0">
            <h2 className="text-title-sm text-fg">{title}</h2>
            <p className="mx-auto mt-1 max-w-prose text-label text-fg-2">{body}</p>
            {children}
          </div>
        </div>
        <div className="w-full [&>*]:w-full sm:w-auto sm:[&>*]:w-auto">{action}</div>
      </div>
    </Card>
  )
}

/** "12 minutes ago" for the last day, then the date and time. */
function useWhen() {
  const { t, lang } = useSettings()
  const a = accountText[lang]
  return (iso: string) => {
    const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000))
    if (minutes < 1) return a.activity.now
    if (minutes < 60) return t.notifications.minutesAgo(minutes)
    if (minutes < 24 * 60) return t.notifications.hoursAgo(Math.round(minutes / 60))
    return t.formatDayTime(new Date(iso))
  }
}

const deviceName = (device: Device, other: string) => [device.browser === 'Other' ? other : device.browser, device.os === 'Other' ? '' : device.os].filter(Boolean).join(' · ')

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
const clock = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

/**
 * The devices signed in, this one first and marked, each other one with its sign-out; below them, signing out
 * of all the others (asked once more, in place). Then what was done, by day, as a timeline.
 */
export function DevicesCard() {
  const { t, lang } = useSettings()
  const a = accountText[lang]
  const when = useWhen()
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [activity, setActivity] = useState<Activity[]>([])
  const [failed, setFailed] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [filter, setFilter] = useState('all')
  const [shownCount, setShownCount] = useState(8)
  const selectId = useId()

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const [list, history] = await Promise.all([loadDevices(), loadActivity()])
      setDevices([...list].sort((x, y) => Number(y.current) - Number(x.current)))
      setActivity(history)
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const others = devices?.filter((device) => !device.current) ?? []
  const nameOf = (id: string | null) => {
    const device = devices?.find((item) => item.id === id)
    return device ? deviceName(device, a.devices.other) : a.activity.otherDevice
  }

  const signOut = async (device: Device) => {
    if (busy) return
    setBusy(device.id)
    try {
      await signOutDevice(device.id)
      toast(a.devices.signedOut)
      await load()
    } catch {
      toast(a.devices.failed)
    }
    setBusy(null)
  }

  const signOutAll = async () => {
    if (busy) return
    setBusy('others')
    try {
      const ended = await signOutOthers()
      toast(a.devices.signedOutOthers(ended))
      setAsking(false)
      setFilter('all')
      await load()
    } catch {
      toast(a.devices.failed)
    }
    setBusy(null)
  }

  // The history by day, newest first: today, yesterday, then dates.
  const matching = filter === 'all' ? activity : activity.filter((item) => item.device === filter)
  const items = matching.slice(0, shownCount)
  const today = new Date()
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000)
  const days: { label: string; items: Activity[] }[] = []
  for (const item of items) {
    const date = new Date(item.at)
    const label = dayKey(date) === dayKey(today) ? t.plan.today : dayKey(date) === dayKey(yesterday) ? a.activity.yesterday : t.formatDate(date)
    const last = days[days.length - 1]
    if (last?.label === label) last.items.push(item)
    else days.push({ label, items: [item] })
  }

  return (
    <>
      <Card qa="devices-card" className="flex flex-col gap-4 p-4 sm:p-5">
        <CardHead title={a.devices.title} body={a.devices.body} />
        {failed ? (
          <div className="flex flex-wrap items-center justify-center gap-3 text-center">
            <p className="text-label text-fg-2">{a.devices.failed}</p>
            <button type="button" onClick={() => void load()} className={buttonClass('secondary')}>
              {a.devices.retry}
            </button>
          </div>
        ) : !devices ? (
          <div className="flex justify-center py-4">
            <LoaderMark size={24} />
          </div>
        ) : (
          <ul data-qa="devices" className="divide-y divide-line rounded-control border border-line">
            {devices.map((device) => {
              const name = deviceName(device, a.devices.other)
              return (
                // The kind of device at the start, its name and when it was last seen in the middle, its sign-out
                // at the end (an empty place as wide on this device's own row).
                <li key={device.id} data-qa="device" data-current={device.current ? 'true' : 'false'} className="grid min-h-16 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-3 px-2 py-3 text-center">
                  <span className="justify-self-center">
                    <Mark icon={KIND_ICON[device.kind]} />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
                      <span className="text-label text-fg">{name}</span>
                      {device.current && <span className="inline-flex h-5 items-center rounded-pill bg-tint px-2 text-caption text-accent-text">{a.devices.current}</span>}
                    </p>
                    <p className="flex flex-wrap justify-center gap-x-2 text-caption text-fg-3">
                      <span>{device.current ? a.activity.now : a.devices.lastSeen(when(device.lastSeenAt))}</span>
                      {device.ip && (
                        <bdi dir="ltr" className="tabular-nums">
                          {device.ip}
                        </bdi>
                      )}
                    </p>
                  </div>
                  {device.current ? (
                    <span />
                  ) : (
                    <button
                      type="button"
                      onClick={() => void signOut(device)}
                      disabled={busy !== null}
                      aria-label={a.devices.signOut(name)}
                      title={a.devices.signOut(name)}
                      data-qa="device-sign-out"
                      data-tone="bad"
                      className={cx('inline-flex size-11 shrink-0 items-center justify-center justify-self-center rounded-pill hover:bg-danger-tint active:bg-danger-tint disabled:opacity-45', PRESS)}
                    >
                      {busy === device.id ? <LoaderMark size={18} /> : <LogOut size={20} className="text-danger rtl:-scale-x-100" />}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {others.length > 0 &&
          (asking ? (
            <div data-qa="devices-confirm" role="group" aria-label={a.devices.signOutOthers} className="flex flex-col items-center gap-3 rounded-control bg-subtle p-4 text-center">
              <p className="min-w-0 text-label text-fg">{a.devices.confirmOthers(others.length)}</p>
              <div className="flex w-full gap-3 sm:w-auto">
                <button type="button" onClick={() => void signOutAll()} aria-busy={busy === 'others'} data-qa="devices-confirm-yes" className={buttonClass('destructive', 'flex-1 sm:flex-none')}>
                  {busy === 'others' && <LoaderMark size={18} inverse />}
                  {a.devices.confirm}
                </button>
                <button type="button" onClick={() => setAsking(false)} className={buttonClass('secondary', 'flex-1 sm:flex-none')}>
                  {t.common.cancel}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setAsking(true)} data-qa="devices-sign-out-others" className={buttonClass('danger', 'w-full sm:w-auto sm:self-center')}>
              {a.devices.signOutOthers}
            </button>
          ))}
      </Card>

      <Card qa="activity-card" className="flex flex-col gap-4 p-4 sm:p-5">
        <CardHead title={a.activity.title} body={a.activity.body}>
          {devices && devices.length > 1 && (
            <div className="sm:w-60 sm:shrink-0">
              <label htmlFor={selectId} className="sr-only">
                {a.devices.title}
              </label>
              <select
                id={selectId}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value)
                  setShownCount(8)
                }}
                data-qa="activity-device"
                className={cx(inputClass(), 'h-11 w-full')}
              >
                <option value="all">{a.activity.all}</option>
                {devices.map((device) => (
                  <option key={device.id} value={device.id}>
                    {deviceName(device, a.devices.other)}
                    {device.current ? ` (${a.devices.current})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </CardHead>
        {days.length === 0 ? (
          <p data-qa="activity-empty" className="rounded-control bg-subtle px-4 py-6 text-center text-label text-fg-2">
            {a.activity.empty}
          </p>
        ) : (
          <div data-qa="activity" className="flex flex-col gap-5">
            {days.map((day) => (
              <section key={day.label} aria-label={day.label}>
                <h3 className="mb-2 text-center text-caption text-fg-3">{day.label}</h3>
                {/* Each thing done in the middle of its row: what it was, then when and from which device. */}
                <ol className="flex flex-col divide-y divide-line rounded-control border border-line">
                  {day.items.map((item) => (
                    <li key={item.id} data-qa="activity-item" data-action={item.action} className="px-3 py-2.5 text-center">
                      <div className="min-w-0">
                        <p className="text-label text-fg">{a.activity.actions[item.action] ?? item.action}</p>
                        <p className="flex flex-wrap justify-center gap-x-2 text-caption text-fg-3">
                          <time dateTime={item.at} className="tabular-nums">
                            {clock(new Date(item.at))}
                          </time>
                          <span>{nameOf(item.device)}</span>
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
            {matching.length > shownCount && (
              <button type="button" onClick={() => setShownCount((n) => n + 8)} data-qa="activity-more" className={buttonClass('secondary', 'w-full sm:w-auto sm:self-center')}>
                {a.activity.more}
              </button>
            )}
          </div>
        )}
      </Card>
    </>
  )
}

/** Clears what the app keeps to start faster (never the sign-in, settings or data), then reloads. */
export function CacheCard() {
  const { lang } = useSettings()
  const a = accountText[lang].cache
  const [busy, setBusy] = useState(false)
  return (
    <ActionCard
      qa="cache-card"
      icon={BrushCleaning}
      title={a.title}
      body={a.body}
      action={
        <button
          type="button"
          aria-busy={busy}
          onClick={() => {
            if (busy) return
            setBusy(true)
            void clearCache()
          }}
          data-qa="clear-cache"
          className={buttonClass('secondary', 'sm:min-w-40')}
        >
          {busy && <LoaderMark size={18} />}
          {busy ? a.working : a.button}
        </button>
      }
    />
  )
}
