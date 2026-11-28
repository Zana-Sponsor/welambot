import type { MouseEvent, ReactNode } from 'react'
import { Link } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { DemoVideo } from '../components/DemoVideo'
import { Logo } from '../components/Logo'
import { buttonClass, CheckBadge, Pill } from '../components/ui'
import { CONTACT, PACKAGES } from '../data/catalog'
import { useApp } from '../data/store'
import { cx } from '../lib/cx'
import { LanguageSelect, PublicHeader } from '../shell/PublicHeader'
import { PackageIncludes, PackageLimit, PackagePrice, PackageTag, PlatformLine } from './Plans'

const SECTIONS = ['how', 'features', 'packages', 'about', 'contact'] as const

/** Scrolls to a section of this page without adding a history entry, and moves focus to its heading. */
function goToSection(event: MouseEvent<HTMLAnchorElement>, id: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const section = document.getElementById(id)
  if (!section) return
  event.preventDefault()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  const heading = section.querySelector<HTMLElement>('h2')
  if (heading) {
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  }
}

function SectionLink({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  return (
    <a href={`#${id}`} onClick={(e) => goToSection(e, id)} className={className}>
      {children}
    </a>
  )
}

function Section({ id, title, intro, tinted, children }: { id: string; title: string; intro?: string; tinted?: boolean; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={tinted ? 'scroll-mt-16 bg-subtle' : 'scroll-mt-16'}>
      <div className="mx-auto max-w-[1200px] px-4 py-16 lg:px-8 lg:py-24">
        <h2 id={`${id}-title`} className="text-balance text-display-sm text-fg outline-none lg:text-display">
          {title}
        </h2>
        {intro && <p className="mt-3 max-w-[640px] text-title-sm text-fg-2">{intro}</p>}
        <div className="mt-10">{children}</div>
      </div>
    </section>
  )
}

function telHref(phone: string): string | undefined {
  return /^\+?[\d\s-]+$/.test(phone) ? `tel:${phone.replace(/[\s-]/g, '')}` : undefined
}

/** The public page before sign-in: what Welambot does, shown with real recordings of the app. */
export function LandingScreen() {
  const { t } = useSettings()
  const app = useApp()
  const signedIn = Boolean(app.session)
  const start = signedIn ? '/home' : '/login'
  const [facebook, instagram] = t.landing.platforms
  const phone = telHref(CONTACT.phone)

  return (
    <div data-qa="landing" className="min-h-dvh overflow-x-clip bg-bg">
      <PublicHeader
        nav={
          <nav aria-label={t.menu.title} className="max-lg:hidden">
            <ul className="flex items-center justify-center gap-1">
              {SECTIONS.map((id) => (
                <li key={id}>
                  <SectionLink id={id} className="inline-flex h-11 items-center px-3 text-label text-fg-2 transition-colors duration-100 hover:text-fg">
                    {t.landing.nav[id]}
                  </SectionLink>
                </li>
              ))}
            </ul>
          </nav>
        }
        action={
          <Link to={start} data-qa="landing-login" className={buttonClass('primary')}>
            {signedIn ? t.landing.openApp : t.landing.login}
          </Link>
        }
      />

      <main id="main" tabIndex={-1} className="outline-none">
        <section aria-labelledby="screen-title" className="mx-auto grid max-w-[1200px] items-center gap-12 px-4 pb-16 pt-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16 lg:px-8 lg:pb-24 lg:pt-14">
          <div>
            <p className="mb-6 flex flex-wrap items-center gap-2 text-label text-fg">
              <span className="inline-flex h-10 items-center gap-2 rounded-pill border border-line bg-surface pe-4 ps-3 shadow-card">
                <BrandMark brand="facebook" size={22} />
                {facebook}
              </span>
              <span className="inline-flex h-10 items-center gap-2 rounded-pill border border-line bg-surface pe-4 ps-3 shadow-card">
                <BrandMark brand="instagram" size={22} />
                {instagram}
              </span>
            </p>
            <h1 id="screen-title" tabIndex={-1} className="text-balance text-display text-fg outline-none lg:text-display-lg">
              {t.landing.heroTitle}
            </h1>
            <p className="mt-5 max-w-[560px] text-title-sm text-fg-2">{t.landing.heroBody}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to={start} data-qa="hero-start" className={buttonClass('primary', 'h-12 px-6 text-body')}>
                {signedIn ? t.landing.openApp : t.landing.start}
              </Link>
              <SectionLink id="packages" className={buttonClass('secondary', 'h-12 px-6 text-body')}>
                {t.landing.heroSecondary}
              </SectionLink>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-[300px] sm:max-w-[340px] lg:max-w-[360px]">
            <div aria-hidden="true" className="absolute -inset-x-3 -bottom-3 top-10 rounded-panel bg-tint sm:-inset-x-5 sm:-bottom-5 lg:-inset-x-8 lg:-bottom-8 lg:top-12" />
            <div className="relative overflow-hidden rounded-panel border border-line bg-surface shadow-overlay">
              <DemoVideo name="hero" label={t.landing.demoVideo} width={390} height={760} />
            </div>
          </div>
        </section>

        <Section id="how" title={t.landing.howTitle} tinted>
          <ol className="grid gap-5 md:grid-cols-3">
            {t.landing.steps.map((step, index) => (
              <li key={step.title} className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card">
                <div className="bg-tint px-6 pt-6">
                  <div className="mx-auto max-w-[280px] overflow-hidden rounded-t-card border-x border-t border-line bg-surface">
                    <DemoVideo name={`step-${index + 1}`} label={step.title} width={390} height={520} />
                  </div>
                </div>
                <div className="flex-1 p-5 lg:p-6">
                  <Pill tone="tint" className="tabular-nums">
                    {String(index + 1).padStart(2, '0')}
                  </Pill>
                  <h3 className="mt-3 text-title text-fg">{step.title}</h3>
                  <p className="mt-2 text-body text-fg-2">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>

        <Section id="features" title={t.landing.featuresTitle}>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {t.landing.features.map((feature) => (
              <li key={feature.title} className="rounded-card bg-subtle p-5 lg:p-6">
                <h3 className="flex items-center gap-3 text-title-sm text-fg">
                  <CheckBadge size={24} />
                  {feature.title}
                </h3>
                <p className="mt-2 text-body text-fg-2">{feature.body}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="packages" title={t.landing.packagesTitle} intro={t.landing.packagesBody} tinted>
          {/* Badges sit on each card's top edge, so names and prices line up across the row. */}
          <ul className="grid gap-x-4 gap-y-8 pt-3.5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-x-5">
            {PACKAGES.map((pkg) => (
              <li
                key={pkg.id}
                data-qa="landing-package"
                data-package={pkg.id}
                className={cx(
                  'relative flex flex-col rounded-card bg-surface p-6 pt-7',
                  pkg.recommended ? 'border-2 border-accent shadow-raised' : 'border border-line shadow-card',
                )}
              >
                <div className="absolute inset-x-0 -top-3.5 flex justify-center empty:hidden">
                  <PackageTag pkg={pkg} t={t} />
                </div>
                <h3 className="text-title-sm text-fg">{t.packages[pkg.id]}</h3>
                <PackagePrice pkg={pkg} t={t} large className="mt-4" />
                <div className="mt-5 flex flex-1 flex-col gap-3 border-t border-line pt-5">
                  <PackageLimit pkg={pkg} t={t} />
                  <PlatformLine t={t} />
                </div>
                <Link to={start} className={buttonClass(pkg.recommended ? 'primary' : 'secondary', 'mt-6 h-12 w-full text-body')}>
                  {pkg.free ? t.landing.startFree : t.landing.start}
                </Link>
              </li>
            ))}
          </ul>
          <PackageIncludes t={t} className="mt-5" />
          <p className="mt-4 text-label text-fg-3">{t.packages.freeNote}</p>
        </Section>

        <Section id="about" title={t.landing.aboutTitle}>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <div className="flex flex-col gap-4 text-title-sm text-fg-2">
              {t.landing.about.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
            <ul className="flex flex-col self-start divide-y divide-line overflow-hidden rounded-card border border-line bg-surface text-body shadow-card">
              <li>
                <Link to="/privacy" className="flex min-h-14 items-center px-5 py-3 text-accent-text transition-colors duration-100 hover:bg-subtle">
                  {t.legal.privacy}
                </Link>
              </li>
              <li>
                <Link to="/terms" className="flex min-h-14 items-center px-5 py-3 text-accent-text transition-colors duration-100 hover:bg-subtle">
                  {t.legal.terms}
                </Link>
              </li>
            </ul>
          </div>
        </Section>

        <Section id="contact" title={t.landing.contactTitle} intro={t.landing.contactBody} tinted>
          <ul className="grid gap-4 sm:grid-cols-3">
            {[
              { label: t.landing.phone, value: CONTACT.phone, href: phone },
              { label: t.landing.email, value: CONTACT.email, href: `mailto:${CONTACT.email}` },
              { label: t.landing.telegram, value: CONTACT.telegram, href: `https://t.me/${CONTACT.telegram.replace(/^@/, '')}` },
            ].map((item) => {
              const body = (
                <>
                  <span className="block text-label text-fg-3">{item.label}</span>
                  <span dir="ltr" className="mt-1 block truncate text-title-sm text-fg">
                    {item.value}
                  </span>
                </>
              )
              return (
                <li key={item.label}>
                  {item.href ? (
                    <a
                      href={item.href}
                      {...(item.href.startsWith('https:') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                      className="block rounded-card border border-line bg-surface p-5 text-start shadow-card transition-colors duration-100 hover:border-accent"
                    >
                      {body}
                    </a>
                  ) : (
                    <div className="rounded-card border border-line bg-surface p-5 shadow-card">{body}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </Section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 py-10 md:flex-row md:items-center md:justify-between lg:px-8">
          <Logo height={24} />
          <nav>
            <ul className="flex flex-wrap gap-x-6 gap-y-1 text-label">
              <li>
                <Link to="/privacy" className="inline-flex min-h-11 items-center text-fg-2 hover:text-fg">
                  {t.legal.privacy}
                </Link>
              </li>
              <li>
                <Link to="/terms" className="inline-flex min-h-11 items-center text-fg-2 hover:text-fg">
                  {t.legal.terms}
                </Link>
              </li>
              <li>
                <SectionLink id="contact" className="inline-flex min-h-11 items-center text-fg-2 hover:text-fg">
                  {t.landing.nav.contact}
                </SectionLink>
              </li>
            </ul>
          </nav>
          <LanguageSelect className="self-start md:self-auto" />
        </div>
        <p className="mx-auto max-w-[1200px] px-4 pb-8 text-caption text-fg-3 lg:px-8">{t.landing.rights}</p>
      </footer>
    </div>
  )
}
