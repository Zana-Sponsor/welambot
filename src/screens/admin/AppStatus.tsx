import { useEffect, useState } from 'react'
import { useSettings } from '../../app/settings'
import { BrandMark } from '../../components/BrandMark'
import { Power, Tag } from '../../components/icons'
import { buttonClass, Field, inputClass, Switch, TextArea, toast } from '../../components/ui'
import { PAUSABLE_SCREENS, type PausableScreen } from '../../data/api'
import { cx } from '../../lib/cx'
import { NAV_ITEMS } from '../../shell/nav'
import { admin, type AppState } from './api'
import { BusyButton, Confirm, ListState, Panel, personName, SectionHeader, StatusPill, useDates, useLoad, useProblem } from './kit'
import { useAdminText } from './text'

/*
 * Opening and closing the app. Closed, customers cannot sign in or use anything and see the message;
 * super admins carry on (this console keeps working). The change is asked about first, and applies at once.
 * Below it, each screen of the customer app can be paused on its own while it is worked on: customers see a
 * calm notice in its place (with a message if one is written), and the rest of the app works as usual.
 */

const MESSAGE_MAX = 500

export function AppSection() {
  const a = useAdminText()
  const dates = useDates()
  const problem = useProblem()
  const state = useLoad(() => admin.app(), 'app')
  const [message, setMessage] = useState('')
  const [ask, setAsk] = useState<'close' | 'open' | null>(null)
  const [busy, setBusy] = useState(false)
  const app = state.data?.app ?? null

  useEffect(() => {
    if (app) setMessage(app.message)
  }, [app])

  const save = async (open: boolean, done: string) => {
    try {
      const result = await admin.setApp(open, message)
      state.setData(() => result)
      toast(done)
      setAsk(null)
    } catch (error) {
      toast(problem(error))
    }
  }

  return (
    <>
      <SectionHeader title={a.sections.app} />
      <ListState loading={state.loading && !app} error={app ? null : state.error} empty={false} emptyText="" onRetry={state.reload}>
        {app && (
          <div className="flex max-w-[760px] flex-col gap-4">
            <Panel qa="admin-app-state">
              <div className="flex flex-wrap items-start gap-4 p-5 sm:p-6">
                <span aria-hidden="true" data-round="" data-tone={app.open ? 'good' : 'bad'} className={cx('inline-flex size-14 shrink-0 items-center justify-center rounded-full', app.open ? 'bg-tint text-accent-text' : 'bg-danger-tint text-danger')}>
                  <Power size={28} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-title-sm text-fg">{app.open ? a.app.openTitle : a.app.closedTitle}</h2>
                    <StatusPill tone={app.open ? 'good' : 'bad'} qa="app-status">
                      {app.open ? a.status.open : a.status.closed}
                    </StatusPill>
                  </div>
                  <p className="mt-1 text-label text-fg-2">{app.open ? a.app.openText : a.app.closedText}</p>
                  {!app.open && app.message && (
                    <p className="mt-3 border-s-2 border-danger ps-3 text-label text-fg">
                      <bdi>{app.message}</bdi>
                    </p>
                  )}
                  {app.updatedAt && app.updatedBy && (
                    <p className="mt-3 text-caption text-fg-3">
                      <bdi>{a.app.lastChange(personName(state.data?.people ?? {}, app.updatedBy, a), dates.dateTime(app.updatedAt))}</bdi>
                    </p>
                  )}
                </div>
              </div>
            </Panel>
            <Panel>
              <div className="flex flex-col gap-4 p-5 sm:p-6">
                <Field label={a.app.message} hint={a.app.messageHint}>
                  {({ id, describedBy }) => (
                    <TextArea id={id} maxLength={MESSAGE_MAX} value={message} aria-describedby={describedBy} onChange={(e) => setMessage(e.target.value)} data-qa="app-message" />
                  )}
                </Field>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {!app.open && message.trim() !== app.message && (
                    <BusyButton
                      busy={busy}
                      type="button"
                      variant="secondary"
                      qa="app-save-message"
                      onClick={async () => {
                        setBusy(true)
                        await save(false, a.app.messageSaved)
                        setBusy(false)
                      }}
                    >
                      {a.app.saveMessage}
                    </BusyButton>
                  )}
                  {app.open ? (
                    <button type="button" onClick={() => setAsk('close')} data-qa="app-close" data-tone="bad" className={buttonClass('destructive')}>
                      <Power size={18} />
                      {a.app.close}
                    </button>
                  ) : (
                    <button type="button" onClick={() => setAsk('open')} data-qa="app-open" className={buttonClass('primary')}>
                      <Power size={18} />
                      {a.app.open}
                    </button>
                  )}
                </div>
              </div>
            </Panel>
          </div>
        )}
      </ListState>
      {app && <InstagramPanel app={app} onSaved={(result) => state.setData(() => result)} />}
      {app && <WeeklyOffersPanel app={app} onSaved={(result) => state.setData(() => result)} />}
      {app && <ScreensPanel app={app} onSaved={(result) => state.setData(() => result)} />}
      <Confirm open={ask === 'close'} title={a.app.closeTitle} body={a.app.closeBody} confirm={a.app.close} variant="destructive" onClose={() => setAsk(null)} onConfirm={() => save(false, a.app.closedNow)}>
        {message.trim() && (
          <p className="mt-3 border-s-2 border-line-strong ps-3 text-label text-fg">
            <bdi>{message.trim()}</bdi>
          </p>
        )}
      </Confirm>
      <Confirm open={ask === 'open'} title={a.app.openTitleConfirm} body={a.app.openBody} confirm={a.app.open} onClose={() => setAsk(null)} onConfirm={() => save(true, a.app.openedNow)} />
    </>
  )
}

