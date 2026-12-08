import { useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { adminPath, Link, useRouterActions, type AdminSection } from '../app/router'
import { useSettings } from '../app/settings'
import { LoaderMark, ScreenLoader } from '../components/Loader'
import { Drawer } from '../components/Overlay'
import {
  ChartColumn,
  DatabaseBackup,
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
import { ScreenFrame } from '../components/ScreenFrame'
import { Avatar, buttonClass, Field, IconButton, inputClass } from '../components/ui'
import { ApiError, currentUser, signIn, signOut, type SignedInUser } from '../data/api'
import { cx } from '../lib/cx'
import { useIsDesktop, useScrolled } from '../lib/hooks'
import { LanguageSelect, PublicHeader } from '../shell/PublicHeader'
import { AccountsSection } from './admin/Accounts'
import { AppSection } from './admin/AppStatus'
import { BackupsSection } from './admin/Backups'
import { ConsoleContext, type ConsoleValue } from './admin/kit'
import { LogsSection } from './admin/Logs'
import { MeSection } from './admin/Me'
import { NoticesSection } from './admin/Notices'
import { OrdersSection } from './admin/Orders'
import { OverviewSection } from './admin/Overview'
import { PackagesSection } from './admin/Packages'
import { PagesSection } from './admin/Pages'
import { SalesSection } from './admin/Sales'
import { useAdminCore } from './admin/core-text'
import { useAdminText, type AdminText } from './admin/text'

/*
 * The admin console (welambot.com/admin). A super admin signs in with e-mail and password and runs
 * Welambot from here: accounts, pages and plans, orders and sales, prices and offers, notices, opening and
 * closing the app, backups and full images of the server (and putting them back), and the logs. The server refuses anything from anyone who is not a super admin,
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

/**
 * Before the console: checking, the sign-in form, or "this account is not an admin". Laid out like the
 * customer app's sign-in: the pale page, one card in the middle with the mark on top.
 */
function Gate({ access, user, onSignedIn, onSignOut }: { access: Access; user: SignedInUser | null; onSignedIn: (user: SignedInUser) => void; onSignOut: () => void }) {
  const { t } = useSettings()
  const core = useAdminCore()
  const { back } = useRouterActions()
  return (
    <div data-qa="admin" data-section="gate" className="flex min-h-dvh flex-col bg-canvas">
      <PublicHeader canvas back={{ label: t.common.back, onClick: () => back('/') }} />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center px-4 pb-16 pt-6 outline-none sm:py-12">
        <div className="w-full max-w-[440px] rounded-panel border border-line bg-surface p-6 shadow-card sm:p-8">
          <div className="flex flex-col items-center text-center">
            <Logo variant="mark" height={48} decorative />
            <h1 id="screen-title" tabIndex={-1} className="mt-5 text-title text-fg outline-none">
              {t.admin.title}
            </h1>
            {access !== 'denied' && <p className="mt-2 text-label text-fg-2">{core.intro}</p>}
          </div>
          {access === 'checking' && <ScreenLoader label={t.common.loading} className="py-10" />}
          {access === 'signed-out' && <SignInForm onSignedIn={onSignedIn} />}
          {access === 'denied' && user && (
            <>
              <p role="alert" data-qa="admin-denied" className="mt-6 rounded-control bg-danger-tint px-4 py-3 text-label text-danger">
                <bdi>{core.notAdmin(user.email)}</bdi>
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
                <p className="min-w-0 break-words text-label text-fg-2">
                  <bdi>{core.signedInAs(user.email)}</bdi>
                </p>
                <button type="button" onClick={onSignOut} data-qa="admin-sign-out" className={buttonClass('secondary')}>
                  {core.signOut}
                </button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function SignInForm({ onSignedIn }: { onSignedIn: (user: SignedInUser) => void }) {
  const core = useAdminCore()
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
      setError(status === 400 || status === 401 ? core.wrong : status === 429 ? core.tooMany : status === 403 ? core.blocked : core.offline)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} data-qa="admin-sign-in" aria-label={core.signInTitle} className="mt-6 flex flex-col gap-4">
      <Field label={core.email}>
        {({ id }) => <input id={id} type="email" dir="ltr" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={cx(inputClass(), 'h-control')} />}
      </Field>
      <Field label={core.password} error={error ?? undefined}>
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
            className={cx(inputClass(invalid), 'h-control')}
          />
        )}
      </Field>
      <button type="submit" aria-busy={busy} data-qa="admin-sign-in-button" className={buttonClass('primary', 'mt-2 w-full')}>
        {busy && <LoaderMark size={22} inverse />}
        {busy ? core.signingIn : core.signIn}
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
      { section: 'backups', icon: DatabaseBackup },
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

  const nav = (onClose?: () => void) => <ConsoleNav section={section} user={user} onSignOut={onSignOut} onClose={onClose} titleId={onClose ? menuTitle : undefined} />

  // The same frame as the customer app: the pale page, the sidebar (a drawer on phones), the bar on top.
  return (
    <ConsoleContext.Provider value={value}>
      {/* Clipped sideways: nothing (a long name, say) can widen a phone's page and push the menu button off it. */}
      <div data-qa="admin" data-section={section} className="min-h-dvh overflow-x-clip bg-canvas lg:ps-[248px]">
        {desktop && (
          <aside className="fixed inset-y-0 start-0 z-30 w-[248px] overflow-y-auto overscroll-contain border-e border-line bg-surface">{nav()}</aside>
        )}
        <ConsoleBar desktop={desktop} user={user} menuOpen={menuOpen} onMenu={() => setMenuOpen(true)} />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] px-4 pb-20 pt-2 outline-none lg:px-8">
          <ScreenFrame key={section}>
            <SectionContent section={section} />
          </ScreenFrame>
        </main>
        {!desktop && (
          <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} labelledBy={menuTitle} qa="admin-drawer">
            {nav(() => setMenuOpen(false))}
          </Drawer>
        )}
        <span className="sr-only">{a.console}</span>
      </div>
    </ConsoleContext.Provider>
  )
}

/** The bar on top, as in the customer app: the menu button on phones, and the admin's own account. */
function ConsoleBar({ desktop, user, menuOpen, onMenu }: { desktop: boolean; user: SignedInUser; menuOpen: boolean; onMenu: () => void }) {
  const a = useAdminText()
  const scrolled = useScrolled()
  return (
    <header
      data-qa="admin-bar"
      className={cx('sticky top-0 z-20 bg-canvas pt-[env(safe-area-inset-top)] transition-[border-color] duration-150', scrolled ? 'border-b border-line' : 'border-b border-transparent')}
    >
      <div className="mx-auto flex h-13 w-full max-w-[1200px] items-center justify-between px-1.5 lg:px-6">
        {desktop ? (
          <span />
        ) : (
          <IconButton label={a.common.menu} icon={Menu} onClick={onMenu} aria-haspopup="dialog" aria-expanded={menuOpen} data-qa="admin-menu" />
        )}
        <Link to={adminPath('me')} aria-label={a.sections.me} data-qa="admin-me" className="inline-flex size-control items-center justify-center rounded-control hover:bg-subtle">
          <Avatar name={user.name ?? user.email} size={34} tone={1} />
        </Link>
      </div>
    </header>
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
    case 'backups':
      return <BackupsSection />
    case 'logs':
      return <LogsSection />
    case 'me':
      return <MeSection />
  }
}

function ConsoleNav({ section, user, onSignOut, onClose, titleId }: { section: AdminSection; user: SignedInUser; onSignOut: () => void; onClose?: () => void; titleId?: string }) {
  const a = useAdminText()
  return (
    <div className="flex min-h-full flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 pe-2 ps-4">
        <Link to="/admin" aria-label={`Welambot, ${a.sections.overview}`} className="flex h-control items-center">
          <Logo height={26} decorative />
        </Link>
        <h2 id={titleId} className="sr-only">
          {a.console}
        </h2>
        {onClose && (
          <button type="button" aria-label={a.common.close} onClick={onClose} data-qa="admin-menu-close" className="inline-flex size-control items-center justify-center rounded-control hover:bg-subtle">
            <X size={20} className="text-icon" />
          </button>
        )}
      </div>
      <nav aria-label={a.common.menu} data-qa="admin-nav" className="flex-1 px-3 pb-4">
        {NAV.map(({ group, items }) => (
          <div key={group ?? 'top'} className="mt-4 first:mt-1">
            {group && <p className="px-2.5 pb-1 text-caption text-fg-3">{a.groups[group]}</p>}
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
                        'relative flex h-row items-center gap-2.5 rounded-control px-2.5 text-label transition-colors duration-100',
                        active ? 'bg-tint text-accent-text' : 'text-fg hover:bg-subtle',
                      )}
                    >
                      <Icon size={18} className={cx('shrink-0', active ? 'text-accent dark:text-accent-text' : 'text-icon')} />
                      {a.sections[item.section]}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
      {/* The admin's account at the sidebar's foot, as the customer app shows its own (a line above it, no box):
          name and e-mail, then the language and signing out. Where the foot is narrow (the desktop sidebar),
          signing out is a square (its name for screen readers, and a tooltip), so the language keeps the room for
          its whole name in every language; where it is wider (the phone's menu), the button says its name. */}
      <div data-qa="admin-account" className="@container shrink-0 border-t border-line p-3">
        <div className="flex items-center gap-2.5 px-1">
          <Avatar name={user.name ?? user.email} size={32} tone={1} />
          <span className="min-w-0 flex-1">
            <span className="block break-words text-label text-fg">
              <bdi>{user.name ?? user.email}</bdi>
            </span>
            {user.name && (
              <span className="block break-words text-caption text-fg-3">
                <bdi>{user.email}</bdi>
              </span>
            )}
          </span>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <LanguageSelect className="min-w-0 flex-1 [&>select]:w-full" />
          <button type="button" onClick={onSignOut} title={a.common.signOut} data-qa="admin-sign-out" className={buttonClass('secondary', '@min-[15rem]:w-auto @min-[15rem]:min-w-24 @min-[15rem]:px-4', 'icon')}>
            <LogOut size={18} className="text-icon rtl:-scale-x-100" />
            <span className="sr-only @min-[15rem]:not-sr-only">{a.common.signOut}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
