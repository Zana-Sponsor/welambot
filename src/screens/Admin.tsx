import { useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { adminPath, Link, type AdminSection } from '../app/router'
import { useSettings } from '../app/settings'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { Drawer } from '../components/Overlay'
import {
  ChartColumn,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PanelsTopLeft,
  Power,
  Receipt,
  ScrollText,
  Tag,
  Users,
  X,
  type IconComponent,
} from '../components/icons'
import { Logo } from '../components/Logo'
import { buttonClass, Field, inputClass } from '../components/ui'
import { ApiError, currentUser, signIn, signOut, type SignedInUser } from '../data/api'
import { cx } from '../lib/cx'
import { useIsDesktop } from '../lib/hooks'
import { LanguageSelect, PublicHeader } from '../shell/PublicHeader'
import { AccountsSection } from './admin/Accounts'
import { AppSection } from './admin/AppStatus'
import { ConsoleContext, type ConsoleValue } from './admin/kit'
import { LogsSection } from './admin/Logs'
import { MeSection } from './admin/Me'
import { NoticesSection } from './admin/Notices'
import { OrdersSection } from './admin/Orders'
import { OverviewSection } from './admin/Overview'
import { PackagesSection } from './admin/Packages'
import { PagesSection } from './admin/Pages'
import { SalesSection } from './admin/Sales'
import { useAdminText, type AdminText } from './admin/text'

/*
 * The admin console (welambot.com/admin). A super admin signs in with e-mail and password and runs
 * Welambot from here: accounts, pages and plans, orders and sales, prices and offers, notices, opening and
 * closing the app, and the logs. The server refuses anything from anyone who is not a super admin,
 * whatever this page does; the sign-in is a cookie no script can read, so this page only asks the server
 * who is signed in.
 */

type Access = 'checking' | 'signed-out' | 'admin' | 'denied'

const accessOf = (user: SignedInUser | null): Access => (!user ? 'signed-out' : user.role === 'super_admin' ? 'admin' : 'denied')

export function AdminScreen({ section }: { section: AdminSection }) {
  const [user, setUser] = useState<SignedInUser | null>(null)
  const [access, setAccess] = useState<Access>('checking')

  useEffect(() => {
    let cancelled = false
    currentUser()
      .then((found) => {
        if (cancelled) return
        setUser(found)
        setAccess(accessOf(found))
      })
      .catch(() => {
        // The server cannot be reached: the form says so if a sign-in fails too.
        if (!cancelled) setAccess('signed-out')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const leave = useCallback(() => {
    signOut().catch(() => undefined)
    setUser(null)
    setAccess('signed-out')
  }, [])

  const ended = useCallback(() => {
    setUser(null)
    setAccess('signed-out')
  }, [])

  if (access === 'admin' && user) return <Console section={section} user={user} onSignOut={leave} onSignedOut={ended} />
  return (
    <Gate
      access={access}
      user={user}
      onSignOut={leave}
      onSignedIn={(next) => {
        setUser(next)
        setAccess(accessOf(next))
      }}
    />
  )
}

/** Before the console: checking, the sign-in form, or "this account is not an admin". */
function Gate({ access, user, onSignedIn, onSignOut }: { access: Access; user: SignedInUser | null; onSignedIn: (user: SignedInUser) => void; onSignOut: () => void }) {
  const { t } = useSettings()
  return (
    <div data-qa="admin" data-section="gate" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-8 outline-none lg:px-8 lg:py-12">
        <h1 id="screen-title" tabIndex={-1} className="text-display-sm text-fg outline-none">
          {t.admin.title}
        </h1>
        {access === 'checking' && <ScreenLoader label={t.common.loading} />}
        {access === 'signed-out' && <SignInForm onSignedIn={onSignedIn} />}
        {access === 'denied' && user && (
          <>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-y border-line py-3">
              <p className="text-label text-fg-2">
                <bdi>{t.admin.signedInAs(user.email)}</bdi>
              </p>
              <button type="button" onClick={onSignOut} data-qa="admin-sign-out" className={buttonClass('secondary')}>
                {t.admin.signOut}
              </button>
            </div>
            <p role="alert" data-qa="admin-denied" className="mt-6 bg-danger-tint px-4 py-3 text-label text-danger">
              <bdi>{t.admin.notAdmin(user.email)}</bdi>
            </p>
          </>
        )}
      </main>
    </div>
  )
}

function SignInForm({ onSignedIn }: { onSignedIn: (user: SignedInUser) => void }) {
  const { t } = useSettings()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      onSignedIn(await signIn(email.trim(), password))
    } catch (problem) {
      const status = problem instanceof ApiError ? problem.status : 0
      setError(status === 400 || status === 401 ? t.admin.wrong : status === 429 ? t.admin.tooMany : status === 403 ? t.admin.blocked : t.admin.offline)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} data-qa="admin-sign-in" className="mt-8 w-full max-w-[440px] border border-line bg-surface p-6 shadow-card sm:p-8">
      <h2 className="text-title text-fg">{t.admin.signInTitle}</h2>
      <p className="mt-1 text-label text-fg-2">{t.admin.intro}</p>
      <div className="mt-5 flex flex-col gap-4">
        <Field label={t.admin.email}>
          {({ id }) => (
            <input id={id} type="email" dir="ltr" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={cx(inputClass(), 'h-12')} />
          )}
        </Field>
        <Field label={t.admin.password} error={error ?? undefined}>
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              type="password"
              dir="ltr"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              className={cx(inputClass(invalid), 'h-12')}
            />
          )}
        </Field>
      </div>
      <button type="submit" aria-busy={busy} data-qa="admin-sign-in-button" className={buttonClass('primary', 'mt-6 h-12 w-full text-body')}>
        {busy && <LoaderMark size={22} inverse />}
        {busy ? t.admin.signingIn : t.admin.signIn}
      </button>
    </form>
  )
}

// ------------------------------------------------------------------ the console
interface NavItem {
  section: AdminSection
  icon: IconComponent
}

const NAV: readonly { group: keyof AdminText['groups'] | null; items: readonly NavItem[] }[] = [
  { group: null, items: [{ section: 'overview', icon: LayoutDashboard }] },
  {
    group: 'customers',
    items: [
      { section: 'accounts', icon: Users },
      { section: 'pages', icon: PanelsTopLeft },
    ],
  },
  {
    group: 'money',
    items: [
      { section: 'orders', icon: Receipt },
      { section: 'sales', icon: ChartColumn },
      { section: 'packages', icon: Tag },
    ],
  },
  { group: 'messages', items: [{ section: 'notices', icon: Megaphone }] },
  {
    group: 'system',
    items: [
      { section: 'app', icon: Power },
      { section: 'logs', icon: ScrollText },
      { section: 'me', icon: KeyRound },
    ],
  },
]

function Console({ section, user, onSignOut, onSignedOut }: { section: AdminSection; user: SignedInUser; onSignOut: () => void; onSignedOut: () => void }) {
  const a = useAdminText()
  const desktop = useIsDesktop()
  const [menuOpen, setMenuOpen] = useState(false)
  const value = useMemo<ConsoleValue>(() => ({ me: { id: user.id ?? '', email: user.email, name: user.name ?? user.email }, signedOut: onSignedOut }), [user, onSignedOut])
  const menuTitle = useId()

  // The section changed (a link in the menu): the menu closes.
  useEffect(() => setMenuOpen(false), [section])

  const nav = (onClose?: () => void) => <ConsoleNav section={section} email={user.email} onSignOut={onSignOut} onClose={onClose} titleId={onClose ? menuTitle : undefined} />

  return (
    <ConsoleContext.Provider value={value}>
      <div data-qa="admin" data-section={section} className="min-h-dvh bg-bg lg:flex">
        {desktop ? (
          <aside className="sticky top-0 h-dvh w-64 shrink-0 overflow-y-auto border-e border-line bg-surface">{nav()}</aside>
        ) : (
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-bg pe-3 ps-1.5">
            <button type="button" aria-label={a.common.menu} aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} data-qa="admin-menu" className="inline-flex size-11 items-center justify-center rounded-control hover:bg-subtle">
              <Menu size={22} className="text-icon" />
            </button>
            <span className="min-w-0 flex-1 break-words text-title-sm text-fg">{a.console}</span>
            <Logo variant="mark" height={26} decorative />
          </header>
        )}
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 pb-16 pt-6 outline-none sm:px-6 lg:px-10 lg:pt-10">
          <div key={section} className="mx-auto max-w-[1200px] animate-screen-in">
            <SectionContent section={section} />
          </div>
        </main>
        {!desktop && (
          <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} labelledBy={menuTitle} qa="admin-drawer">
            {nav(() => setMenuOpen(false))}
          </Drawer>
        )}
      </div>
    </ConsoleContext.Provider>
  )
}