/**
 * Whether every customer is offered to connect Instagram. Off until Meta approves the Instagram permissions
 * (before that, only people with a role on the Meta app can connect); a customer with an account connected
 * can always connect it again. The switch applies at once.
 */
function InstagramPanel({ app, onSaved }: { app: AppState; onSaved: (result: Awaited<ReturnType<typeof admin.setApp>>) => void }) {
  const a = useAdminText()
  const problem = useProblem()
  const [busy, setBusy] = useState(false)
  const on = app.instagram === true
  const flip = async () => {
    if (busy) return
    setBusy(true)
    try {
      onSaved(await admin.setInstagram(app, !on))
      toast(on ? a.app.instagramOffNow : a.app.instagramOnNow)
    } catch (error) {
      toast(problem(error))
    }
    setBusy(false)
  }
  return (
    <div className="mt-4 max-w-[760px]">
      <Panel qa="admin-instagram">
        <div className="flex items-start gap-4 p-5 sm:p-6">
          <span aria-hidden="true" className="inline-flex size-control shrink-0 items-center justify-center rounded-control bg-subtle">
            <BrandMark brand="instagram" size={26} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-body text-fg">{a.app.instagramTitle}</h2>
              <StatusPill tone={on ? 'good' : 'neutral'} qa="admin-instagram-status">
                {on ? a.app.on : a.app.off}
              </StatusPill>
            </div>
            <p className="mt-1 text-label text-fg-2">{a.app.instagramText}</p>
          </div>
          <Switch checked={on} onChange={() => void flip()} label={a.app.instagramSwitch} qa="admin-instagram-switch" />
        </div>
      </Panel>
    </div>
  )
}

/**
 * Whether the weekly offer goes out («ئۆفەری تایبەت بۆتۆ!»: 10% off every package for 48 hours, on Sundays, to the
 * pages with no plan running). On unless an admin turns it off; offers already sent last their time.
 */
function WeeklyOffersPanel({ app, onSaved }: { app: AppState; onSaved: (result: Awaited<ReturnType<typeof admin.setApp>>) => void }) {
  const a = useAdminText()
  const problem = useProblem()
  const [busy, setBusy] = useState(false)
  const on = app.weeklyOffers !== false
  const flip = async () => {
    if (busy) return
    setBusy(true)
    try {
      onSaved(await admin.setWeeklyOffers(app, !on))
      toast(on ? a.app.weeklyOffNow : a.app.weeklyOnNow)
    } catch (error) {
      toast(problem(error))
    }
    setBusy(false)
  }
  return (
    <div className="mt-4 max-w-[760px]">
      <Panel qa="admin-weekly-offers">
        <div className="flex items-start gap-4 p-5 sm:p-6">
          <span aria-hidden="true" className="inline-flex size-control shrink-0 items-center justify-center rounded-control bg-tint">
            <Tag size={22} className="text-icon" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-body text-fg">{a.app.weeklyTitle}</h2>
              <StatusPill tone={on ? 'good' : 'neutral'} qa="admin-weekly-status">
                {on ? a.app.on : a.app.off}
              </StatusPill>
            </div>
            <p className="mt-1 text-label text-fg-2">{a.app.weeklyText}</p>
          </div>
          <Switch checked={on} onChange={() => void flip()} label={a.app.weeklySwitch} qa="admin-weekly-switch" />
        </div>
      </Panel>
    </div>
  )
}

const SCREEN_MESSAGE_MAX = 300

