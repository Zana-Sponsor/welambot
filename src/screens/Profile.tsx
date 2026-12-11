import { useRef, type RefObject } from 'react'
import { LogOut, Plus, RefreshCw, Trash2, X } from '../components/icons'
import { BrandMark } from '../components/BrandMark'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings, type ThemePref } from '../app/settings'
import { Modal, Popover } from '../components/Overlay'
import { Avatar, Card, CheckBadge, ScreenHeader, toast } from '../components/ui'
import { connectInstagram, startSignIn, useApp, type Page } from '../data/store'
import { LANG_NAMES, LANGS, type Lang } from '../i18n'
import { cx } from '../lib/cx'
import { useIsDesktop, useLeaving } from '../lib/hooks'
import { profileText } from '../i18n/profile'
import { DeleteAccountSheet } from './DeleteAccount'
import { ActionRow, Languages, Lead, ProfileSection, SunMoon } from './ProfileAccount'

/** A connection's state in a word: connected (the blue tick), or needing to be connected again (amber). */
function ConnectionTag({ ok, qa = 'connection-status' }: { ok: boolean; qa?: string }) {
  const { lang } = useSettings()
  const w = profileText[lang].meta
  return (
    <span data-qa={qa} data-state={ok ? 'connected' : 'attention'} data-tone={ok ? 'good' : 'warn'} className={cx('inline-flex h-6 shrink-0 items-center gap-1.5 rounded-mark px-2 text-caption', ok ? 'bg-tint text-accent-text' : 'bg-warn-tint text-warn')}>
      {ok ? <CheckBadge size={14} /> : <RefreshCw size={14} className="shrink-0 text-warn" />}
      {ok ? w.connected : w.attention}
    </span>
  )
}

/** Whether a page can answer: connected, and (Instagram) allowed to manage comments. */
const pageWorks = (page: Page) => page.connected !== false && !(page.platform === 'instagram' && page.problem === 'no_comments')

/**
 * The account's part of Profile's card: at its top the Facebook account Welambot works through (its 48px picture,
 * its name, and its state at the end: connected; or needing attention when a page of it cannot answer), then
 * connecting it again, a new page, and Instagram (when offered). Connecting goes through Facebook's own sign-in
 * (data/store.ts): nothing here touches permissions or tokens. The pages themselves are not listed here: the page
 * list has them.
 */
function AccountSection() {
  const { t, lang } = useSettings()
  const w = profileText[lang]
  const app = useApp()
  const [leaving, leave] = useLeaving<'reconnect' | 'page' | 'instagram'>()
  if (!app.session) return null
  const allWork = app.pages.every(pageWorks)
  /**
   * Off to Meta and back to Profile (live: the row shows the spinner while the browser goes, and takes no second
   * tap); the demo connects at once and says so.
   */
  const connect = (row: 'reconnect' | 'page' | 'instagram') => {
    if (leaving) return
    const instagram = row === 'instagram'
    const done = instagram ? connectInstagram('/profile') : startSignIn('/profile')
    if (done) toast(instagram ? t.toast.instagramConnected : t.toast.reconnected)
    else leave(row)
  }
  return (
    <>
      <ProfileSection qa="account-card">
        <div className="flex min-h-18 items-center gap-3 px-4 py-3 sm:px-5">
          <Lead>
            <Avatar name={app.session.fullName} src={app.session.picture} size={48} tone={1} />
          </Lead>
          <div className="min-w-0 flex-1">
            <p className="break-words text-body text-fg">
              <bdi>{app.session.fullName}</bdi>
            </p>
            <p className="text-caption text-fg-3">{t.menu.facebookAccount}</p>
          </div>
          <ConnectionTag ok={allWork} qa="meta-status" />
        </div>
      </ProfileSection>
      <ProfileSection qa="connect-section">
        <div className="py-1">
          <ActionRow control="reconnect" icon={RefreshCw} title={w.profile.reconnect} arrow busy={leaving === 'reconnect'} onClick={() => connect('reconnect')} />
          <ActionRow control="profile-add-page" icon={Plus} title={t.pages.add} arrow busy={leaving === 'page'} onClick={() => connect('page')} />
          {/* Instagram accounts come through Meta's Unified Login, when this account is offered it. */}
          {app.instagram && (
            <ActionRow
              control="profile-connect-instagram"
              mark={<BrandMark brand="instagram" size={20} fallback={<Plus size={20} className="text-icon" />} />}
              title={t.pages.addInstagram}
              arrow
              busy={leaving === 'instagram'}
              onClick={() => connect('instagram')}
            />
          )}
        </div>
      </ProfileSection>
    </>
  )
}

const SETTING_TITLE = 'setting-title'
type Setting = 'language' | 'theme'

/**
 * Choosing the language or the appearance (Profile's two setting rows open it): its name, then its three choices,
 * the chosen one tinted with the blue tick (as the page list). A choice applies at once and closes it. A sheet on a
 * phone; on a computer, a small panel under its row, at the row's end where its value is.
 */
