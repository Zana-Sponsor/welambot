import { useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark } from '../components/BrandMark'
import { DemoVideo } from '../components/DemoVideo'
import { LogIn } from '../components/icons'
import { buttonClass, CARD_PRESS, PRESS } from '../components/ui'
import { CONTACT, freeOffer, TELEGRAM_URL, usePackages, type Package } from '../data/catalog'
import { ScreenLoader } from '../components/Loader'
import { useApp } from '../data/store'
import { cx } from '../lib/cx'
import { LanguageSelect, PublicHeader } from '../shell/PublicHeader'
import { badgeOf, cardLines, PackageCard, PackageIncludes } from './packages'

const SECTIONS = ['how', 'packages', 'contact', 'about'] as const

const ABOUT_LINK = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-center text-label text-fg-2 transition-[color,transform] duration-150 ease-soft hover:text-fg active:scale-[0.97] active:duration-75 motion-reduce:active:scale-100'

function AboutGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    // Each group in the middle of its column: its title, then its links one under the other.
    <div className="text-center">
      <h3 className="text-label text-fg">{title}</h3>
      <ul className="mt-1.5 flex flex-col items-center">{children}</ul>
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
        {/* The section's title and its line in the middle, over what it shows. */}
        <h2 id={`${id}-title`} className="text-balance text-center text-display-sm text-fg outline-none lg:text-display">
          {title}
        </h2>
        {intro && <p className="mx-auto mt-3 max-w-[640px] text-balance text-center text-body text-fg-2 lg:text-title-sm">{intro}</p>}
        <div className="mt-10">{children}</div>
      </div>
    </section>
  )
}

function telHref(phone: string): string | undefined {
  return /^\+?[\d\s-]+$/.test(phone) ? `tel:${phone.replace(/[\s-]/g, '')}` : undefined
}

/**
 * The three steps, each with its recording: the steps as a numbered list on one side, one phone on the other
 * showing the chosen step. A step plays once, then the next one is chosen (only while the section is on
 * screen: the recording pauses when scrolled away); a tap on a step shows it at once.
 */