/** Each screen of the customer app with its switch (on: it works), and a message while it is paused. */
/** An ISO time as a datetime-local field shows it: the admin's own clock, to the minute. */
function localInputValue(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function ScreensPanel({ app, onSaved }: { app: AppState; onSaved: (result: Awaited<ReturnType<typeof admin.setApp>>) => void }) {
  const a = useAdminText()
  const { t } = useSettings()
  const problem = useProblem()
  const [draft, setDraft] = useState<AppState['paused']>(app.paused)
  const [busy, setBusy] = useState(false)
  useEffect(() => setDraft(app.paused), [app.paused])
  const changed = JSON.stringify(draft) !== JSON.stringify(app.paused)
  const pauseOf = (screen: PausableScreen) => draft.find((entry) => entry.screen === screen)
  const toggle = (screen: PausableScreen) =>
    setDraft((list) => (list.some((entry) => entry.screen === screen) ? list.filter((entry) => entry.screen !== screen) : [...list, { screen, message: '', until: null }]))
  const write = (screen: PausableScreen, change: Partial<AppState['paused'][number]>) =>
    setDraft((list) => list.map((entry) => (entry.screen === screen ? { ...entry, ...change } : entry)))

  const save = async () => {
    if (busy) return
    setBusy(true)
    try {
      // In the order of the app's menu, messages trimmed.
      const paused = PAUSABLE_SCREENS.flatMap((screen) => {
        const entry = draft.find((item) => item.screen === screen)
        return entry ? [{ screen, message: entry.message.trim(), until: entry.until }] : []
      })
      onSaved(await admin.setApp(app.open, app.message, paused))
      toast(a.app.screensSaved)
    } catch (error) {
      toast(problem(error))
    }
    setBusy(false)
  }

  return (
    <div className="mt-4 max-w-[760px]">
      <Panel title={a.app.screensTitle} qa="admin-screens" action={draft.length > 0 ? <StatusPill tone="warn">{a.app.pausedCount(draft.length)}</StatusPill> : undefined}>
        <p className="px-4 pt-4 text-label text-fg-2 sm:px-5">{a.app.screensIntro}</p>
        <ul className="mt-2 divide-y divide-line">
          {PAUSABLE_SCREENS.map((screen) => {
            const item = NAV_ITEMS.find((nav) => nav.key === screen)
            const Icon = item?.icon
            const pause = pauseOf(screen)
            return (
              <li key={screen} data-qa="admin-screen" data-screen={screen} data-paused={pause ? 'true' : 'false'} className="px-4 py-2.5 sm:px-5">
                <div className="flex min-h-control items-center gap-3">
                  {Icon && <Icon size={20} className="shrink-0 text-icon" />}
                  <span className="min-w-0 flex-1 break-words text-label text-fg">{t.nav[screen]}</span>
                  <StatusPill tone={pause ? 'warn' : 'good'}>{pause ? a.app.paused : a.app.working}</StatusPill>
                  <Switch checked={!pause} onChange={() => toggle(screen)} label={a.app.screenOn(t.nav[screen])} qa="admin-screen-switch" />
                </div>
                {pause && (
                  <div className="pb-2 pt-1">
                    <Field label={a.app.screenMessage} hint={a.app.screenMessageHint}>
                      {({ id, describedBy }) => (
                        <input
                          id={id}
                          value={pause.message}
                          maxLength={SCREEN_MESSAGE_MAX}
                          aria-describedby={describedBy}
                          onChange={(e) => write(screen, { message: e.target.value })}
                          data-qa="admin-screen-message"
                          className={cx(inputClass(), 'h-control')}
                        />
                      )}
                    </Field>
                    <div className="mt-3">
                    <Field label={a.app.screenUntil} hint={a.app.screenUntilHint}>
                      {({ id, describedBy }) => (
                        <input
                          id={id}
                          type="datetime-local"
                          dir="ltr"
                          value={localInputValue(pause.until)}
                          min={localInputValue(new Date().toISOString())}
                          aria-describedby={describedBy}
                          onChange={(e) => write(screen, { until: e.target.value ? new Date(e.target.value).toISOString() : null })}
                          data-qa="admin-screen-until"
                          className={cx(inputClass(), 'h-control sm:max-w-[280px]')}
                        />
                      )}
                    </Field>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <div className="flex justify-end border-t border-line px-4 py-3 sm:px-5">
          <BusyButton busy={busy} type="button" onClick={save} disabled={!changed} qa="admin-screens-save">
            {a.app.saveScreens}
          </BusyButton>
        </div>
      </Panel>
    </div>
  )
}
