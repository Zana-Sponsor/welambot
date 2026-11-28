import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { ArrowLeft } from '../components/icons'
import { Avatar, buttonClass, CheckBadge } from '../components/ui'
import { login, planInfo, selectPage, useApp } from '../data/store'
import { parseDate } from '../i18n'
import { LEGAL, LEGAL_UPDATED } from '../i18n/legal'
import { planLine } from '../lib/plan'
import { PublicHeader } from '../shell/PublicHeader'

/** Only paths inside the app may follow sign-in. */
function safeNext(): string | null {
  const next = new URLSearchParams(window.location.search).get('next')
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null
}

export function LoginScreen() {
  const { t } = useSettings()
  const app = useApp()
  const { navigate } = useRouterActions()
  const hasPage = app.pages.some((p) => p.id === app.selectedPageId)

  const onLogin = () => {
    login()
    const next = safeNext()
    if (hasPage) navigate(next ?? '/home', { replace: true })
    else navigate(next ? `/select-page?next=${encodeURIComponent(next)}` : '/select-page', { replace: true })
  }

  return (
    <div data-qa="login" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 items-start justify-center px-4 py-10 outline-none sm:items-center sm:py-16">
        <div className="w-full max-w-[440px] rounded-panel border border-line bg-surface p-6 shadow-card sm:p-8">
          <h1 id="screen-title" tabIndex={-1} className="text-display-sm text-fg outline-none">
            {t.login.title}
          </h1>
          <p className="mt-2 text-body text-fg-2">{t.login.body}</p>
          <button
            type="button"
            onClick={onLogin}
            data-qa="facebook-login"
            className="mt-6 flex h-12 w-full items-center justify-center gap-3 rounded-control bg-accent px-4 text-body text-on-accent transition-colors duration-100 hover:bg-accent-hover"
          >
            <BrandMark brand="facebook-white" size={22} />
            {t.login.facebook}
          </button>
          <p className="mt-3 text-caption text-fg-3">{t.login.adminNote}</p>
          <p className="mt-6 border-t border-line pt-4 text-caption text-fg-2">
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

/** After the first sign-in: the page to manage. It can be changed later from the menu in one click. */
export function SelectPageScreen() {
  const { t } = useSettings()
  const app = useApp()
  const { navigate } = useRouterActions()

  return (
    <div data-qa="select-page" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[520px] px-4 py-10 outline-none sm:py-16">
        <h1 id="screen-title" tabIndex={-1} className="text-display-sm text-fg outline-none">
          {t.selectPage.title}
        </h1>
        <p className="mt-2 text-body text-fg-2">{t.selectPage.body}</p>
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
                  className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-start transition-colors duration-100 hover:bg-subtle"
                >
                  <Avatar name={page.name} src={page.picture} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body text-fg">
                      <bdi>{page.name}</bdi>
                    </span>
                    <span className="block truncate text-caption text-fg-2">{planLine(planInfo(app, page), t)}</span>
                  </span>
                  {current && <CheckBadge qa="selected" />}
                </button>
              </li>
            )
          })}
        </ul>
      </main>
    </div>
  )
}

export function LegalScreen({ doc }: { doc: 'privacy' | 'terms' }) {
  const { t, lang } = useSettings()
  const sections = LEGAL[lang][doc]
  const title = doc === 'privacy' ? t.legal.privacy : t.legal.terms
  const other = doc === 'privacy' ? { to: '/terms', label: t.legal.terms } : { to: '/privacy', label: t.legal.privacy }

  return (
    <div data-qa="legal" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[760px] flex-1 px-4 py-8 outline-none lg:py-14">
        <Link to="/" className="-ms-2 mb-6 inline-flex min-h-11 items-center gap-2 px-2 text-label text-accent-text hover:underline">
          <ArrowLeft size={18} className="text-icon rtl:rotate-180" />
          {t.legal.backHome}
        </Link>
        <h1 id="screen-title" tabIndex={-1} className="text-display-sm text-fg outline-none lg:text-display">
          {title}
        </h1>
        <p className="mt-2 text-label text-fg-3">{t.legal.updated(t.formatDate(parseDate(LEGAL_UPDATED)))}</p>
        <div className="mt-8 flex flex-col gap-8">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-title text-fg">{section.title}</h2>
              <p className="mt-2 text-body text-fg-2">{section.body}</p>
            </section>
          ))}
        </div>
        <p className="mt-12 border-t border-line pt-6">
          <Link to={other.to} className="inline-flex min-h-11 items-center text-label text-accent-text hover:underline">
            {other.label}
          </Link>
        </p>
      </main>
    </div>
  )
}

export function NotFoundScreen() {
  const { t } = useSettings()
  const app = useApp()
  return (
    <div data-qa="not-found" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center outline-none">
        <h1 id="screen-title" tabIndex={-1} className="text-display-sm text-fg outline-none">
          {t.notFound.title}
        </h1>
        <p className="max-w-[420px] text-body text-fg-2">{t.notFound.body}</p>
        <Link to={app.session ? '/home' : '/'} className={buttonClass('primary', 'mt-3')}>
          {t.notFound.backHome}
        </Link>
      </main>
    </div>
  )
}
