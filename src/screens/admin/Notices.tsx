import { useState, type FormEvent } from 'react'
import { Megaphone, Send, Trash2 } from '../../components/icons'
import { Field, inputClass, Segmented, TextArea, toast } from '../../components/ui'
import { cx } from '../../lib/cx'
import { admin, type AdminUser, type Notice } from './api'
import { AccountPicker, BusyButton, Confirm, FormError, ListState, LoadMore, Panel, personName, SectionHeader, useDates, usePaged, useProblem } from './kit'
import { useAdminText } from './text'

/*
 * Notices: a message to every customer, or to one, shown in their app. Sent notices are listed newest
 * first; one sent by mistake can be taken back.
 */

const TITLE_MAX = 120
const BODY_MAX = 2000

export function NoticesSection() {
  const a = useAdminText()
  const list = usePaged(async (before) => {
    const page = await admin.notices(before)
    return { items: page.notices, next: page.next, people: page.people }
  }, 'notices')

  return (
    <>
      <SectionHeader title={a.sections.notices} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Compose
          onSent={(notice, to) => {
            list.setItems((items) => [notice, ...items])
            if (to) list.reload()
          }}
        />
        {/* As the logs and the backups: rows from edge to edge under the heading, a line between them. */}
        <Panel title={a.notices.history} qa="admin-notices">
          <ListState framed loading={list.state === 'loading'} error={list.state === 'failed' ? list.error : null} empty={list.items.length === 0} emptyText={a.notices.empty} emptyBody={a.notices.emptyBody} onRetry={list.reload} icon={Megaphone}>
            <ul className="divide-y divide-line">
              {list.items.map((notice) => (
                <NoticeRow key={notice.id} notice={notice} who={notice.audience === 'all' ? a.notices.toAll : a.notices.toOne(personName(list.people, notice.userId, a))} by={personName(list.people, notice.createdBy, a)} onDeleted={() => list.setItems((items) => items.filter((item) => item.id !== notice.id))} />
              ))}
            </ul>
            {list.next && (
              <div className="px-5 pb-5">
                <LoadMore next={list.next} busy={list.state === 'more'} onMore={list.more} />
              </div>
            )}
          </ListState>
        </Panel>
      </div>
    </>
  )
}

function NoticeRow({ notice, who, by, onDeleted }: { notice: Notice; who: string; by: string; onDeleted: () => void }) {
  const a = useAdminText()
  const dates = useDates()
  const problem = useProblem()
  const [ask, setAsk] = useState(false)
  return (
    <li data-qa="notice-row" className="flex items-start gap-3 px-5 py-4">
      <div className="min-w-0 flex-1">
        <p className="text-label text-fg">
          <bdi>{notice.title}</bdi>
        </p>
        <p className="mt-0.5 whitespace-pre-line break-words text-label text-fg-2">
          <bdi>{notice.body}</bdi>
        </p>
        <p className="mt-1.5 text-caption text-fg-3">
          <bdi>{who}</bdi> · {dates.dateTime(notice.createdAt)} · <bdi>{a.common.by(by)}</bdi>
        </p>
      </div>
      <button type="button" aria-label={`${a.notices.delete}: ${notice.title}`} onClick={() => setAsk(true)} data-qa="notice-delete" data-tone="bad" className="-me-2 inline-flex size-control shrink-0 items-center justify-center rounded-control text-danger hover:bg-danger-tint">
        <Trash2 size={18} />
      </button>
      <Confirm
        open={ask}
        title={a.notices.deleteTitle}
        body={a.notices.deleteBody}
        confirm={a.notices.delete}
        variant="destructive"
        onClose={() => setAsk(false)}
        onConfirm={async () => {
          try {
            await admin.deleteNotice(notice.id)
            toast(a.notices.deleted)
            setAsk(false)
            onDeleted()
          } catch (error) {
            toast(problem(error))
          }
        }}
      />
    </li>
  )
}

function Compose({ onSent }: { onSent: (notice: Notice, to: AdminUser | null) => void }) {
  const a = useAdminText()
  const problem = useProblem()
  const [audience, setAudience] = useState<'all' | 'user'>('all')
  const [to, setTo] = useState<AdminUser | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (audience === 'user' && !to) {
      setError(a.fieldInvalid(a.notices.customer))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { notice } = await admin.sendNotice({ audience, ...(audience === 'user' && to ? { userId: to.id } : {}), title: title.trim(), body: body.trim() })
      toast(a.notices.sent)
      onSent(notice, audience === 'user' ? to : null)
      setTitle('')
      setBody('')
    } catch (failure) {
      setError(problem(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title={a.notices.compose}>
      <form onSubmit={submit} data-qa="notice-compose" className="flex flex-col gap-4 p-5">
        <Segmented
          name="notice-audience"
          legend={a.notices.audience}
          value={audience}
          onChange={setAudience}
          options={[
            { value: 'all', label: a.notices.everyone },
            { value: 'user', label: a.notices.oneCustomer },
          ]}
        />
        {audience === 'user' && <AccountPicker label={a.notices.customer} value={to} onChange={setTo} role="user" qa="notice-customer" />}
        <Field label={a.notices.title}>
          {({ id }) => <input id={id} required maxLength={TITLE_MAX} value={title} onChange={(e) => setTitle(e.target.value)} data-qa="notice-title" className={cx(inputClass(), 'h-control')} />}
        </Field>
        <Field label={a.notices.body} hint={`\u2066${body.length} / ${BODY_MAX}\u2069`}>
          {({ id, describedBy }) => (
            <TextArea id={id} required maxLength={BODY_MAX} value={body} aria-describedby={describedBy} onChange={(e) => setBody(e.target.value)} data-qa="notice-body" />
          )}
        </Field>
        <FormError text={error} />
        <div className="flex justify-end">
          <BusyButton busy={busy} qa="notice-send">
            <Send size={18} />
            {a.notices.send}
          </BusyButton>
        </div>
      </form>
    </Panel>
  )
}
