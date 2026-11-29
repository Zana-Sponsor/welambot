import { lazy, memo, Suspense, useDeferredValue, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { APP_ROUTES, useOverlay, usePanel, useRoute, useRouterActions, type Route } from '../app/router'
import { useSettings } from '../app/settings'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { Bell, Menu } from '../components/icons'
import { Drawer, Modal, Popover } from '../components/Overlay'
import { IconButton, toast, Toaster } from '../components/ui'
import { usePackages } from '../data/catalog'
import { clearSyncError, selectedPage, useApp } from '../data/store'
import type { Messages } from '../i18n'
import { liveText } from '../i18n/live'
import { useIsDesktop, useScrolled } from '../lib/hooks'
import { cx } from '../lib/cx'
import { qaParam } from '../lib/qa'
import { HomeScreen } from '../screens/Home'
import { LandingScreen } from '../screens/Landing'
import { MediaScreen } from '../screens/MediaScreen'
import { ConfirmPanel, ProfileScreen, TransferPanel } from '../screens/Profile'
import { LoginScreen, NotFoundScreen, SelectPageScreen } from '../screens/Public'
import { ScreenLoader } from '../components/Loader'
import { PublicHeader } from './PublicHeader'
import { ReplyPanel } from '../screens/ReplyPanel'
import { TemplateEditScreen, TemplatesScreen } from '../screens/Templates'
import { NOTIFICATIONS_TITLE_ID, NotificationsList, PAGES_TITLE_ID, PagesList } from './Panels'
import { SidebarContent } from './Sidebar'

// The legal texts and the price panel are separate downloads, loaded when opened.
const LegalScreen = lazy(() => import('../screens/Legal').then((module) => ({ default: module.LegalScreen })))
const AdminScreen = lazy(() => import('../screens/Admin').then((module) => ({ default: module.AdminScreen })))
// Plans and its checkout are a download of their own too, kept out of the first one. Inside the app it is
// fetched ahead (see usePlansAhead); once it has arrived Plans renders straight away, with no loading step.
type PlansModule = typeof import('../screens/Plans')
let plansModule: PlansModule | null = null
let plansDownload: Promise<{ default: PlansModule['PlansScreen'] }> | null = null
const loadPlans = () =>
  (plansDownload ??= import('../screens/Plans').then((module) => {
    plansModule = module
    return { default: module.PlansScreen }
  }))
const LazyPlans = lazy(loadPlans)
function PlansScreen({ tab }: { tab: Parameters<PlansModule['PlansScreen']>[0]['tab'] }) {
  const Ready = plansModule?.PlansScreen
  return Ready ? <Ready tab={tab} /> : <LazyPlans tab={tab} />
}
/** Whether a screen's code is here, so it can show at once. */
const screenReady = (route: Route) => route.name !== 'plans' || plansModule !== null

/**
 * Fetches Plans before it is needed: as soon as a link to it is pointed at, touched or focused, or a few
 * seconds after the app has opened, once the browser is idle (well after the first load, so that stays small).
 */
function usePlansAhead() {
  useEffect(() => {
    const intent = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('a[href^="/plans"]')) void loadPlans()
    }
    // Safari has no requestIdleCallback: there it simply goes after the wait.
    const idle = typeof window.requestIdleCallback === 'function' ? (work: () => void) => window.requestIdleCallback(work, { timeout: 2000 }) : (work: () => void) => work()
    const timer = window.setTimeout(() => idle(() => void loadPlans()), 8000)
    const options = { passive: true, capture: true }
    for (const type of ['pointerover', 'touchstart', 'focusin']) document.addEventListener(type, intent, options)
    return () => {
      window.clearTimeout(timer)
      for (const type of ['pointerover', 'touchstart', 'focusin']) document.removeEventListener(type, intent, options)
    }
  }, [])
}

/** While a screen's code is still downloading: the page frame and the loading sign. */
function PublicScreenLoader() {
  const { t } = useSettings()
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main className="flex flex-1 items-center justify-center px-4">
        <ScreenLoader label={t.common.loading} />
      </main>
    </div>
  )
}

