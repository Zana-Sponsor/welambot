import { useState, type FormEvent } from 'react'
import { useSettings } from '../../app/settings'
import { RowsSkeleton } from '../../components/RowsSkeleton'
import { UserPlus, Users } from '../../components/icons'
import { buttonClass, Field, inputClass, Segmented, toast } from '../../components/ui'
import { cx } from '../../lib/cx'
import { admin, type AdminUser, type Role } from './api'
import {
  BusyButton,
  Confirm,
  DataTable,
  Fact,
  FilterChips,
  FormDialog,
  FormError,
  ListState,
  LoadMore,
  SearchBox,
  SectionHeader,
  StatusPill,
  useConsole,
  useDates,
  useLoad,
  useMoney,
  usePaged,
  useProblem,
  When,
} from './kit'
import { PlanPill } from './Pages'
import { useAdminText } from './text'

/*
 * Accounts: every customer and admin, searchable by name, e-mail or phone. An account opens with its
 * pages and orders; a super admin can rename it, block or unblock it (it is signed out at once), change
 * its role, set a customer's password, or sign it out everywhere. Nobody changes their own role or blocks
 * themselves, and the last super admin stays (the server holds to both).
 */

type Filter = 'all' | 'customers' | 'admins' | 'blocked'

const FILTERS: Record<Filter, { role?: Role; status?: 'suspended' }> = {
  all: {},
  customers: { role: 'user' },
  admins: { role: 'super_admin' },
  blocked: { status: 'suspended' },
}

export function AccountsSection() {
  const a = useAdminText()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const list = usePaged(async (before) => {
    const page = await admin.users({ q, ...FILTERS[filter], before })
    return { items: page.users, next: page.next }
  }, `${q}|${filter}`)

  const replace = (user: AdminUser) => list.setItems((items) => items.map((item) => (item.id === user.id ? user : item)))

  return (
    <>
      <SectionHeader
        title={a.sections.accounts}
        action={
          <button type="button" onClick={() => setAdding(true)} data-qa="admin-add-account" className={buttonClass('primary')}>
            <UserPlus size={18} />
            {a.accounts.add}
          </button>
        }
      />
      <div className="mb-4 flex flex-col gap-3">
        <SearchBox label={a.accounts.searchLabel} value={q} onChange={setQ} qa="admin-search" />
        <FilterChips
          label={a.accounts.status}
          value={filter}
          onChange={setFilter}
          qa="admin-filter"
          options={(['all', 'customers', 'admins', 'blocked'] as const).map((value) => ({ value, label: a.accounts.filters[value] }))}
        />
      </div>
      <ListState loading={list.state === 'loading'} error={list.state === 'failed' ? list.error : null} empty={list.items.length === 0} emptyText={a.common.noResults} emptyBody={a.common.noResultsBody} onRetry={list.reload} icon={Users}>
        <DataTable
          label={a.sections.accounts}
          qa="admin-accounts"
          rows={list.items}
          rowKey={(user) => user.id}
          onOpen={(user) => setOpen(user.id)}
          title={(user) => <bdi>{user.name}</bdi>}
          sub={(user) => (
            <>
              <bdi>{user.email ?? user.phone ?? '—'}</bdi>
              {user.role === 'super_admin' && <span className="text-accent-text"> · {a.roles.super_admin}</span>}
            </>
          )}
          aside={(user) => <UserStatusPill user={user} />}
          columns={[
            {
              key: 'name',
              header: a.accounts.name,
              cell: (user) => (
                <span className="block min-w-0">
                  <span className="block break-words">
                    <bdi>{user.name}</bdi>
                  </span>
                  <span className="block break-words text-caption text-fg-2">
                    <bdi>{user.email ?? user.phone ?? '—'}</bdi>
                  </span>
                </span>
              ),
            },
            { key: 'role', header: a.accounts.role, cell: (user) => <RolePill role={user.role} /> },
            { key: 'status', header: a.accounts.status, cell: (user) => <UserStatusPill user={user} /> },
            { key: 'last', header: a.accounts.lastLogin, cell: (user) => (user.lastLoginAt ? <When iso={user.lastLoginAt} /> : <span className="text-fg-3">{a.common.never}</span>) },
            { key: 'joined', header: a.accounts.joined, cell: (user) => <When iso={user.createdAt} className="text-fg-2" /> },
          ]}
        />
        <LoadMore next={list.next} busy={list.state === 'more'} onMore={list.more} />
      </ListState>
      <AccountDialog id={open} onClose={() => setOpen(null)} onChanged={replace} />
      <NewAccountDialog
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(user) => {
          setAdding(false)
          list.setItems((items) => [user, ...items])
          setOpen(user.id)
        }}
      />
    </>
  )
}

