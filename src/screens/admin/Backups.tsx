import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { LoaderMark } from '../../components/Loader'
import { Database, DatabaseBackup, RefreshCw, RotateCcw, Server } from '../../components/icons'
import { buttonClass, Field, inputClass, toast } from '../../components/ui'
import { ApiError } from '../../data/api'
import { cx } from '../../lib/cx'
import { admin, type BackupItem, type Backups, type ImageItem, type OpsDone } from './api'
import { BusyButton, Confirm, FormDialog, FormError, Panel, personName, SectionHeader, StatusPill, useDates, useLoad, useProblem, When } from './kit'
import { useAdminText } from './text'

/*
 * Backups and restore. Two kinds of copy, each taken with one click and put back with one click:
 *   - a full image of the whole server (system, data and pictures) at Contabo, every night and on request;
 *   - a data backup (the database: every customer's data and pictures) on the server, every day and before
 *     every update and every restore, and on request.
 * The server's helper does the work within seconds of a request (server/deploy/bin/ops.py); this page shows
 * what it reports and follows it while it works. A restore asks for the word YES first. Putting the whole
 * server back stops it for a few minutes: the page waits for it and opens again by itself.
 */

type Ask = { kind: 'image' } | { kind: 'restore-backup'; item: BackupItem } | { kind: 'restore-image'; item: ImageItem }
type Done = 'backup' | 'image' | 'restore-backup' | 'restore-image'

const SHOWN = 8
const POLL_MS = 2500
const RETURN_POLL_MS = 3000
const RETURN_SLOW_MS = 15 * 60 * 1000

const isDone = (action: string): action is Done => ['backup', 'image', 'restore-backup', 'restore-image'].includes(action)

/** Text that keeps its own left-to-right order inside a right-to-left sentence (like <bdi dir="ltr">). */
const ltr = (text: string) => `\u2066${text}\u2069`