/** Inside the app, while a screen's code is still downloading: the loading sign where the screen goes. */
function AppScreenLoader() {
  const { t } = useSettings()
  return <ScreenLoader label={t.common.loading} />
}

function screenTitle(route: Route, t: Messages): string {
  switch (route.name) {
    case 'landing':
      return ''
    case 'legal':
      return route.doc === 'privacy' ? t.legal.privacy : t.legal.terms
    case 'login':
      return t.login.title
    case 'selectPage':
      return t.selectPage.title
    case 'home':
      return t.nav.home
    case 'posts':
      return t.nav.posts
    case 'reels':
      return t.nav.reels
    case 'templates':
      return t.templates.title
    case 'templateNew':
      return t.editor.newTitle
    case 'templateEdit':
      return t.editor.editTitle
    case 'plans':
      return t.plans.title
    case 'profile':
      return t.profile.title
    case 'admin':
      return t.admin.title
    case 'notFound':
      return t.notFound.title
  }
}

function SkipLink() {
  const { t } = useSettings()
  return (
    <a
      href="#main"
      onClick={(event) => {
        event.preventDefault()
        document.getElementById('main')?.focus()
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-[80] focus:bg-accent focus:px-4 focus:py-3 focus:text-label focus:text-on-accent"
    >
      {t.skipToContent}
    </a>
  )
}

// QA builds only: ?qa=crash makes the screen fail until "try again" is pressed, to test recovery.
// (It keeps failing until then because React retries a failed render once before giving up.)
let qaCrashArmed = qaParam('qa') === 'crash'
const qaDisarmCrash = () => {
  qaCrashArmed = false
}

function QaCrash(): null {
  if (qaCrashArmed) throw new Error('QA: screen crash on request')
  return null
}

/** The screen itself. Memoised, so opening a panel does not re-render the screen behind it. */
/** Screens whose filters or tabs have their own address stay mounted when only that part changes. */
function screenKey(route: Route, path: string): string {
  return route.name === 'posts' || route.name === 'reels' || route.name === 'home' ? route.name : path
}

const ScreenHost = memo(function ScreenHost({ route }: { route: Route }) {
  let screen
  switch (route.name) {
    case 'home':
      screen = <HomeScreen tab={route.tab} />
      break
    case 'posts':
      screen = <MediaScreen type="post" filter={route.filter} />
      break
    case 'reels':
      screen = <MediaScreen type="reel" filter={route.filter} />
      break
    case 'templates':
      screen = <TemplatesScreen />
      break
    case 'templateNew':
      screen = <TemplateEditScreen />
      break
    case 'templateEdit':
      screen = <TemplateEditScreen id={route.id} />
      break
    case 'plans':
      screen = <PlansScreen tab={route.tab} />
      break
    case 'profile':
      screen = <ProfileScreen />
      break
    default:
      screen = null
  }
  return (
    <div className="animate-screen-in">
      <QaCrash />
      {screen}
    </div>
  )
})

/** Phones: the menu button and the bell, nothing else. Desktop: the bell; the menu is always open. */
function AppBar({ isDesktop, bellRef }: { isDesktop: boolean; bellRef: RefObject<HTMLButtonElement | null> }) {
  const { t } = useSettings()
  const app = useApp()
  const overlay = useOverlay()
  const { openOverlay } = useRouterActions()
  const scrolled = useScrolled()
  const unread = app.notices.filter((n) => !n.read).length

  return (
    <header
      data-qa="app-bar"
      className={cx('sticky top-0 z-20 bg-canvas pt-[env(safe-area-inset-top)] transition-[border-color] duration-150', scrolled ? 'border-b border-line' : 'border-b border-transparent')}
    >
      <div className="mx-auto flex h-14 w-full max-w-[1040px] items-center justify-between px-1.5 lg:h-16 lg:px-5">
      {isDesktop ? (
        <span />
      ) : (
        <IconButton
          label={t.menu.open}
          icon={Menu}
          onClick={() => openOverlay('menu')}
          aria-haspopup="dialog"
          aria-expanded={overlay?.name === 'menu'}
          data-qa="menu-button"
        />
      )}
      <IconButton
        ref={bellRef}
        label={t.notifications.open(unread)}
        icon={Bell}
        badge={unread}
        onClick={() => openOverlay('notifications')}
        aria-haspopup="dialog"
        aria-expanded={overlay?.name === 'notifications'}
        data-qa="bell"
      />
      </div>
    </header>
  )
}

function AppPanels({
  isDesktop,
  switcherRef,
  bellRef,
}: {
  isDesktop: boolean
  switcherRef: RefObject<HTMLButtonElement | null>
  bellRef: RefObject<HTMLButtonElement | null>
}) {
  const { t } = useSettings()
  const { closeOverlay } = useRouterActions()
  const menu = usePanel('menu')
  const pages = usePanel('pages')
  const notifications = usePanel('notifications')

  // The phone menu has no place once the window is wide enough for the sidebar.
  useEffect(() => {
    if (isDesktop && menu.open) closeOverlay()
  }, [isDesktop, menu.open, closeOverlay])

  return (
    <>
      <Drawer open={menu.open && !isDesktop} onClose={closeOverlay} labelledBy="menu-title" qa="menu">
        <h2 id="menu-title" className="sr-only">
          {t.menu.title}
        </h2>
        <SidebarContent onClose={closeOverlay} />
      </Drawer>

      {isDesktop && pages.param === 'sidebar' ? (
        <Popover open={pages.open} onClose={closeOverlay} labelledBy={PAGES_TITLE_ID} qa="pages" anchorRef={switcherRef} width={320} align="start">
          <PagesList />
        </Popover>
      ) : (
        <Modal open={pages.open} onClose={closeOverlay} labelledBy={PAGES_TITLE_ID} qa="pages">
          <PagesList onClose={closeOverlay} />
        </Modal>
      )}

      {isDesktop ? (
        <Popover open={notifications.open} onClose={closeOverlay} labelledBy={NOTIFICATIONS_TITLE_ID} qa="notifications" anchorRef={bellRef} width={380}>
          <NotificationsList />
        </Popover>
      ) : (
        <Modal open={notifications.open} onClose={closeOverlay} labelledBy={NOTIFICATIONS_TITLE_ID} qa="notifications">
          <NotificationsList onClose={closeOverlay} />
        </Modal>
      )}

      <ReplyPanel />
      <TransferPanel />
      <ConfirmPanel />
    </>
  )
}

function AppLayout({ route, path }: { route: Route; path: string }) {
  const isDesktop = useIsDesktop()
  const app = useApp()
  const pageId = app.selectedPageId
  const switcherRef = useRef<HTMLButtonElement>(null)
  const bellRef = useRef<HTMLButtonElement>(null)
  usePlansAhead()
  // The screen shown is the route's, at once. Only when its code has not arrived yet (Plans, opened before
  // it was fetched ahead) does the screen before it stay in view until it has: a deferred render, so there
  // is no loading frame in between.
  const later = { route: useDeferredValue(route), path: useDeferredValue(path), pageId: useDeferredValue(pageId) }
  const shown = screenReady(route) ? { route, path, pageId } : later

  return (
    <div className="min-h-dvh bg-canvas lg:ps-[280px]">
      <SkipLink />
      {isDesktop && (
        <aside data-qa="sidebar" className="fixed inset-y-0 start-0 z-30 w-[280px] overflow-y-auto overscroll-contain border-e border-line bg-surface">
          <SidebarContent switcherRef={switcherRef} />
        </aside>
      )}
      <AppBar isDesktop={isDesktop} bellRef={bellRef} />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1040px] px-4 pb-20 pt-2 outline-none lg:px-8">
        <ErrorBoundary resetKey={`${path}|${pageId}`} onReset={qaDisarmCrash}>
          {/* A new page or screen starts fresh: scroll and the entry animation. Changing a filter or tab
              (its own address) keeps the screen, so a search typed there stays. The loading boundary sits
              outside the screen, so a screen still downloading can wait behind the one before it. */}
          <Suspense fallback={<AppScreenLoader />}>
            <ScreenHost key={`${screenKey(shown.route, shown.path)}|${shown.pageId}`} route={shown.route} />
          </Suspense>
        </ErrorBoundary>
      </main>
      <AppPanels isDesktop={isDesktop} switcherRef={switcherRef} bellRef={bellRef} />
    </div>
  )
}

/** Picks the layout, guards the signed-in screens, and keeps the title and focus in step with the route. */
/** While an admin has closed the app: a line across the top of every page, with the admin's message. */
function ClosedNotice() {
  const { t } = useSettings()
  const { app } = usePackages()
  if (app.open) return null
  return (
    <div role="status" data-qa="app-closed" className="bg-warn-tint px-4 py-2.5 text-center text-label text-warn">
      <span>{t.appClosed.title}</span>
      <span className="text-fg-2">
        {' · '}
        <bdi>{app.message || t.appClosed.body}</bdi>
      </span>
    </div>
  )
}

export function AppShell() {
  const { t } = useSettings()
  const { route, path } = useRoute()
  const { navigate } = useRouterActions()
  const app = useApp()
  const hasPage = Boolean(selectedPage(app))
  const isApp = APP_ROUTES.has(route.name)

  // Live, nothing is decided before the server has said who is signed in.
  const waiting = __LIVE__ && app.status === 'loading' && (isApp || route.name === 'selectPage' || route.name === 'login')
  let redirect: string | null = null
  if (waiting) redirect = null
  else if ((isApp || route.name === 'selectPage') && !app.session) redirect = isApp ? `/login?next=${encodeURIComponent(path)}` : '/login'
  else if (isApp && !hasPage) redirect = '/select-page'
  else if (route.name === 'login' && app.session) redirect = hasPage ? '/home' : '/select-page'

  useLayoutEffect(() => {
    if (redirect) navigate(redirect, { replace: true })
  }, [redirect, navigate])

  const title = screenTitle(route, t)
  useEffect(() => {
    document.title = title ? `${title} · Welambot` : 'Welambot'
  }, [title])

  // After moving to another screen, focus its title so screen readers announce where the person is.
  const lastPath = useRef(path)
  useEffect(() => {
    if (lastPath.current === path) return
    lastPath.current = path
    const frame = requestAnimationFrame(() => {
      // A panel that is closing still animates; only a panel open in the history state keeps focus.
      if ((window.history.state as { overlay?: string } | null)?.overlay) return
      document.getElementById('screen-title')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [path])

  if (redirect) return <Toaster />
  if (waiting) return <PublicScreenLoader />

  let content
  switch (route.name) {
    case 'landing':
      content = <LandingScreen />
      break
    case 'legal':
      content = (
        <Suspense fallback={<PublicScreenLoader />}>
          <LegalScreen doc={route.doc} />
        </Suspense>
      )
      break
    case 'login':
      content = <LoginScreen />
      break
    case 'admin':
      content = (
        <Suspense fallback={<PublicScreenLoader />}>
          <AdminScreen section={route.section} />
        </Suspense>
      )
      break
    case 'selectPage':
      content = <SelectPageScreen />
      break
    case 'notFound':
      content = <NotFoundScreen />
      break
    default:
      content = <AppLayout route={route} path={path} />
  }

  return (
    <>
      {route.name !== 'admin' && <ClosedNotice />}
      {content}
      <Toaster />
      {__LIVE__ && <SyncMessages />}
    </>
  )
}

/** Live: a change the server refused (or could not get) was undone; this says why, once. */
function SyncMessages() {
  const { lang } = useSettings()
  const { syncError } = useApp()
  useEffect(() => {
    if (!syncError) return
    const { sync } = liveText[lang]
    toast(sync.codes[syncError.code] ?? sync.failed)
    clearSyncError()
  }, [syncError, lang])
  return null
}
