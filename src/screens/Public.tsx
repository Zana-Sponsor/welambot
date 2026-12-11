import { useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { ChevronRight, LogIn, Search } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { Logo } from '../components/Logo'
import { buttonClass, CheckBadge, EmptyState, PlanBadge } from '../components/ui'
import { PageAvatar } from '../components/PageAvatar'
import { useLeaving } from '../lib/hooks'
import { connectInstagram, planInfo, planKind, selectPage, startSignIn, useApp } from '../data/store'
import { liveText } from '../i18n/live'
import { planLine } from '../lib/plan'
import { PublicHeader } from '../shell/PublicHeader'

/** Only paths inside the app may follow sign-in. */
function safeNext(): string | null {
  const next = new URLSearchParams(window.location.search).get('next')
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null
}

/** Live: why the last sign-in came back without signing in (the API's ?error=). */
function LoginError() {
  const { lang } = useSettings()
  const code = new URLSearchParams(window.location.search).get('error')
  if (!code) return null
  const { loginErrors, sync } = liveText[lang]
  return (
    <p role="alert" data-qa="login-error" className="mt-5 rounded-control bg-danger-tint px-4 py-3 text-label text-danger">
      {loginErrors[code] ?? sync.failed}
    </p>
  )
}

export function LoginScreen() {
  const { t, lang } = useSettings()
  const app = useApp()
  const { navigate, back } = useRouterActions()
  const hasPage = app.pages.some((p) => p.id === app.selectedPageId)
  // Live, the button opens Facebook: it says so until the page changes.
  const [leaving, setLeaving] = useState(false)

  const onLogin = () => {
    const next = safeNext()
    if (!startSignIn(next ?? '/home')) {
      setLeaving(true)
      return
    }
    if (hasPage) navigate(next ?? '/home', { replace: true })
    else navigate(next ? `/select-page?next=${encodeURIComponent(next)}` : '/select-page', { replace: true })
  }

  return (
    <div data-qa="login" className="flex min-h-dvh flex-col bg-canvas">
      <PublicHeader canvas back={{ label: t.common.back, onClick: () => back('/') }} />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center px-4 pb-16 pt-6 outline-none sm:py-12">
        <div className="w-full max-w-[440px] rounded-panel border border-line bg-surface p-6 shadow-card sm:p-8">
          <div className="flex flex-col items-center text-center">
            <Logo variant="mark" height={48} decorative />
            <h1 id="screen-title" tabIndex={-1} className="mt-5 text-title text-fg outline-none">
              {t.login.title}
            </h1>
            <p className="mt-2 text-label text-fg-2">{t.login.body}</p>
          </div>
          {__LIVE__ && <LoginError />}
          <button
            type="button"
            onClick={onLogin}
            data-qa="facebook-login"
            aria-busy={leaving || undefined}
            disabled={leaving}
            // Facebook's own mark on a white button, as Meta's brand rules show it; the app's one button shape.
            className={buttonClass('secondary', 'mt-6 w-full')}
          >
            {leaving ? <LoaderMark size={16} /> : <BrandMark brand="facebook" size={24} fallback={<LogIn size={20} className="shrink-0 text-icon rtl:-scale-x-100" />} />}
            {__LIVE__ && leaving ? liveText[lang].opening : t.login.facebook}
          </button>
          <p className="mt-3 text-center text-caption text-fg-3">{t.login.adminNote}</p>
          <ul data-qa="login-points" className="mt-6 flex flex-col gap-3 border-t border-line pt-6">
            {t.login.points.map((point) => (
              <li key={point} className="flex items-start gap-3 text-label text-fg-2">
                <CheckBadge size={18} className="mt-0.5" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-center text-caption text-fg-3">
            {t.login.agreePrefix}{' '}
            <Link to="/terms" className="text-accent-text underline underline-offset-2">
              {t.legal.terms}
            </Link>{' '}
            {t.login.and}{' '}
            <Link to="/privacy" className="text-accent-text underline underline-offset-2">
              {t.legal.privacy}
            </Link>
          </p>
        </div>
      </main>
    </div>
  )
}

/**
 * After the first sign-in: the page to manage (it can be changed later from the menu in one click). Its name and
 * one line, centred, then the pages as one list, as wide as the sign-in card (the header's mark is the screen's
 * only one). Live, when Facebook's sign-in brought no page, that card alone instead (see NoPages).
 */
export function SelectPageScreen() {
  const { t } = useSettings()
  const app = useApp()
  const { navigate, back } = useRouterActions()
  // Choosing again from inside the app: the way back to it.
  const switching = app.pages.some((p) => p.id === app.selectedPageId)

  return (
    <div data-qa="select-page" className="flex min-h-dvh flex-col bg-canvas">
      <PublicHeader canvas back={switching ? { label: t.common.back, onClick: () => back('/home') } : undefined} />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center px-4 pb-16 pt-6 outline-none sm:py-12">
        <div className="w-full max-w-[440px]">
          {__LIVE__ && app.pages.length === 0 ? (
            <NoPages />
          ) : (
            <>
              <div className="text-center">
                <h1 id="screen-title" tabIndex={-1} className="text-title text-fg outline-none">
                  {t.selectPage.title}
                </h1>
                <p className="mt-2 text-label text-fg-2">{t.selectPage.body}</p>
              </div>
              <ul className="mt-6 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
                {app.pages.map((page) => {
                  const current = page.id === app.selectedPageId
                  return (
                    <li key={page.id}>
                      <button
                        type="button"
                        data-qa="select-page-option"
                        data-page={page.id}
                        aria-current={current || undefined}
                        onClick={() => {
                          selectPage(page.id)
                          navigate(safeNext() ?? '/home', { replace: true })
                        }}
                        className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-start hover:bg-subtle active:bg-tint"
                      >
                        <PageAvatar page={page} size={44} />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-label text-fg">
                            <bdi>{page.name}</bdi>
                          </span>
                          <span className="block text-caption text-fg-2">{planLine(planInfo(app, page), t)}</span>
                        </span>
                        <PlanBadge kind={planKind(page)} />
                        <span className="inline-flex size-5.5 shrink-0 items-center justify-center">
                          {current ? <CheckBadge qa="selected" size={22} /> : <ChevronRight size={20} className="shrink-0 text-icon rtl:rotate-180" />}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

/**
 * Live: Facebook's sign-in brought no page (none chosen in its window). One card, as the sign-in's: what happened
 * (the screen's heading) and what to do, centred, then the ways, full width: sign in again to choose the pages
 * (the main one), or connect an Instagram account instead (when this account is offered it).
 */
function NoPages() {
  const { t, lang } = useSettings()
  const app = useApp()
  const [leaving, leave] = useLeaving<'pages' | 'instagram'>()
  const l = liveText[lang]
  return (
    <section data-qa="no-pages" aria-labelledby="screen-title" className="rounded-panel border border-line bg-surface p-6 text-center shadow-card sm:p-8">
      <h1 id="screen-title" tabIndex={-1} className="text-title text-fg outline-none">
        {l.noPages}
      </h1>
      <p className="mt-2 text-label text-fg-2">{l.noPagesBody}</p>
      <button
        type="button"
        data-qa="connect-pages"
        onClick={() => !leaving && !startSignIn('/home') && leave('pages')}
        aria-busy={leaving === 'pages' || undefined}
        className={buttonClass('primary', 'mt-6 w-full')}
      >
        {leaving === 'pages' && <LoaderMark size={16} inverse />}
        {l.connectPages}
      </button>
      {app.instagram && (
        <button
          type="button"
          data-qa="connect-instagram"
          onClick={() => !leaving && !connectInstagram('/home') && leave('instagram')}
          aria-busy={leaving === 'instagram' || undefined}
          className={buttonClass('secondary', 'mt-3 w-full')}
        >
          {leaving === 'instagram' ? <LoaderMark size={16} /> : <BrandMark brand="instagram" size={20} />}
          {t.pages.addInstagram}
        </button>
      )}
    </section>
  )
}

export function NotFoundScreen() {
  const { t } = useSettings()
  const app = useApp()
  return (
    <div data-qa="not-found" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col items-center justify-center px-4 py-16 outline-none">
        <EmptyState
          qa="not-found-state"
          icon={Search}
          heading="h1"
          frame="none"
          title={t.notFound.title}
          body={t.notFound.body}
          actions={
            <Link to={app.session ? '/home' : '/'} className={buttonClass('primary', 'min-w-40')}>
              {t.notFound.backHome}
            </Link>
          }
        />
      </main>
    </div>
  )
}