/** 12.4 MB, 3.1 GB: Western digits in every language, as everywhere in the console. */
function size(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

export function BackupsSection() {
  const a = useAdminText()
  const b = a.backups
  const dates = useDates()
  const problem = useProblem()
  const load = useLoad(() => admin.backups(), 'backups')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [sending, setSending] = useState<'backup' | 'image' | 'refresh' | null>(null)
  const [returning, setReturning] = useState<ImageItem | null>(null)
  const [offline, setOffline] = useState(false)
  const [allBackups, setAllBackups] = useState(false)
  const info = load.data
  const state = info?.state ?? null
  const setData = load.setData

  const working = Boolean(state?.running && state.running.action !== 'refresh') || Boolean(info?.waiting.some((item) => item.action !== 'refresh'))
  const fresh = useCallback(async () => {
    try {
      const next = await admin.backups()
      setData(() => next)
      setOffline(false)
      return next
    } catch (error) {
      // A restore of the data stops the API for a moment: the page waits for it. A sign-in that ended (the
      // sessions went back too) sends the console to its sign-in form.
      if (error instanceof ApiError && error.status === 401) problem(error)
      else setOffline(true)
      return null
    }
  }, [problem, setData])

  // While the helper works (or has not reported yet), the page follows it.
  const following = Boolean(info?.available) && !returning && (working || !state)
  useEffect(() => {
    if (!following) return
    const timer = window.setInterval(() => void fresh(), POLL_MS)
    return () => window.clearInterval(timer)
  }, [following, fresh])

  // The moment a task the page saw running is done, it says how it went.
  const seen = useRef<string | null>(null)
  useEffect(() => {
    if (state?.running && isDone(state.running.action)) seen.current = state.running.id
    const last = state?.last
    if (last && seen.current && last.id === seen.current && isDone(last.action)) {
      seen.current = null
      toast(last.ok ? b.done[last.action] : `${b.failed[last.action]}: ${b.problems[last.error ?? ''] ?? a.errors.error}`)
    }
  }, [state, a, b])

  const take = async (action: 'backup' | 'image' | 'refresh') => {
    if (sending) return
    setSending(action)
    try {
      await admin.takeBackup(action)
      if (action !== 'refresh') toast(action === 'image' ? b.imageAsked : b.backupAsked)
      await fresh()
    } catch (error) {
      toast(problem(error))
    }
    setSending(null)
  }

  if (returning) return <ServerReturning image={returning} onFailed={(last) => {
    setReturning(null)
    toast(`${b.failed['restore-image']}: ${b.problems[last.error ?? ''] ?? a.errors.error}`)
    void fresh()
  }} />

  const images = state?.images
  const removable = images ? images.items.filter((item) => item.kind !== 'manual') : []
  const replaces = images && images.items.length >= images.slots ? removable.at(-1) : undefined
  const backups = state?.backups ?? []
  const shownBackups = allBackups ? backups : backups.slice(0, SHOWN)
  const blocked = working || Boolean(sending)

  return (
    <>
      <SectionHeader
        title={a.sections.backups}
        intro={b.intro}
        action={
          info?.available ? (
            <button type="button" onClick={() => void take('refresh')} disabled={Boolean(sending)} data-qa="backups-refresh" className={buttonClass('secondary')}>
              {sending === 'refresh' ? <LoaderMark size={18} /> : <RefreshCw size={18} className="text-icon" />}
              {a.common.refresh}
            </button>
          ) : undefined
        }
      />
      {load.loading && !info && (
        <div className="flex justify-center py-16">
          <LoaderMark size={40} />
        </div>
      )}
      {!info && load.error && (
        <Panel qa="admin-load-failed">
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <p role="alert" className="text-label text-danger">{load.error}</p>
            <button type="button" onClick={load.reload} className={buttonClass('secondary')}>
              {a.common.retry}
            </button>
          </div>
        </Panel>
      )}
      {info && !info.available && (
        <Panel qa="backups-unavailable">
          <p className="p-5 text-label text-fg-2">{b.unavailable}</p>
        </Panel>
      )}
      {info?.available && !state && (
        <Panel qa="backups-preparing">
          <div className="flex items-center gap-3 p-5">
            <LoaderMark size={24} />
            <p className="text-label text-fg-2">{b.preparing}</p>
          </div>
        </Panel>
      )}
      {info?.available && state && (
        <div className="flex max-w-[860px] flex-col gap-4" data-qa="admin-backups">
          <StatusPanel info={info} offline={offline} />

          <Panel title={b.imageTitle} qa="backups-images">
            <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
              <p className="text-label text-fg-2">{b.imageText(info.schedule.imageAt, images?.slots ?? 2)}</p>
              {images && !images.ready && <p className="rounded-control bg-warn-tint px-3 py-2.5 text-label text-warn">{b.imagesOff}</p>}
              {images?.ready && images.problem && <p className="rounded-control bg-warn-tint px-3 py-2.5 text-label text-warn">{b.imagesProblem}</p>}
              {images?.ready && (
                <div>
                  <BusyButton type="button" busy={sending === 'image'} disabled={blocked} onClick={() => setAsk({ kind: 'image' })} qa="backups-take-image">
                    <Server size={18} />
                    {b.takeImage}
                  </BusyButton>
                </div>
              )}
            </div>
            {images?.ready && (
              <ul className="divide-y divide-line border-t border-line">
                {images.items.length === 0 && <li className="px-4 py-4 text-label text-fg-3 sm:px-5">{b.noImages}</li>}
                {images.items.map((item) => (
                  <li key={item.id} data-qa="backup-image" data-id={item.id} data-kind={item.kind} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-subtle">
                      <Server size={20} className="text-icon" />
                    </span>
                    {/* An image's name has no spaces: it breaks anywhere rather than widen the row. */}
                    <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <p className="text-label text-fg">{item.at ? dates.dateTime(item.at) : item.name}</p>
                      <p className="mt-0.5 text-caption text-fg-3">
                        {b.imageKinds[item.kind]} · <bdi dir="ltr">{item.name}</bdi>
                      </p>
                      {item.expiresAt && <p className="text-caption text-fg-3">{b.expires(dates.day(item.expiresAt))}</p>}
                    </div>
                    <RestoreButton label={b.restore} detail={item.at ? dates.dateTime(item.at) : item.name} disabled={blocked} qa="backup-image-restore" onClick={() => setAsk({ kind: 'restore-image', item })} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title={b.dataTitle} qa="backups-data">
            <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
              <p className="text-label text-fg-2">{b.dataText(info.schedule.backupAt, info.schedule.backupsKept)}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <BusyButton type="button" busy={sending === 'backup'} disabled={blocked} onClick={() => void take('backup')} qa="backups-take-backup">
                  <DatabaseBackup size={18} />
                  {b.takeBackup}
                </BusyButton>
                {state.disk && state.disk.total > 0 && <p className="text-caption text-fg-3">{b.free(ltr(size(state.disk.free)), ltr(size(state.disk.total)))}</p>}
              </div>
            </div>
            <ul className="divide-y divide-line border-t border-line">
              {backups.length === 0 && <li className="px-4 py-4 text-label text-fg-3 sm:px-5">{b.noBackups}</li>}
              {shownBackups.map((item) => (
                <li key={item.name} data-qa="backup-data" data-name={item.name} data-kind={item.kind} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-subtle">
                    <Database size={20} className="text-icon" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-label text-fg">{dates.dateTime(item.at)}</p>
                    <p className="mt-0.5 text-caption text-fg-3">
                      {b.backupKinds[item.kind] ?? item.kind} · <bdi dir="ltr">{size(item.bytes)}</bdi>
                    </p>
                  </div>
                  <RestoreButton label={b.restore} detail={dates.dateTime(item.at)} disabled={blocked} qa="backup-data-restore" onClick={() => setAsk({ kind: 'restore-backup', item })} />
                </li>
              ))}
            </ul>
            {backups.length > SHOWN && !allBackups && (
              <div className="border-t border-line px-4 py-3 sm:px-5">
                <button type="button" onClick={() => setAllBackups(true)} data-qa="backups-show-all" className={buttonClass('ghost')}>
                  {b.showAll(backups.length)}
                </button>
              </div>
            )}
          </Panel>
        </div>
      )}

      <Confirm
        open={ask?.kind === 'image'}
        title={b.takeImageTitle}
        body={b.takeImageBody}
        confirm={b.takeImage}
        onClose={() => setAsk(null)}
        onConfirm={async () => {
          setAsk(null)
          await take('image')
        }}
      >
        {replaces && (
          <p data-qa="backups-replaces" className="mt-3 rounded-control bg-warn-tint px-3 py-2.5 text-label text-warn">
            <bdi>{b.takeImageReplaces(replaces.name, replaces.at ? dates.dateTime(replaces.at) : '')}</bdi>
          </p>
        )}
      </Confirm>
      <RestoreDialog
        ask={ask?.kind === 'restore-backup' || ask?.kind === 'restore-image' ? ask : null}
        onClose={() => setAsk(null)}
        onDone={(target) => {
          setAsk(null)
          if (target.kind === 'restore-image') {
            setReturning(target.item)
          } else {
            toast(b.restoreAsked)
            void fresh()
          }
        }}
      />
    </>
  )
}

/**
 * A row's restore button: its word and icon; on narrow phones the icon alone (a square as tall as the other
 * buttons, named for screen readers with the date it goes back to), so the date beside it keeps one line.
 */
function RestoreButton({ label, detail, disabled, qa, onClick }: { label: string; detail: string; disabled: boolean; qa: string; onClick: () => void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} aria-label={`${label}: ${detail}`} title={label} data-qa={qa} className={buttonClass('secondary', 'min-[440px]:w-auto min-[440px]:min-w-24 min-[440px]:px-4', 'icon')}>
      <RotateCcw size={18} className="text-icon" />
      <span className="hidden min-[440px]:inline" aria-hidden="true">
        {label}
      </span>
    </button>
  )
}

/** What the helper is doing, what it last did, and the server's own start time. */
function StatusPanel({ info, offline }: { info: Backups; offline: boolean }) {
  const a = useAdminText()
  const b = a.backups
  const dates = useDates()
  const state = info.state
  if (!state) return null
  const running = state.running && state.running.action !== 'refresh' ? state.running : null
  const waiting = info.waiting.find((item) => item.action !== 'refresh')
  const last: OpsDone | null = state.last && isDone(state.last.action) ? state.last : null
  return (
    <Panel qa="backups-status">
      <div className="flex flex-col gap-3 p-4 sm:p-5">
        {(running || waiting) && (
          <div className="flex items-center gap-3" data-qa="backups-running" data-action={running?.action ?? waiting?.action}>
            <LoaderMark size={24} />
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="text-label text-fg">{running ? (b.running[running.action as keyof typeof b.running] ?? b.waiting) : b.waiting}</p>
              {running?.startedAt && (
                <p className="text-caption text-fg-3">
                  <When iso={running.startedAt} /> · {a.common.by(personName(info.people, running.by, a))}
                </p>
              )}
            </div>
          </div>
        )}
        {!running && !waiting && last && (
          <div data-qa="backups-last" data-ok={last.ok ? 'true' : 'false'} data-action={last.action} className="flex flex-wrap items-start gap-3">
            <StatusPill tone={last.ok ? 'good' : 'bad'}>{last.ok ? b.done[last.action as Done] : b.failed[last.action as Done]}</StatusPill>
            {/* Names and addresses without spaces (an image's, an admin's e-mail) break anywhere rather than widen it. */}
            <div className="min-w-0 flex-1 text-caption text-fg-3 [overflow-wrap:anywhere]">
              {!last.ok && <p className="text-label text-danger">{b.problems[last.error ?? ''] ?? a.errors.error}</p>}
              <p>
                {last.finishedAt && <When iso={last.finishedAt} />} · {a.common.by(personName(info.people, last.by, a))}
                {last.result && (
                  <>
                    {' · '}
                    <bdi dir="ltr">{last.result}</bdi>
                  </>
                )}
              </p>
              {last.removed.map((name) => (
                <p key={name}>
                  <bdi>{b.removedOld(name)}</bdi>
                </p>
              ))}
            </div>
          </div>
        )}
        <p className="text-caption text-fg-3">
          {offline ? (
            <span data-qa="backups-offline" className="text-warn">
              {b.reconnecting}
            </span>
          ) : (
            <>
              {state.bootedAt && b.serverUp(dates.dateTime(state.bootedAt))}
              {state.bootedAt && state.updatedAt && ' · '}
              {state.updatedAt && b.updated(dates.ago(state.updatedAt))}
            </>
          )}
        </p>
      </div>
    </Panel>
  )
}

/** A restore: what it does, in words, and the word YES before it starts. */
function RestoreDialog({
  ask,
  onClose,
  onDone,
}: {
  ask: Extract<Ask, { kind: 'restore-backup' | 'restore-image' }> | null
  onClose: () => void
  onDone: (target: Extract<Ask, { kind: 'restore-backup' | 'restore-image' }>) => void
}) {
  const a = useAdminText()
  const b = a.backups
  const dates = useDates()
  const problem = useProblem()
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formId = 'backups-restore-form'

  useEffect(() => {
    if (!ask) return
    setWord('')
    setError(null)
    setBusy(false)
  }, [ask])

  if (!ask) return <FormDialog open={false} onClose={onClose} title="" qa="backups-restore">{null}</FormDialog>
  const image = ask.kind === 'restore-image'
  const when = ask.item.at ? dates.dateTime(ask.item.at) : ask.item.name

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || word !== 'YES') return
    setBusy(true)
    setError(null)
    try {
      await admin.restoreBackup(image ? 'image' : 'backup', image ? (ask.item as ImageItem).id : ask.item.name, word)
      onDone(ask)
    } catch (failure) {
      setError(problem(failure))
      setBusy(false)
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      title={image ? b.restoreImageTitle : b.restoreDataTitle}
      qa="backups-restore"
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass('secondary')}>
            {a.common.cancel}
          </button>
          <BusyButton busy={busy} form={formId} variant="destructive" disabled={word !== 'YES'} qa="backups-restore-confirm">
            <RotateCcw size={18} />
            {b.restoreNow}
          </BusyButton>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex items-center gap-3 rounded-control border border-line bg-subtle px-3 py-2.5">
          {image ? <Server size={20} className="shrink-0 text-icon" /> : <Database size={20} className="shrink-0 text-icon" />}
          <div className="min-w-0">
            <p className="text-label text-fg">{when}</p>
            <p className="text-caption text-fg-3">
              <bdi dir="ltr">{ask.item.name}</bdi>
            </p>
          </div>
        </div>
        <p className="text-label text-fg-2">{image ? b.restoreImageBody(when) : b.restoreDataBody(when)}</p>
        <Field label={b.typeYes} hint={b.typeYesHint}>
          {({ id, describedBy }) => (
            <input
              id={id}
              value={word}
              onChange={(event) => setWord(event.target.value.trim())}
              dir="ltr"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-describedby={describedBy}
              data-qa="backups-restore-word"
              className={cx(inputClass(), 'h-control max-w-[240px] font-medium tracking-wider')}
            />
          )}
        </Field>
        <FormError text={error} />
      </form>
    </FormDialog>
  )
}

/**
 * The whole server going back to an image: Contabo stops it, puts the image back and starts it (a few
 * minutes). The page asks the server every few seconds; once it has been away and answers again, the page
 * opens again by itself (the sign-in went back with everything else, so the console asks for it).
 */
function ServerReturning({ image, onFailed }: { image: ImageItem; onFailed: (last: OpsDone) => void }) {
  const a = useAdminText()
  const b = a.backups
  const dates = useDates()
  const [phase, setPhase] = useState<'asked' | 'down' | 'up'>('asked')
  const [slow, setSlow] = useState(false)
  const failed = useRef(onFailed)
  failed.current = onFailed

  useEffect(() => {
    const since = Date.now()
    let away = false
    let stopped = false
    const tick = async () => {
      let answered = false
      let report: Backups | null = null
      try {
        report = await admin.backups()
        answered = true
      } catch (error) {
        // Signed out means the server answered: the sessions went back with the rest.
        answered = error instanceof ApiError && error.status === 401
      }
      if (stopped) return
      if (!answered) {
        away = true
        setPhase('down')
      } else if (away) {
        stopped = true
        setPhase('up')
        window.setTimeout(() => window.location.reload(), 1200)
        return
      } else {
        // Still up: the helper may have reported that the restore could not start (say, the image is not
        // complete yet).
        const last = report?.state?.last
        if (last && last.action === 'restore-image' && last.target === image.id && !last.ok && last.finishedAt && Date.parse(last.finishedAt) >= since - 10_000) {
          stopped = true
          failed.current(last)
          return
        }
      }
      if (Date.now() - since > RETURN_SLOW_MS) setSlow(true)
    }
    const timer = window.setInterval(() => void tick(), RETURN_POLL_MS)
    void tick()
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [image.id])

  return (
    <div className="flex min-h-[60vh] items-center justify-center py-10">
      <Panel qa="backups-returning" className="w-full max-w-[560px]">
        <div className="flex flex-col items-center gap-4 p-6 text-center sm:p-8" data-phase={phase}>
          <LoaderMark size={48} />
          <h1 id="screen-title" tabIndex={-1} className="text-title-sm text-fg outline-none">
            {b.returnTitle}
          </h1>
          <p className="text-label text-fg">
            {image.at ? dates.dateTime(image.at) : ''} · <bdi dir="ltr">{image.name}</bdi>
          </p>
          <p className="text-label text-fg-2">{b.returnText}</p>
          <p role="status" className="text-label text-accent-text" data-qa="backups-returning-phase">
            {phase === 'asked' ? b.returnAsked : phase === 'down' ? b.returnDown : b.returnUp}
          </p>
          {slow && (
            <>
              <p className="text-label text-warn">{b.returnSlow}</p>
              <button type="button" onClick={() => window.location.reload()} className={buttonClass('secondary')}>
                {b.reload}
              </button>
            </>
          )}
        </div>
      </Panel>
    </div>
  )
}
