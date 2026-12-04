import { useState, type FormEvent } from 'react'
import { Field, inputClass, toast } from '../../components/ui'
import { cx } from '../../lib/cx'
import { admin } from './api'
import { BusyButton, FormError, Panel, SectionHeader, useConsole, useProblem } from './kit'
import { useAdminText } from './text'

/*
 * My account: the signed-in super admin changes their own password (with the current one). Every other
 * device is signed out after the change; this one stays signed in.
 */

export function MeSection() {
  const a = useAdminText()
  const { me } = useConsole()
  const problem = useProblem()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (next !== repeat) {
      setError(a.me.mismatch)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await admin.changeMyPassword(current, next)
      toast(a.me.changed)
      setCurrent('')
      setNext('')
      setRepeat('')
    } catch (failure) {
      setError(problem(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <SectionHeader title={a.sections.me} intro={a.common.signedInAs(me.email)} />
      <Panel title={a.me.title} className="max-w-[560px]">
        <form onSubmit={submit} data-qa="me-password" className="flex flex-col gap-4 p-4 sm:p-5">
          <p className="text-label text-fg-2">{a.me.intro}</p>
          {/* The e-mail, for password managers. */}
          <input type="email" autoComplete="username" value={me.email} readOnly hidden />
          <Field label={a.me.current}>
            {({ id }) => <input id={id} type="password" dir="ltr" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} data-qa="me-current" className={cx(inputClass(), 'h-control')} />}
          </Field>
          <Field label={a.me.next} hint={a.me.hint}>
            {({ id, describedBy }) => (
              <input id={id} type="password" dir="ltr" autoComplete="new-password" required minLength={12} value={next} aria-describedby={describedBy} onChange={(e) => setNext(e.target.value)} data-qa="me-next" className={cx(inputClass(), 'h-control')} />
            )}
          </Field>
          <Field label={a.me.repeat}>
            {({ id }) => <input id={id} type="password" dir="ltr" autoComplete="new-password" required minLength={12} value={repeat} onChange={(e) => setRepeat(e.target.value)} data-qa="me-repeat" className={cx(inputClass(), 'h-control')} />}
          </Field>
          <FormError text={error} />
          <div className="flex justify-end">
            <BusyButton busy={busy} qa="me-change">
              {a.me.change}
            </BusyButton>
          </div>
        </form>
      </Panel>
    </>
  )
}
