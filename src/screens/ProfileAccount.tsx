import { useCallback, useEffect, useId, useState } from 'react'
import { useSettings } from '../app/settings'
import { createIcon, type IconComponent } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { buttonClass, Card, inputClass, toast } from '../components/ui'
import { clearCache, formatPhone, loadActivity, loadDevices, removePhone, savePhone, signOutDevice, signOutOthers, whatsappNumber, type Activity, type Device } from '../data/account'
import { useApp } from '../data/store'
import { accountText } from '../i18n/account'
import { cx } from '../lib/cx'

/*
 * Profile's account tools, in the same download as Profile: the one WhatsApp number for notices, the devices
 * signed in (this one marked) with a way to sign the others out, what was done on each, and clearing cached data.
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
const PhoneIcon = /* @__PURE__ */ createIcon('phone', [
  [
    'path',
    {
      d: 'M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384',
    },
  ],
])

const KIND_ICON: Record<Device['kind'], IconComponent> = { phone: Smartphone, tablet: Tablet, desktop: Monitor }

/** A round mark for a card's subject: 40px, soft blue. */
function Mark({ icon: Icon }: { icon: IconComponent }) {
  return (
    <span aria-hidden="true" data-round="" className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-tint">
      <Icon size={20} className="text-icon" />
    </span>
  )
}

function Title({ title, body }: { title: string; body: string }) {
  return (
    <div className="min-w-0">
      <h2 className="text-title-sm text-fg">{title}</h2>
      <p className="mt-1 text-label text-fg-2">{body}</p>
    </div>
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

// ------------------------------------------------------------------ the WhatsApp number

/** One number per account: shown with change and remove once saved; otherwise the field to save one. */
export function WhatsAppCard() {
  const { t, lang } = useSettings()
  const a = accountText[lang].whatsapp
  const app = useApp()
  const saved = app.session?.phone ?? null
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const id = useId()

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault()
    if (busy) return
    if (!whatsappNumber(value)) {
      setError(true)
      return
    }
    setBusy(true)
    try {
      await savePhone(value)
      setEditing(false)
      setValue('')
      toast(a.saved)
    } catch {
      toast(a.failed)
    }
    setBusy(false)
  }

  const remove = async () => {
    if (busy) return
    setBusy(true)
    try {
      await removePhone()
      toast(a.removed)
    } catch {
      toast(a.failed)
    }
    setBusy(false)
  }

  return (
    <Card qa="whatsapp-card" className="flex flex-col gap-4 p-4">
      <Title title={a.title} body={a.body} />
      {saved && !editing ? (
        <>
          <div className="flex items-center gap-3">
            <Mark icon={PhoneIcon} />
            <p data-qa="whatsapp-number" dir="ltr" className="min-w-0 flex-1 break-words text-start text-body text-fg tabular-nums">
              {formatPhone(saved)}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => setEditing(true)} data-qa="whatsapp-change" className={buttonClass('secondary', 'flex-1 sm:flex-none')}>
              {a.change}
            </button>
            <button type="button" onClick={remove} disabled={busy} data-qa="whatsapp-remove" className={buttonClass('danger', 'flex-1 sm:flex-none')}>
              {a.remove}
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="text-label text-fg">
              {a.label}
            </label>
            <input
              id={id}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              dir="ltr"
              value={value}
              placeholder={a.placeholder}
              aria-invalid={error}
              aria-describedby={`${id}-hint`}
              onChange={(e) => {
                setValue(e.target.value)
                setError(false)
              }}
              data-qa="whatsapp-input"
              className={cx(inputClass(error), 'h-11 text-start tabular-nums')}
            />
            <p id={`${id}-hint`} className={cx('text-caption', error ? 'text-danger' : 'text-fg-3')} role={error ? 'alert' : undefined}>
              {error ? a.invalid : a.hint}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" aria-busy={busy} data-qa="whatsapp-save" className={buttonClass('primary', 'flex-1 sm:flex-none sm:min-w-40')}>
              {busy && <LoaderMark size={20} inverse />}
              {a.save}
            </button>
            {saved && (
              <button
                type="button"
                onClick={() => {
                  setEditing(false)
                  setValue('')
                  setError(false)
                }}
                className={buttonClass('secondary', 'flex-1 sm:flex-none')}
              >
                {t.common.cancel}
              </button>
            )}
          </div>
        </form>
      )}
    </Card>
  )
}

// ------------------------------------------------------------------ devices and their history

const deviceName = (device: Device, other: string) => [device.browser === 'Other' ? other : device.browser, device.os === 'Other' ? '' : device.os].filter(Boolean).join(' · ')