function SectionContent({ section }: { section: AdminSection }): ReactNode {
  switch (section) {
    case 'overview':
      return <OverviewSection />
    case 'accounts':
      return <AccountsSection />
    case 'pages':
      return <PagesSection />
    case 'orders':
      return <OrdersSection />
    case 'sales':
      return <SalesSection />
    case 'packages':
      return <PackagesSection />
    case 'notices':
      return <NoticesSection />
    case 'app':
      return <AppSection />
    case 'logs':
      return <LogsSection />
    case 'me':
      return <MeSection />
  }
}

function ConsoleNav({ section, email, onSignOut, onClose, titleId }: { section: AdminSection; email: string; onSignOut: () => void; onClose?: () => void; titleId?: string }) {
  const a = useAdminText()
  return (
    <div className="flex min-h-full flex-col">
      <header className="flex h-16 shrink-0 items-center gap-2 pe-1.5 ps-5">
        <Link to="/admin" aria-label={`Welambot, ${a.sections.overview}`} className="flex h-11 items-center">
          <Logo height={24} decorative />
        </Link>
        <span id={titleId} className="min-w-0 flex-1 break-words text-caption text-fg-3">
          {a.console}
        </span>
        {onClose && (
          <button type="button" aria-label={a.common.close} onClick={onClose} data-qa="admin-menu-close" className="inline-flex size-11 items-center justify-center rounded-control hover:bg-subtle">
            <X size={22} className="text-icon" />
          </button>
        )}
      </header>
      <nav aria-label={a.common.menu} data-qa="admin-nav" className="flex-1 px-3 pb-4">
        {NAV.map(({ group, items }) => (
          <div key={group ?? 'top'} className="mt-3 first:mt-1">
            {group && <p className="px-3 pb-1 pt-2 text-caption text-fg-3">{a.groups[group]}</p>}
            <ul className="flex flex-col gap-0.5">
              {items.map((item) => {
                const Icon = item.icon
                const active = item.section === section
                return (
                  <li key={item.section}>
                    <Link
                      to={adminPath(item.section)}
                      aria-current={active ? 'page' : undefined}
                      data-qa="admin-nav-item"
                      data-section={item.section}
                      className={cx(
                        'flex h-11 items-center gap-3 rounded-control px-3 text-label transition-colors duration-100',
                        active ? 'bg-tint text-accent-text' : 'text-fg hover:bg-subtle',
                      )}
                    >
                      <Icon size={20} className={cx('shrink-0', active ? 'text-accent dark:text-accent-text' : 'text-icon')} />
                      {a.sections[item.section]}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-line p-3">
        <p className="break-words px-1 text-caption text-fg-3">
          <bdi>{a.common.signedInAs(email)}</bdi>
        </p>
        <div className="mt-2 flex items-center gap-2">
          <LanguageSelect className="min-w-0 flex-1 [&>select]:w-full" />
          <button type="button" onClick={onSignOut} data-qa="admin-sign-out" className={buttonClass('secondary', 'px-3')}>
            <LogOut size={18} className="text-icon rtl:-scale-x-100" />
            {a.common.signOut}
          </button>
        </div>
      </div>
    </div>
  )
}
