import { useEffect, useState } from 'react'
import { Power } from '../../components/icons'
import { Field, inputClass, toast } from '../../components/ui'
import { cx } from '../../lib/cx'
import { admin } from './api'
import { BusyButton, Confirm, ListState, Panel, personName, SectionHeader, StatusPill, useDates, useLoad, useProblem } from './kit'
import { useAdminText } from './text'

/*
 * Opening and closing the app. Closed, customers cannot sign in or use anything and see the message;
 * super admins carry on (this console keeps working). The change is asked about first, and applies at once.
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
                    <h2 className="text-title text-fg">{app.open ? a.app.openTitle : a.app.closedTitle}</h2>
                    <StatusPill tone={app.open ? 'good' : 'bad'} qa="app-status">
                      {app.open ? a.status.open : a.status.closed}
                    </StatusPill>
                  </div>
                  <p className="mt-1 text-body text-fg-2">{app.open ? a.app.openText : a.app.closedText}</p>
                  {!app.open && app.message && (
                    <p className="mt-3 border-s-2 border-danger ps-3 text-body text-fg">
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
                    <textarea id={id} rows={3} maxLength={MESSAGE_MAX} value={message} aria-describedby={describedBy} onChange={(e) => setMessage(e.target.value)} data-qa="app-message" className={cx(inputClass(), 'min-h-24 py-3')} />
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
                    <button type="button" onClick={() => setAsk('close')} data-qa="app-close" data-tone="bad" className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-control bg-danger px-4 text-label text-bg hover:opacity-90">
                      <Power size={18} />
                      {a.app.close}
                    </button>
                  ) : (
                    <button type="button" onClick={() => setAsk('open')} data-qa="app-open" className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-control bg-accent px-4 text-label text-on-accent hover:bg-accent-hover">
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
