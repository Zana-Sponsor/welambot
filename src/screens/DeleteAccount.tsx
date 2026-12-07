import { useCallback, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Check, Trash2 } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { FormSheet } from '../components/Overlay'
import { BackButton, buttonClass, toast } from '../components/ui'
import { deleteAccount } from '../data/store'
import { profileText } from '../i18n/profile'
import { cx } from '../lib/cx'

/*
 * Deleting the account: Profile's last row opens it, as a screen of its own (the whole screen on a phone; on a
 * wider one, the tall sheet the template editor uses). The way back is the arrow at its top (and the phone's
 * Back, and Escape): there is no Cancel. Kept short: at its top the one sentence and the box to tick under it; at
 * its foot the red button, which works only once the box is ticked. The server deletes the account and all it
 * kept, and signs every device out (server/src/facebook.ts, deleteAccount); then the landing page, which says so.
 */

const LEAVE_TITLE = 'leave-title'

function LeaveContent({ busy, setBusy, onBack }: { busy: boolean; setBusy: (busy: boolean) => void; onBack: () => void }) {
  const { t, lang } = useSettings()
  const w = profileText[lang].leave
  const { navigate } = useRouterActions()
  const [sure, setSure] = useState(false)

  const run = async () => {
    if (!sure || busy) return
    setBusy(true)
    if (!(await deleteAccount())) {
      setBusy(false)
      toast(w.failed)
      return
    }
    navigate('/', { replace: true })
    toast(w.done)
  }

  return (
    <>
      {/* Its top: the way back at the start, then the title, as a screen opened from another one. */}
      <div className="flex min-h-14 shrink-0 items-center gap-1 border-b border-line pe-4 ps-1.5 sm:pe-6 sm:ps-3.5">
        <BackButton label={t.common.back} onClick={onBack} />
        <h2 id={LEAVE_TITLE} className="min-w-0 flex-1 truncate text-title text-fg">
          {w.title}
        </h2>
      </div>

      <div data-qa="leave-body" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="flex flex-col items-start p-4 sm:p-6">
          <span aria-hidden="true" data-qa="leave-mark" data-tone="bad" className="flex size-12 items-center justify-center rounded-control bg-danger-tint">
            <Trash2 size={24} className="text-danger" />
          </span>
          <p data-qa="leave-text" className="mt-4 text-body text-fg">
            {w.body}
          </p>

          {/* The box, right under the sentence: a soft card, all of it the box's label (as the template form's ticks). */}
          <label
            data-qa="leave-check"
            data-checked={sure ? 'true' : 'false'}
            className="mt-5 flex min-h-12.5 w-full cursor-pointer items-center gap-3 rounded-control border border-line bg-subtle px-4 py-2.5 shadow-row transition-colors duration-100 hover:border-line-strong"
          >
            <input type="checkbox" checked={sure} disabled={busy} onChange={() => setSure((value) => !value)} className="peer sr-only" />
            <span
              aria-hidden="true"
              className={cx(
                'inline-flex size-5 shrink-0 items-center justify-center rounded-mark border transition-colors duration-150',
                'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent',
                sure ? 'border-accent bg-accent' : 'border-line-strong bg-surface',
              )}
            >
              {sure && <Check size={14} className="text-on-accent" />}
            </span>
            <span className="min-w-0 flex-1 text-label text-fg">{w.check}</span>
          </label>
        </div>
      </div>

      {/* Its foot, always in sight on its light band: the red button alone, quiet (grey, unusable) until the box is ticked. */}
      <div data-qa="leave-foot" className="flex shrink-0 border-t border-line bg-subtle p-4 pb-[max(16px,env(safe-area-inset-bottom))] sm:justify-end sm:px-6">
        <button type="button" data-qa="leave-confirm" onClick={() => void run()} disabled={!sure} aria-busy={busy} className={buttonClass('destructive', 'w-full sm:w-auto sm:min-w-36')}>
          {busy && <LoaderMark size={16} inverse />}
          {busy ? w.busy : w.title}
        </button>
      </div>
    </>
  )
}

/** Deleting the account, from Profile. While the server deletes, the screen stays (Back and Escape wait). */
export function DeleteAccountSheet() {
  const { open, id } = usePanel('deleteAccount')
  const { closeOverlay } = useRouterActions()
  const [busy, setBusy] = useState(false)
  const back = useCallback(() => {
    if (!busy) closeOverlay()
  }, [busy, closeOverlay])
  return (
    <FormSheet open={open} onClose={back} labelledBy={LEAVE_TITLE} qa="leave">
      <LeaveContent key={id} busy={busy} setBusy={setBusy} onBack={back} />
    </FormSheet>
  )
}
