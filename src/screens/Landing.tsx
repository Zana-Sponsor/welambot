import { useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from '../app/router'
import { useSettings } from '../app/settings'
import { BrandMark, type Brand } from '../components/BrandMark'
import { DemoVideo } from '../components/DemoVideo'
import { LogIn } from '../components/icons'
import { buttonClass, CARD_PRESS } from '../components/ui'
import { CONTACT, freeOffer, onSale, TELEGRAM_URL, usePackages, type Package } from '../data/catalog'
import { ScreenLoader } from '../components/Loader'
import { useApp } from '../data/store'
import { cx } from '../lib/cx'
import { LanguageSelect, PublicHeader } from '../shell/PublicHeader'
import { badgeOf, cardLines, PackageCard, PackageIncludes } from './packages'

const SECTIONS = ['how', 'packages', 'contact', 'about'] as const

/**
 * Welambot's partners, each by its own mark (the owner's files in public/brand) and its name, as it is in every
 * language. Marks that are a tile or a circle are 30 px on a phone and 40 px on a computer; Meta's open glyph is
 * a little wider and lower, so all four weigh the same; FastPay's square takes the soft corners of an app icon,
 * like Instagram's.
 */
const PARTNERS: readonly { brand: Brand; name: string; width: number; height: number; className: string }[] = [
  { brand: 'meta', name: 'Meta', width: 48, height: 32, className: 'h-6 w-auto lg:h-8' },
  { brand: 'facebook', name: 'Facebook', width: 40, height: 40, className: 'size-7.5 lg:size-10' },
  { brand: 'instagram', name: 'Instagram', width: 40, height: 40, className: 'size-7.5 lg:size-10' },
  { brand: 'fastpay', name: 'FastPay', width: 40, height: 40, className: 'size-7.5 rounded-[8px] lg:size-10 lg:rounded-[11px]' },
]

/** Copies of the partners in each half of the moving strip: enough to fill the widest screens. */
const PARTNER_RUNS = 4

/**
 * Under the opening: Welambot's partners. A quiet title between two fine lines, then the partners on even
 * pills that glide from left to right at one calm speed (about 60 px a second; two or three pills in view on a
 * phone); the strip's ends fade into the page, and it stops under the pointer. It moves by half its length each
 * round (its two halves are the same), so it never ends. With reduced motion it stands still, each partner once,
 * in the middle. Screen readers hear the list once.
 *
 * Kept light for a phone: only the strip moves, on its own layer (made before it starts), by the compositor,
 * so nothing is laid out or painted again while it glides or the page scrolls. Its ends fade under two still
 * veils of the page's colour rather than a mask, which would redraw the whole strip every frame.
 */
function Partners() {
  const { t } = useSettings()
  const runs = Array.from({ length: PARTNER_RUNS }, () => PARTNERS).flat()
  return (
    <section data-qa="partners" aria-labelledby="partners-title" className="pb-11 lg:pb-17">
      <div className="mx-auto flex max-w-[1200px] items-center gap-4 px-4 lg:px-8">
        <span aria-hidden="true" className="h-px flex-1 bg-linear-to-r from-transparent to-line rtl:bg-linear-to-l" />
        <h2 id="partners-title" className="text-label text-fg-2">
          {t.landing.partnersTitle}
        </h2>
        <span aria-hidden="true" className="h-px flex-1 bg-linear-to-l from-transparent to-line rtl:bg-linear-to-r" />
      </div>
      <ul className="sr-only">
        {PARTNERS.map((partner) => (
          <li key={partner.brand}>{partner.name}</li>
        ))}
      </ul>
      {/* Left to right whatever the language: the marks and names read left to right. */}
      {/* Room above and below for the pills' shadows (cut flat otherwise). */}
      <div aria-hidden="true" dir="ltr" className="group relative mt-3 overflow-hidden py-5 lg:mt-5">
        <div
          data-qa="partners-track"
          className="flex w-max will-change-transform group-hover:[animation-play-state:paused] motion-safe:animate-partners lg:motion-safe:animate-[partners_48s_linear_infinite] motion-reduce:w-full motion-reduce:animate-none motion-reduce:justify-center motion-reduce:will-change-auto"
        >
          {[0, 1].map((half) => (
            <ul key={half} className={cx('flex shrink-0 motion-reduce:shrink motion-reduce:flex-wrap motion-reduce:justify-center motion-reduce:gap-y-3', half === 1 && 'motion-reduce:hidden')}>
              {runs.map((partner, index) => (
                <li
                  key={`${partner.brand}-${index}`}
                  data-qa="partner"
                  data-partner={partner.brand}
                  className={cx(
                    'me-3 flex h-12 shrink-0 items-center gap-2.5 rounded-pill border border-line bg-surface ps-2.5 pe-4.5 shadow-card lg:me-5 lg:h-16 lg:gap-3 lg:ps-3 lg:pe-6 motion-reduce:mx-1.5 lg:motion-reduce:mx-2',
                    index >= PARTNERS.length && 'motion-reduce:hidden',
                  )}
                >
                  <span className="flex h-8 min-w-8 shrink-0 items-center justify-center lg:h-10 lg:min-w-10">
                    {/* Loaded at once (four small files, one for every copy): a mark never pops in as the strip moves. */}
                    <BrandMark brand={partner.brand} size={partner.width} height={partner.height} className={partner.className} fluid />
                  </span>
                  <span className="text-body text-fg lg:text-title-sm">{partner.name}</span>
                </li>
              ))}
            </ul>
          ))}
        </div>
        {/* The ends fade into the page: still veils over the moving strip. */}
        <span className="pointer-events-none absolute inset-y-0 left-0 w-[14%] bg-linear-to-r from-bg to-transparent motion-reduce:hidden" />
        <span className="pointer-events-none absolute inset-y-0 right-0 w-[14%] bg-linear-to-l from-bg to-transparent motion-reduce:hidden" />
      </div>
    </section>
  )
}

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
        {intro && <p className="mt-3 max-w-[640px] text-balance text-body text-fg-2 lg:text-title-sm">{intro}</p>}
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
        <div>
          <h2 id="how-title" className="text-balance text-display-sm text-fg outline-none lg:text-display">
            {t.landing.howTitle}
          </h2>
          <p className="mt-3 max-w-[560px] text-title-sm text-fg-2">{t.landing.howBody}</p>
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
                    className={cx(
                      'flex w-full items-start gap-4 rounded-card border bg-surface p-4 text-start sm:p-5',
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
  // The free plan shows while an admin offers it (its note says for how many days); the paid packages while
  // they are on sale.
  const free = freeOffer(all)
  const packages = all.filter((pkg) => (pkg.free ? Boolean(free) : onSale(pkg)))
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
                  <SectionLink id={id} className="inline-flex h-11 items-center px-3 text-label text-fg-2 transition-colors duration-100 hover:text-fg">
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
          <div>
            <p className="mb-6 flex flex-wrap items-center gap-2 text-label text-fg">
              <span className="inline-flex h-10 items-center gap-2 rounded-pill border border-line bg-surface pe-4 ps-2 shadow-card">
                <BrandMark brand="facebook" size={24} />
                {facebook}
              </span>
            </p>
            <h1 id="screen-title" tabIndex={-1} className="text-balance text-display text-fg outline-none lg:text-display-lg">
              {t.landing.heroTitle}
            </h1>
            <p className="mt-5 max-w-[560px] text-body text-fg-2 lg:text-title-sm">{t.landing.heroBody}</p>
            {/* Two buttons of one width, side by side (they share the row equally on phones). */}
            <div className="mt-8 grid grid-cols-2 gap-3 sm:flex">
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

        <Partners />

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
            <p data-qa="free-note" className="mt-4 text-label text-fg-3">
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
          <div className="col-span-2 sm:col-span-1">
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