function SettingChooser({ anchors }: { anchors: Record<Setting, RefObject<HTMLDivElement | null>> }) {
  const { t, lang, theme, setLang, setTheme } = useSettings()
  const w = profileText[lang]
  const { open, param } = usePanel('setting')
  const { closeOverlay } = useRouterActions()
  const desktop = useIsDesktop()
  const chosen = useRef<HTMLButtonElement>(null)
  const which: Setting = param === 'theme' ? 'theme' : 'language'
  const options =
    which === 'language'
      ? LANGS.map((code) => ({ value: code as string, label: LANG_NAMES[code], lang: code as string | undefined }))
      : (['light', 'dark', 'system'] as const).map((value) => ({ value: value as string, label: w.profile.themes[value], lang: undefined }))
  const current: string = which === 'language' ? lang : theme
  const choose = (value: string) => {
    if (value !== current) {
      if (which === 'language') setLang(value as Lang)
      else setTheme(value as ThemePref)
    }
    closeOverlay()
  }
  const body = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div data-grip="" className="flex min-h-13 shrink-0 items-center gap-2 pe-1.5 ps-4">
        <h2 id={SETTING_TITLE} className="min-w-0 flex-1 truncate text-body text-fg">
          {which === 'language' ? t.profile.language : w.profile.theme}
        </h2>
        {!desktop && (
          <button type="button" aria-label={t.common.close} onClick={closeOverlay} data-qa="panel-close" className="wb-press inline-flex size-control shrink-0 items-center justify-center rounded-control hover:bg-subtle active:bg-tint">
            <X size={20} className="text-icon" />
          </button>
        )}
      </div>
      <div role="radiogroup" aria-labelledby={SETTING_TITLE} className="flex flex-col pb-[env(safe-area-inset-bottom)]">
        {options.map((option) => {
          const on = option.value === current
          return (
            <button
              key={option.value}
              ref={on ? chosen : undefined}
              type="button"
              role="radio"
              aria-checked={on}
              data-qa="setting-option"
              data-value={option.value}
              onClick={() => choose(option.value)}
              className={cx('flex min-h-14 items-center gap-3 border-t border-line px-4 py-2 text-start transition-colors duration-100', on ? 'bg-tint' : 'hover:bg-subtle active:bg-tint')}
            >
              <span lang={option.lang} className="min-w-0 flex-1 truncate text-label text-fg">
                {option.label}
              </span>
              {/* The tick's place, in every row. */}
              <span className="inline-flex size-4.5 shrink-0">{on && <CheckBadge qa="selected" />}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
  return desktop ? (
    <Popover open={open} onClose={closeOverlay} labelledBy={SETTING_TITLE} qa="setting" anchorRef={anchors[which]} width={280} align="end" initialFocus={chosen}>
      {body}
    </Popover>
  ) : (
    <Modal open={open} onClose={closeOverlay} labelledBy={SETTING_TITLE} qa="setting" initialFocus={chosen}>
      {body}
    </Modal>
  )
}

/** Account, language and theme, signing out, and deleting the account. */
export function ProfileScreen() {
  const { t, lang, theme } = useSettings()
  const w = profileText[lang]
  const app = useApp()
  const { openOverlay } = useRouterActions()
  const languageRow = useRef<HTMLDivElement>(null)
  const themeRow = useRef<HTMLDivElement>(null)
  if (!app.session) return null

  return (
    <div data-qa="profile-screen" className="max-w-[720px]">
      <ScreenHeader title={w.profile.title} />
      {/* One card, one design: every part a row of the same three columns (ProfileAccount.tsx). */}
      <Card qa="profile-card" className="overflow-hidden">
        <AccountSection />

        {/* The settings: each a row with its value at its end; a tap opens its three choices. */}
        <ProfileSection qa="settings-card">
          <div className="py-1">
            <ActionRow
              qa="language-row"
              control="language-open"
              rowRef={languageRow}
              icon={Languages}
              title={t.profile.language}
              value={<span lang={lang}>{LANG_NAMES[lang]}</span>}
              arrow
              onClick={() => openOverlay('setting', 'language')}
            />
            <ActionRow qa="theme-row" control="theme-open" rowRef={themeRow} icon={SunMoon} title={w.profile.theme} value={w.profile.themes[theme]} arrow onClick={() => openOverlay('setting', 'theme')} />
          </div>
        </ProfileSection>

        {/* Leaving: signing out (asked first), and deleting the account (its own screen, DeleteAccount.tsx), the one red row. */}
        <ProfileSection qa="logout-section">
          <div className="py-1">
            <ActionRow control="logout" icon={LogOut} title={t.profile.logout} mirror onClick={() => openOverlay('confirm', 'logout')} />
            <ActionRow control="delete-account" icon={Trash2} title={w.leave.title} tone="danger" onClick={() => openOverlay('deleteAccount')} />
          </div>
        </ProfileSection>
      </Card>
      <SettingChooser anchors={{ language: languageRow, theme: themeRow }} />
      <DeleteAccountSheet />
    </div>
  )
}