/**
 * The devices signed in, newest first, this one marked; each other one can be signed out, or all of them at
 * once (asked once more, in place). Under them, what was done on each device, newest first.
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
  const selectId = useId()

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const [list, history] = await Promise.all([loadDevices(), loadActivity()])
      setDevices(list)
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
      if (filter !== 'all') setFilter('all')
      await load()
    } catch {
      toast(a.devices.failed)
    }
    setBusy(null)
  }

  const shown = filter === 'all' ? activity : activity.filter((item) => item.device === filter)

  return (
    <>
      <Card qa="devices-card" className="flex flex-col gap-4 p-4">
        <Title title={a.devices.title} body={a.devices.body} />
        {failed ? (
          <div className="flex flex-wrap items-center gap-3">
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
          <ul data-qa="devices" className="-mx-4 divide-y divide-line border-y border-line">
            {devices.map((device) => {
              const name = deviceName(device, a.devices.other)
              return (
                <li key={device.id} data-qa="device" data-current={device.current ? 'true' : 'false'} className="flex items-center gap-3 px-4 py-3">
                  <Mark icon={KIND_ICON[device.kind]} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-body text-fg">{name}</span>
                      {device.current && <span className="inline-flex h-6 items-center rounded-pill bg-tint px-2 text-caption text-accent-text">{a.devices.current}</span>}
                    </p>
                    <p className="text-caption text-fg-3">
                      {a.devices.kinds[device.kind]} · {a.devices.lastSeen(when(device.lastSeenAt))}
                      {device.ip && (
                        <>
                          {' · '}
                          <bdi dir="ltr">{device.ip}</bdi>
                        </>
                      )}
                    </p>
                  </div>
                  {!device.current && (
                    <button
                      type="button"
                      onClick={() => void signOut(device)}
                      disabled={busy !== null}
                      aria-label={a.devices.signOut(name)}
                      data-qa="device-sign-out"
                      className={buttonClass('secondary', 'px-3')}
                    >
                      {busy === device.id ? <LoaderMark size={18} /> : a.devices.signOutLabel}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {others.length > 0 &&
          (asking ? (
            <div data-qa="devices-confirm" role="group" aria-label={a.devices.signOutOthers} className="flex flex-col gap-3 rounded-control border border-line bg-subtle p-3 sm:flex-row sm:items-center">
              <p className="min-w-0 flex-1 text-label text-fg">{a.devices.confirmOthers(others.length)}</p>
              <div className="flex gap-3">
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
            <div>
              <button type="button" onClick={() => setAsking(true)} data-qa="devices-sign-out-others" className={buttonClass('danger')}>
                {a.devices.signOutOthers}
              </button>
            </div>
          ))}
      </Card>

      <Card qa="activity-card" className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-title-sm text-fg">{a.activity.title}</h2>
          {devices && devices.length > 1 && (
            <>
              <label htmlFor={selectId} className="sr-only">
                {a.devices.title}
              </label>
              <select
                id={selectId}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                data-qa="activity-device"
                className={cx(inputClass(), 'h-11 w-full sm:w-auto sm:min-w-56')}
              >
                <option value="all">{a.activity.all}</option>
                {devices.map((device) => (
                  <option key={device.id} value={device.id}>
                    {deviceName(device, a.devices.other)}
                    {device.current ? ` (${a.devices.current})` : ''}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        {shown.length === 0 ? (
          <p data-qa="activity-empty" className="text-label text-fg-2">
            {a.activity.empty}
          </p>
        ) : (
          <ol data-qa="activity" className="flex flex-col">
            {shown.slice(0, 30).map((item) => (
              <li key={item.id} data-qa="activity-item" data-action={item.action} className="flex gap-3 border-b border-line py-2.5 last:border-b-0">
                <span aria-hidden="true" data-round="" className="mt-2 size-1.5 shrink-0 rounded-pill bg-accent" />
                <div className="min-w-0 flex-1">
                  <p className="text-label text-fg">{a.activity.actions[item.action] ?? item.action}</p>
                  <p className="text-caption text-fg-3">
                    <time dateTime={item.at}>{when(item.at)}</time> · {nameOf(item.device)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </>
  )
}

// ------------------------------------------------------------------ cached data

/** Clears what the app keeps to start faster (never the sign-in, settings or data), then reloads. */
export function CacheCard() {
  const { lang } = useSettings()
  const a = accountText[lang].cache
  const [busy, setBusy] = useState(false)
  return (
    <Card qa="cache-card" className="flex flex-col gap-4 p-4">
      <Title title={a.title} body={a.body} />
      <div>
        <button
          type="button"
          aria-busy={busy}
          onClick={() => {
            if (busy) return
            setBusy(true)
            void clearCache()
          }}
          data-qa="clear-cache"
          className={buttonClass('secondary')}
        >
          {busy && <LoaderMark size={18} />}
          {busy ? a.working : a.button}
        </button>
      </div>
    </Card>
  )
}