function HowItWorks() {
  const { t } = useSettings()
  const [current, setCurrent] = useState(0)
  const steps = t.landing.steps
  const step = steps[current] ?? steps[0]
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-16 bg-subtle">
      <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-4 py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:gap-16 lg:px-8 lg:py-24">
        <div className="text-center lg:text-start">
          <h2 id="how-title" className="text-balance text-display-sm text-fg outline-none lg:text-display">
            {t.landing.howTitle}
          </h2>
          <p className="mx-auto mt-3 max-w-[560px] text-title-sm text-fg-2 lg:mx-0">{t.landing.howBody}</p>
          <ol data-qa="how-steps" className="mt-8 flex flex-col gap-3">
            {steps.map((item, index) => {
              const selected = index === current
              return (
                <li key={item.title}>
                  <button
                    type="button"
                    onClick={() => setCurrent(index)}
                    aria-current={selected ? 'step' : undefined}
                    aria-controls="how-video"
                    data-qa="how-step"
                    data-step={index + 1}
                    // The step's number at the start, its title and line in the middle (an empty place as wide
                    // at the end), so the words sit in the card's middle.
                    className={cx(
                      'grid w-full grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-start gap-3 rounded-card border bg-surface p-4 text-center sm:gap-4 sm:p-5',
                      CARD_PRESS,
                      selected ? 'border-accent shadow-card ring-1 ring-inset ring-accent' : 'border-line hover:border-line-strong',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      data-round=""
                      className={cx(
                        'flex size-10 shrink-0 items-center justify-center rounded-pill text-body tabular-nums',
                        selected ? 'bg-accent text-on-accent' : 'bg-tint text-accent-text',
                      )}
                    >
                      {index + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="sr-only">{t.landing.stepLabel(index + 1)}: </span>
                      <span className="block text-title-sm text-fg">{item.title}</span>
                      <span className="mt-1 block text-body text-fg-2">{item.body}</span>
                    </span>
                    <span />
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
        <div className="relative mx-auto w-full max-w-[280px] sm:max-w-[320px]">
          <div aria-hidden="true" className="absolute -inset-x-3 -bottom-3 top-10 rounded-panel bg-tint sm:-inset-x-5 sm:-bottom-5 lg:-inset-x-8 lg:-bottom-8 lg:top-12" />
          <div id="how-video" className="relative overflow-hidden rounded-panel border border-line bg-surface shadow-overlay">
            <DemoVideo
              name={`step-${current + 1}`}
              label={step?.title ?? ''}
              width={390}
              height={520}
              loop={false}
              onEnded={() => setCurrent((index) => (index + 1) % steps.length)}
            />
          </div>
        </div>
      </div>
    </section>
  )
}

/** The public page before sign-in: what Welambot does, shown with real recordings of the app. */
export function LandingScreen() {
  const { t } = useSettings()
  const app = useApp()
  const signedIn = Boolean(app.session)
  const start = signedIn ? '/home' : '/login'
  const { packages: all, status } = usePackages()
  // The free plan shows while an admin offers it; its note says for how many days.
  const free = freeOffer(all)
  const packages = all.filter((pkg) => !pkg.free || free)
  const lines = cardLines(packages)
  // "Get started" goes straight to sign-in; then Plans opens with that package chosen (signed in: at once):
  // a paid one goes on to its order summary, the free plan starts with one more tap.
  const startFor = (pkg: Package) => {
    const choose = `/plans?package=${pkg.id}`
    return signedIn ? choose : `/login?next=${encodeURIComponent(choose)}`
  }
  const [facebook] = t.landing.platforms
  const phone = telHref(CONTACT.phone)
  // The ways to reach Welambot; the phone shows once a real number is set (not the sample with X's).
  const contacts = [
    ...(/x/i.test(CONTACT.phone) ? [] : [{ label: t.landing.phone, value: CONTACT.phone, href: phone }]),
    { label: t.landing.email, value: CONTACT.email, href: `mailto:${CONTACT.email}` },
    { label: t.landing.telegram, value: CONTACT.telegram, href: TELEGRAM_URL },
  ]

  return (
    <div data-qa="landing" className="min-h-dvh overflow-x-clip bg-bg">
      <PublicHeader
        nav={
          <nav aria-label={t.menu.title} className="max-lg:hidden">
            <ul className="flex items-center justify-center gap-1">
              {SECTIONS.map((id) => (
                <li key={id}>
                  <SectionLink id={id} className={cx('inline-flex h-11 items-center rounded-control px-3 text-label text-fg-2 hover:bg-subtle hover:text-fg active:bg-tint', PRESS)}>
                    {t.landing.nav[id]}
                  </SectionLink>
                </li>
              ))}
            </ul>
          </nav>
        }
        action={
          <Link to={start} data-qa="landing-login" className={buttonClass(signedIn ? 'primary' : 'secondary')}>
            {!signedIn && <BrandMark brand="facebook" size={20} fallback={<LogIn size={18} className="shrink-0 text-icon rtl:-scale-x-100" />} />}
            {signedIn ? t.landing.openApp : t.landing.login}
          </Link>
        }
      />

      <main id="main" tabIndex={-1} className="outline-none">
        <section aria-labelledby="screen-title" className="mx-auto grid max-w-[1200px] items-center gap-12 px-4 pb-16 pt-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16 lg:px-8 lg:pb-24 lg:pt-14">
          {/* Phones: the words and buttons in the middle; wide screens: beside the recording, from its start. */}
          <div className="text-center lg:text-start">
            <p className="mb-6 flex flex-wrap items-center justify-center gap-2 text-label text-fg lg:justify-start">
              <span className="inline-flex h-10 items-center gap-2 rounded-pill border border-line bg-surface pe-4 ps-2 shadow-card">
                <BrandMark brand="facebook" size={24} />
                {facebook}
              </span>
            </p>
            <h1 id="screen-title" tabIndex={-1} className="text-balance text-display text-fg outline-none lg:text-display-lg">
              {t.landing.heroTitle}
            </h1>
            <p className="mx-auto mt-5 max-w-[560px] text-body text-fg-2 lg:mx-0 lg:text-title-sm">{t.landing.heroBody}</p>
            {/* Two buttons of one width, side by side (they share the row equally on phones). */}
            <div className="mt-8 grid grid-cols-2 gap-3 sm:flex sm:justify-center lg:justify-start">
              <Link to={start} data-qa="hero-start" className={buttonClass('primary', 'h-12 px-6 text-body sm:min-w-44')}>
                {signedIn ? t.landing.openApp : t.landing.start}
              </Link>
              <SectionLink id="packages" className={buttonClass('secondary', 'h-12 px-6 text-body sm:min-w-44')}>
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

        <HowItWorks />

        <Section id="packages" title={t.landing.packagesTitle} intro={t.landing.packagesBody} tinted>
          {/* Prices and offers come from the database; a first visit shows the loading sign meanwhile. */}
          {status === 'loading' ? (
            <ScreenLoader label={t.common.loading} className="min-h-[420px]" />
          ) : (
            <ul className={cx('grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:gap-x-5', packages.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4')}>
              {packages.map((pkg) => (
                <PackageCard
                  key={pkg.id}
                  pkg={pkg}
                  t={t}
                  lines={lines}
                  badge={badgeOf(pkg, packages)}
                  action={
                    <Link to={startFor(pkg)} data-qa="package-start" className={buttonClass(pkg.recommended ? 'primary' : 'secondary', 'mt-6 h-12 w-full text-body')}>
                      {pkg.free ? t.landing.startFree : t.landing.start}
                    </Link>
                  }
                />
              ))}
            </ul>
          )}
          {/* What every package has, once, under the cards; then the free plan, while an admin offers it. */}
          <PackageIncludes t={t} columns={4} className="mt-6" />
          {free && (
            <p data-qa="free-note" className="mt-4 text-center text-label text-fg-3">
              {t.packages.freeNote(t.plan.days(free.days))}
            </p>
          )}
        </Section>

        <Section id="contact" title={t.landing.contactTitle} intro={t.landing.contactBody}>
          <ul className={cx('grid gap-4', contacts.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
            {contacts.map((item) => {
              const body = (
                <>
                  <span className="block text-label text-fg-3">{item.label}</span>
                  {/* The address keeps its own (left-to-right) order and sits under its label. */}
                  <span className="mt-1 block truncate text-title-sm text-fg">
                    <bdi dir="ltr">{item.value}</bdi>
                  </span>
                </>
              )
              return (
                <li key={item.label}>
                  {item.href ? (
                    <a
                      href={item.href}
                      {...(item.href.startsWith('https:') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                      className={cx('block rounded-card border border-line bg-surface p-5 text-center shadow-card hover:border-accent active:bg-subtle lg:p-6', CARD_PRESS)}
                    >
                      {body}
                    </a>
                  ) : (
                    <div className="rounded-card border border-line bg-surface p-5 text-center shadow-card lg:p-6">{body}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </Section>
      </main>

      {/*
        About: the policies, where to follow Welambot, and the address, in three even columns (two on phones,
        the address under them). No logo or name here (the bar above carries them) and no extra icons; Telegram
        and the phone are in Contact, so they are not repeated.
      */}
      <footer id="about" aria-labelledby="about-title" className="scroll-mt-16 border-t border-line bg-subtle">
        <h2 id="about-title" className="sr-only">
          {t.landing.aboutTitle}
        </h2>
        <div className="mx-auto grid max-w-[1200px] grid-cols-2 gap-x-6 gap-y-8 px-4 py-10 sm:grid-cols-3 lg:gap-x-8 lg:px-8 lg:py-14">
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
            <li>
              <a href={CONTACT.facebook} target="_blank" rel="noopener noreferrer" data-qa="about-social" className={ABOUT_LINK}>
                {facebook}
              </a>
            </li>
          </AboutGroup>
          <div className="col-span-2 text-center sm:col-span-1">
            <h3 className="text-label text-fg">{t.landing.addressTitle}</h3>
            <address data-qa="about-address" className="mt-1.5 py-[11px] text-label not-italic text-fg-2">
              {t.landing.address}
            </address>
          </div>
        </div>
        <div className="border-t border-line">
          <div className="mx-auto flex max-w-[1200px] flex-col-reverse items-center gap-4 px-4 py-6 text-center sm:flex-row sm:justify-between lg:px-8">
            <p className="text-caption text-fg-3">{t.landing.rights}</p>
            <LanguageSelect />
          </div>
        </div>
      </footer>
    </div>
  )
}
