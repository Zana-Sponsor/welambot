import type { MouseEvent, ReactNode } from 'react'
import { Link } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { DemoVideo } from '../components/DemoVideo'
import { ArrowLeftRight, Check, Flag, Languages, LogIn, Send, Shuffle, ThumbsUp, type IconComponent } from '../components/icons'
import { Logo } from '../components/Logo'
import { buttonClass, Pill } from '../components/ui'
import { CONTACT, TELEGRAM_URL, usePackages, type Package } from '../data/catalog'
import { ScreenLoader } from '../components/Loader'
import { useApp } from '../data/store'
import { cx } from '../lib/cx'
import { LanguageSelect, PublicHeader } from '../shell/PublicHeader'
import { cardLines, PackageCard } from './packages'

const SECTIONS = ['how', 'features', 'packages', 'contact', 'about'] as const

/** One icon per feature, in the order of the list in every language. */
const FEATURE_ICONS: readonly IconComponent[] = [Shuffle, Send, ThumbsUp, Flag, ArrowLeftRight, Languages]

const ABOUT_LINK = 'inline-flex min-h-11 min-w-11 items-center text-label text-fg-2 transition-colors duration-100 hover:text-fg'

function AboutGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-label text-fg">{title}</h3>
      <ul className="mt-1.5">{children}</ul>
    </div>
  )
}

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
  const { packages, status } = usePackages()
  const lines = cardLines(packages)
  // "Get started" goes straight to sign-in; a paid package then opens its purchase (signed in: at once).
  const startFor = (pkg: Package) => {
    if (pkg.free) return start
    const buy = `/plans?package=${pkg.id}`
    return signedIn ? buy : `/login?next=${encodeURIComponent(buy)}`
  }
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
            {!signedIn && <BrandMark brand="facebook-white" size={20} fallback={<LogIn size={18} className="shrink-0 text-on-accent rtl:-scale-x-100" />} />}
            {signedIn ? t.landing.openApp : t.landing.login}
          </Link>
        }
      />

      <main id="main" tabIndex={-1} className="outline-none">
        <section aria-labelledby="screen-title" className="mx-auto grid max-w-[1200px] items-center gap-12 px-4 pb-16 pt-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16 lg:px-8 lg:pb-24 lg:pt-14">
          <div>
            <p className="mb-6 flex flex-wrap items-center gap-2 text-label text-fg">
              <span className="inline-flex h-10 items-center gap-2 border border-line bg-surface pe-4 ps-3 shadow-card">
                <BrandMark brand="facebook" size={22} />
                {facebook}
              </span>
              <span className="inline-flex h-10 items-center gap-2 border border-line bg-surface pe-4 ps-3 shadow-card">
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
            {t.landing.features.map((feature, index) => {
              const Icon = FEATURE_ICONS[index] ?? Check
              return (
                <li key={feature.title} className="rounded-card bg-subtle p-5 lg:p-6">
                  <h3 className="flex items-start gap-3 text-title-sm text-fg">
                    <Icon size={24} className="mt-0.5 shrink-0 text-accent dark:text-icon" />
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-body text-fg-2">{feature.body}</p>
                </li>
              )
            })}
          </ul>
        </Section>

        <Section id="packages" title={t.landing.packagesTitle} intro={t.landing.packagesBody} tinted>
          {/* Prices and offers come from the database; a first visit shows the loading sign meanwhile. */}
          {status === 'loading' ? (
            <ScreenLoader label={t.common.loading} className="min-h-[420px]" />
          ) : (
            <ul className="grid gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-x-5">
              {packages.map((pkg) => (
                <PackageCard
                  key={pkg.id}
                  pkg={pkg}
                  t={t}
                  lines={lines}
                  action={
                    <Link to={startFor(pkg)} data-qa="package-start" className={buttonClass(pkg.recommended ? 'primary' : 'secondary', 'mt-6 h-12 w-full text-body')}>
                      {pkg.free ? t.landing.startFree : t.landing.start}
                    </Link>
                  }
                />
              ))}
            </ul>
          )}
          <p className="mt-6 text-label text-fg-3">{t.packages.freeNote}</p>
        </Section>

        <Section id="contact" title={t.landing.contactTitle} intro={t.landing.contactBody}>
          <ul className="grid gap-4 sm:grid-cols-3">
            {[
              { label: t.landing.phone, value: CONTACT.phone, href: phone },
              { label: t.landing.email, value: CONTACT.email, href: `mailto:${CONTACT.email}` },
              { label: t.landing.telegram, value: CONTACT.telegram, href: TELEGRAM_URL },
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
                      className="block rounded-card border border-line bg-surface p-5 text-start shadow-card transition-colors duration-100 lg:p-6 hover:border-accent"
                    >
                      {body}
                    </a>
                  ) : (
                    <div className="rounded-card border border-line bg-surface p-5 shadow-card lg:p-6">{body}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </Section>
      </main>

      {/* About, like an app's About screen: the logo, the policies, social media and the address. Nothing more. */}
      <footer id="about" aria-labelledby="about-title" className="scroll-mt-16 border-t border-line bg-subtle">
        <h2 id="about-title" className="sr-only">
          {t.landing.aboutTitle}
        </h2>
        <div className="mx-auto grid max-w-[1200px] grid-cols-2 gap-x-6 gap-y-10 px-4 py-12 lg:grid-cols-4 lg:gap-x-8 lg:px-8 lg:py-16">
          <div className="col-span-2 lg:col-span-1">
            <Logo height={32} />
          </div>
          <AboutGroup title={t.landing.policiesTitle}>
            <li>
              <Link to="/privacy" className={ABOUT_LINK}>
                {t.legal.privacy}
              </Link>
            </li>
            <li>
              <Link to="/terms" className={ABOUT_LINK}>
                {t.legal.terms}
              </Link>
            </li>
            <li>
              <Link to="/terms#refunds" className={ABOUT_LINK}>
                {t.legal.refunds}
              </Link>
            </li>
          </AboutGroup>
          <AboutGroup title={t.landing.socialTitle}>
            {(
              [
                { brand: 'facebook', name: facebook, href: CONTACT.facebook },
                { brand: 'instagram', name: instagram, href: CONTACT.instagram },
                { brand: 'telegram', name: t.landing.telegram, href: TELEGRAM_URL },
              ] as const
            ).map((item) => (
              <li key={item.brand}>
                <a href={item.href} target="_blank" rel="noopener noreferrer" data-qa="about-social" className={cx(ABOUT_LINK, 'gap-2.5')}>
                  <BrandMark brand={item.brand} size={20} lazy />
                  {item.name}
                </a>
              </li>
            ))}
          </AboutGroup>
          <div className="col-span-2 lg:col-span-1">
            <h3 className="text-label text-fg">{t.landing.addressTitle}</h3>
            <address data-qa="about-address" className="mt-1.5 py-[11px] text-label not-italic text-fg-2">
              {t.landing.address}
            </address>
          </div>
        </div>
        <div className="border-t border-line">
          <div className="mx-auto flex max-w-[1200px] flex-col-reverse gap-4 px-4 py-6 sm:flex-row sm:items-center sm:justify-between lg:px-8">
            <p className="text-caption text-fg-3">{t.landing.rights}</p>
            <LanguageSelect className="self-start sm:self-auto" />
          </div>
        </div>
      </footer>
    </div>
  )
}