/** A role is not a state: its word alone, an admin's in blue. */
export function RolePill({ role }: { role: Role }) {
  const a = useAdminText()
  return <span className={cx('text-label', role === 'super_admin' ? 'text-accent-text' : 'text-fg-2')}>{role === 'super_admin' ? a.roles.super_admin : a.roles.user}</span>
}

export function UserStatusPill({ user }: { user: Pick<AdminUser, 'status'> }) {
  const a = useAdminText()
  return user.status === 'active' ? (
    <StatusPill tone="good" qa="user-status">
      {a.status.active}
    </StatusPill>
  ) : (
    <StatusPill tone="bad" qa="user-status">
      {a.status.blocked}
    </StatusPill>
  )
}

type Ask = 'block' | 'unblock' | 'role' | 'signout' | null

function AccountDialog({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: (user: AdminUser) => void }) {
  const a = useAdminText()
  const { t } = useSettings()
  const { me } = useConsole()
  const problem = useProblem()
  const money = useMoney()
  const dates = useDates()
  const details = useLoad(() => (id ? admin.user(id) : Promise.resolve(null)), id ?? '')
  const [ask, setAsk] = useState<Ask>(null)
  const [editing, setEditing] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const user = details.data?.user.id === id ? details.data.user : null
  const yourself = user?.id === me.id

  const apply = (next: AdminUser) => {
    details.setData((current) => (current ? { ...current, user: next } : current))
    onChanged(next)
  }

  const change = async (patch: Parameters<typeof admin.updateUser>[1], done: string) => {
    if (!user) return
    try {
      const { user: saved } = await admin.updateUser(user.id, patch)
      apply(saved)
      toast(done)
      setAsk(null)
    } catch (error) {
      toast(problem(error))
    }
  }

  return (
    <FormDialog open={id !== null} onClose={onClose} title={user?.name ?? a.sections.accounts} qa="admin-account">
      {!user && !details.error && <RowsSkeleton label={a.common.loading} mark="square" count={3} qa="admin-loading" />}
      {details.error && <FormError text={details.error} />}
      {user && details.data && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <RolePill role={user.role} />
            <UserStatusPill user={user} />
            {yourself && <StatusPill tone="neutral">{a.accounts.yourself}</StatusPill>}
          </div>
          {editing ? (
            <EditAccount
              user={user}
              onCancel={() => setEditing(false)}
              onSaved={(saved) => {
                apply(saved)
                setEditing(false)
                toast(a.common.saved)
              }}
            />
          ) : (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Fact label={a.accounts.email}>
                <bdi>{user.email ?? '—'}</bdi>
              </Fact>
              <Fact label={a.accounts.phone}>
                <bdi dir="ltr">{user.phone ?? '—'}</bdi>
              </Fact>
              <Fact label={a.accounts.signsIn}>{user.signsInWith.password ? a.accounts.withPassword : user.signsInWith.facebook ? a.accounts.withFacebook : a.accounts.noSignIn}</Fact>
              <Fact label={a.accounts.lastLogin}>{user.lastLoginAt ? dates.dateTime(user.lastLoginAt) : a.common.never}</Fact>
              <Fact label={a.accounts.joined}>{dates.day(user.createdAt)}</Fact>
            </dl>
          )}

          {!editing && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <button type="button" onClick={() => setEditing(true)} data-qa="account-edit" className={buttonClass('secondary')}>
                {a.common.change}
              </button>
              {!yourself &&
                (user.status === 'active' ? (
                  <button type="button" onClick={() => setAsk('block')} data-qa="account-block" className={buttonClass('danger')}>
                    {a.accounts.block}
                  </button>
                ) : (
                  <button type="button" onClick={() => setAsk('unblock')} data-qa="account-unblock" className={buttonClass('secondary')}>
                    {a.accounts.unblock}
                  </button>
                ))}
              {!yourself && (
                <button type="button" onClick={() => setAsk('role')} data-qa="account-role" className={buttonClass('secondary')}>
                  {user.role === 'super_admin' ? a.accounts.makeCustomer : a.accounts.makeAdmin}
                </button>
              )}
              {user.role === 'user' && user.email && (
                <button type="button" onClick={() => setPasswordOpen(true)} data-qa="account-password" className={buttonClass('secondary')}>
                  {a.accounts.setPassword}
                </button>
              )}
              <button type="button" onClick={() => setAsk('signout')} data-qa="account-signout" className={buttonClass('secondary')}>
                {a.accounts.signOutAll}
              </button>
            </div>
          )}

          {passwordOpen && <SetPassword user={user} onDone={() => setPasswordOpen(false)} />}

          <section aria-label={a.accounts.pages}>
            <h3 className="text-label text-fg-2">{a.accounts.pages}</h3>
            {details.data.pages.length === 0 ? (
              <p className="mt-2 text-label text-fg-3">{a.accounts.noPages}</p>
            ) : (
              <ul className="mt-2 flex flex-col divide-y divide-line rounded-control border border-line">
                {details.data.pages.map((page) => (
                  <li key={page.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block break-words text-label text-fg">
                        <bdi>{page.name}</bdi>
                      </span>
                      <span className="block text-caption text-fg-3">{a.platforms[page.platform]}</span>
                    </span>
                    <PlanPill page={page} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label={a.accounts.orders}>
            <h3 className="text-label text-fg-2">{a.accounts.orders}</h3>
            {details.data.orders.length === 0 ? (
              <p className="mt-2 text-label text-fg-3">{a.accounts.noOrders}</p>
            ) : (
              <ul className="mt-2 flex flex-col divide-y divide-line rounded-control border border-line">
                {details.data.orders.map((order) => (
                  <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block break-words text-label text-fg">
                        {t.packages[order.packageId]} · <bdi>{details.data?.pageNames[order.pageId]?.name ?? '—'}</bdi>
                      </span>
                      <span className="block text-caption text-fg-3">
                        <bdi>{money(order.amount)}</bdi> · {dates.day(order.createdAt)}
                      </span>
                    </span>
                    <OrderStatusPill status={order.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {user && (
        <>
          <Confirm
            open={ask === 'block'}
            title={a.accounts.blockTitle(user.name)}
            body={a.accounts.blockBody}
            confirm={a.accounts.block}
            variant="destructive"
            onClose={() => setAsk(null)}
            onConfirm={() => change({ status: 'suspended' }, a.accounts.blocked)}
          />
          <Confirm
            open={ask === 'unblock'}
            title={a.accounts.unblockTitle(user.name)}
            body={a.accounts.unblockBody}
            confirm={a.accounts.unblock}
            onClose={() => setAsk(null)}
            onConfirm={() => change({ status: 'active' }, a.accounts.unblocked)}
          />
          <Confirm
            open={ask === 'role'}
            title={a.accounts.roleTitle(user.name)}
            body={user.role === 'super_admin' ? a.accounts.toCustomerBody : a.accounts.toAdminBody}
            confirm={user.role === 'super_admin' ? a.accounts.makeCustomer : a.accounts.makeAdmin}
            variant={user.role === 'super_admin' ? 'destructive' : 'primary'}
            onClose={() => setAsk(null)}
            onConfirm={() => change({ role: user.role === 'super_admin' ? 'user' : 'super_admin' }, a.accounts.roleChanged)}
          />
          <Confirm
            open={ask === 'signout'}
            title={a.accounts.signOutAll}
            body={a.accounts.signOutAllBody}
            confirm={a.accounts.signOutAll}
            onClose={() => setAsk(null)}
            onConfirm={async () => {
              try {
                const { ended } = await admin.signOutEverywhere(user.id)
                toast(a.accounts.signedOut(ended))
                setAsk(null)
              } catch (error) {
                toast(problem(error))
              }
            }}
          />
        </>
      )}
    </FormDialog>
  )
}

export function OrderStatusPill({ status }: { status: 'pending' | 'paid' | 'cancelled' | 'refunded' }) {
  const a = useAdminText()
  const tone = status === 'paid' ? 'good' : status === 'pending' ? 'warn' : status === 'refunded' ? 'bad' : 'neutral'
  return (
    <StatusPill tone={tone} qa="order-status">
      {a.status.order[status]}
    </StatusPill>
  )
}

function EditAccount({ user, onCancel, onSaved }: { user: AdminUser; onCancel: () => void; onSaved: (user: AdminUser) => void }) {
  const a = useAdminText()
  const problem = useProblem()
  const [name, setName] = useState(user.name)
  const [phone, setPhone] = useState(user.phone ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const { user: saved } = await admin.updateUser(user.id, { name: name.trim(), phone: phone.trim() || null })
      onSaved(saved)
    } catch (failure) {
      setError(problem(failure))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} data-qa="account-edit-form" className="flex flex-col gap-4">
      <Field label={a.accounts.name}>{({ id }) => <input id={id} required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={cx(inputClass(), 'h-control')} />}</Field>
      <Field label={`${a.accounts.phone} (${a.common.optional})`}>
        {({ id }) => <input id={id} type="tel" dir="ltr" maxLength={24} value={phone} onChange={(e) => setPhone(e.target.value)} className={cx(inputClass(), 'h-control rtl:text-right')} />}
      </Field>
      <FormError text={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className={buttonClass('secondary')}>
          {a.common.cancel}
        </button>
        <BusyButton busy={busy} qa="account-save">
          {a.common.save}
        </BusyButton>
      </div>
    </form>
  )
}

function SetPassword({ user, onDone }: { user: AdminUser; onDone: () => void }) {
  const a = useAdminText()
  const problem = useProblem()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await admin.setPassword(user.id, password)
      toast(a.accounts.passwordSet)
      onDone()
    } catch (failure) {
      setError(problem(failure))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} data-qa="account-password-form" className="flex flex-col gap-3 rounded-control border border-line bg-subtle p-4">
      <Field label={a.accounts.setPassword} hint={a.accounts.setPasswordHint}>
        {({ id, describedBy }) => (
          <input id={id} type="password" dir="ltr" autoComplete="new-password" required minLength={12} value={password} aria-describedby={describedBy} onChange={(e) => setPassword(e.target.value)} className={cx(inputClass(), 'h-control')} />
        )}
      </Field>
      <FormError text={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onDone} className={buttonClass('secondary')}>
          {a.common.cancel}
        </button>
        <BusyButton busy={busy} qa="account-password-save">
          {a.accounts.setPassword}
        </BusyButton>
      </div>
    </form>
  )
}

function NewAccountDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (user: AdminUser) => void }) {
  const a = useAdminText()
  const problem = useProblem()
  const [role, setRole] = useState<Role>('user')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formId = 'admin-new-account'

  const reset = () => {
    setRole('user')
    setName('')
    setEmail('')
    setPhone('')
    setPassword('')
    setError(null)
    setBusy(false)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const { user } = await admin.createUser({
        name: name.trim(),
        role,
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(password ? { password } : {}),
      })
      toast(a.accounts.created)
      reset()
      onCreated(user)
    } catch (failure) {
      setError(problem(failure))
      setBusy(false)
    }
  }

  const admin_ = role === 'super_admin'
  return (
    <FormDialog
      open={open}
      onClose={() => {
        reset()
        onClose()
      }}
      title={a.accounts.add}
      qa="admin-new-account"
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass('secondary')}>
            {a.common.cancel}
          </button>
          <BusyButton busy={busy} form={formId} qa="new-account-create">
            {a.common.create}
          </BusyButton>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <Segmented
          name="new-account-role"
          legend={a.accounts.role}
          value={role}
          onChange={setRole}
          options={[
            { value: 'user', label: a.roles.user },
            { value: 'super_admin', label: a.roles.super_admin },
          ]}
        />
        {admin_ && <p className="bg-warn-tint px-3 py-2.5 text-label text-warn">{a.accounts.adminNeeds}</p>}
        <Field label={a.accounts.name}>
          {({ id }) => <input id={id} required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} data-qa="new-account-name" className={cx(inputClass(), 'h-control')} />}
        </Field>
        <Field label={admin_ ? a.accounts.email : `${a.accounts.email} (${a.common.optional})`}>
          {({ id }) => <input id={id} type="email" dir="ltr" required={admin_} value={email} onChange={(e) => setEmail(e.target.value)} data-qa="new-account-email" className={cx(inputClass(), 'h-control')} />}
        </Field>
        <Field label={`${a.accounts.phone} (${a.common.optional})`}>
          {({ id }) => <input id={id} type="tel" dir="ltr" maxLength={24} value={phone} onChange={(e) => setPhone(e.target.value)} data-qa="new-account-phone" className={cx(inputClass(), 'h-control rtl:text-right')} />}
        </Field>
        <Field label={admin_ ? a.accounts.password : `${a.accounts.password} (${a.common.optional})`} hint={a.accounts.passwordHint}>
          {({ id, describedBy }) => (
            <input id={id} type="password" dir="ltr" autoComplete="new-password" required={admin_} minLength={12} value={password} aria-describedby={describedBy} onChange={(e) => setPassword(e.target.value)} data-qa="new-account-password" className={cx(inputClass(), 'h-control')} />
          )}
        </Field>
        <FormError text={error} />
      </form>
    </FormDialog>
  )
}
