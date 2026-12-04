import { useEffect, useState } from 'react'
import { ArrowLeftRight, CirclePause, Plus, RefreshCw, Trash2 } from '../components/icons'
import { BrandMark } from '../components/BrandMark'
import { Link, usePanel, useRouterActions } from '../app/router'
import { useSettings, type ThemePref } from '../app/settings'
import { Modal, PanelHeader } from '../components/Overlay'
import { Avatar, buttonClass, Card, CheckBadge, RadioMark, ScreenHeader, Segmented, toast } from '../components/ui'
import { PageAvatar } from '../components/PageAvatar'
import {
  activeCount,
  connectInstagram,
  daysUntil,
  deactivateAll,
  hasActivePaidPlan,
  planInfo,
  restoreActive,
  selectedPage,
  startSignIn,
  transferPlan,
  useApp,
  useFreezableApp,
  type Page,
} from '../data/store'
import { findPackage } from '../data/catalog'
import { LANG_NAMES, LANGS, type Lang } from '../i18n'
import { cx } from '../lib/cx'
import { planLine } from '../lib/plan'
import { profileText } from '../i18n/profile'
import { ActionCard, CacheCard, DevicesCard } from './ProfileAccount'

function CardTitle({ title, body }: { title: string; body?: string }) {
  return (
    <div className="min-w-0">
      <h2 className="text-body text-fg">{title}</h2>
      {body && <p className="mt-0.5 text-label text-fg-2">{body}</p>}
    </div>
  )
}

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
 * The Meta account, all in one card: its state at a glance in the corner, the Facebook account Welambot works
 * through, every page and Instagram account it answers for with its own state (one that cannot answer says why,
 * with the button that connects it again), then connecting more and signing out. Connecting goes through
 * Facebook's own sign-in (data/store.ts): nothing here touches permissions or tokens.
 */
function MetaCard() {
  const { t, lang } = useSettings()
  const w = profileText[lang]
  const app = useApp()
  const { openOverlay } = useRouterActions()
  if (!app.session) return null
  const allWork = app.pages.every(pageWorks)
  /** Off to Meta and back to Profile (live); the demo connects at once and says so. */
  const connect = (instagram: boolean) => {
    const done = instagram ? connectInstagram('/profile') : startSignIn('/profile')
    if (done) toast(instagram ? t.toast.instagramConnected : t.toast.reconnected)
  }
  return (
    <Card qa="account-card">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 p-4 sm:px-5">
        <CardTitle title={w.meta.title} body={w.meta.body} />
        <ConnectionTag ok={allWork} qa="meta-status" />
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-line p-4 sm:px-5">
        <Avatar name={app.session.fullName} src={app.session.picture} size={40} tone={1} />
        <div className="min-w-0 flex-1 basis-40">
          <p className="break-words text-label text-fg">
            <bdi>{app.session.fullName}</bdi>
          </p>
          <p className="text-caption text-fg-3">{t.menu.facebookAccount}</p>
        </div>
        <button type="button" onClick={() => connect(false)} data-qa="reconnect" className={buttonClass('secondary', 'max-sm:w-full')}>
          <RefreshCw size={16} className="text-icon" />
          {w.profile.reconnect}
        </button>
      </div>
      <div className="border-t border-line">
        <h3 className="px-4 pt-3 text-caption text-fg-3 sm:px-5">{w.meta.pages}</h3>
        <ul data-qa="meta-pages" className="divide-y divide-line">
          {app.pages.map((page) => {
            const works = pageWorks(page)
            const instagram = page.platform === 'instagram'
            const problem = works ? null : instagram && page.problem === 'no_comments' && page.connected !== false ? w.meta.noComments : instagram ? w.meta.notConnectedInstagram : w.meta.notConnected
            return (
              <li key={page.id} data-qa="meta-page" data-page={page.id} data-state={works ? 'connected' : 'attention'} className="flex flex-wrap items-center gap-3 px-4 py-2.5 sm:px-5">
                <PageAvatar page={page} size={32} />
                <div className="min-w-0 flex-1 basis-40">
                  <p className="break-words text-label text-fg">
                    <bdi>{page.name}</bdi>
                  </p>
                  <p className={cx('text-caption', problem ? 'text-warn' : 'text-fg-3')}>{problem ?? planLine(planInfo(app, page), t)}</p>
                </div>
                {works ? (
                  <ConnectionTag ok />
                ) : (
                  <button type="button" onClick={() => connect(instagram)} data-qa="page-reconnect" className={buttonClass('primary', 'max-sm:w-full')}>
                    {w.meta.reconnect}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </div>
      {/* The card's own surface under a hairline: a tinted foot would run into the page behind it. */}
      <div className="flex flex-wrap gap-2.5 border-t border-line p-4 sm:px-5">
        <button type="button" onClick={() => connect(false)} data-qa="profile-add-page" className={buttonClass('secondary', 'max-sm:w-full')}>
          <Plus size={16} className="text-icon" />
          {t.pages.add}
        </button>
        {/* Instagram accounts come through Meta's Unified Login, when this account is offered it. */}
        {app.instagram && (
          <button type="button" onClick={() => connect(true)} data-qa="profile-connect-instagram" className={buttonClass('secondary', 'max-sm:w-full')}>
            <BrandMark brand="instagram" size={16} fallback={<Plus size={16} className="text-icon" />} />
            {t.pages.addInstagram}
          </button>
        )}
        <button type="button" onClick={() => openOverlay('confirm', 'logout')} data-qa="logout" className={buttonClass('danger', 'max-sm:w-full sm:ms-auto')}>
          {t.profile.logout}
        </button>
      </div>
    </Card>
  )
}

/** Account, language and theme, moving a plan, stopping every post, and signing out. */
export function ProfileScreen() {
  const { t, lang, theme, setLang, setTheme } = useSettings()
  const w = profileText[lang]
  const app = useApp()
  const { openOverlay } = useRouterActions()
  const page = selectedPage(app)
  if (!page || !app.session) return null

  const active = activeCount(app, page.id)
  const pkg = page.plan ? findPackage(page.plan.packageId) : undefined
  const transferable = hasActivePaidPlan(page)
  const transferNote = transferable ? null : pkg?.free && daysUntil(page.plan?.endsAt ?? '1970-01-01') >= 0 ? w.profile.freeNotTransferable : w.profile.noPaidPlan

  return (
    <div data-qa="profile-screen" className="max-w-[720px]">
      <ScreenHeader title={w.profile.title} />
      <div className="flex flex-col gap-3">
        <MetaCard />

        <Card qa="settings-card" className="flex flex-col gap-4 p-4 sm:p-5">
          <CardTitle title={w.profile.settings} />
          <Segmented<Lang>
            name="language"
            legend={t.profile.language}
            value={lang}
            onChange={setLang}
            options={LANGS.map((code) => ({ value: code, label: LANG_NAMES[code], lang: code }))}
          />
          <Segmented<ThemePref>
            name="theme"
            legend={w.profile.theme}
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'light', label: w.profile.themes.light },
              { value: 'dark', label: w.profile.themes.dark },
              { value: 'system', label: w.profile.themes.system },
            ]}
          />
        </Card>

        <DevicesCard />

        <ActionCard
          qa="transfer-card"
          icon={ArrowLeftRight}
          title={w.profile.transferTitle}
          body={w.profile.transferBody}
          action={
            <button type="button" disabled={!transferable} onClick={() => openOverlay('transfer')} data-qa="transfer-open" className={buttonClass('secondary', 'sm:min-w-40')}>
              {w.profile.transferButton}
            </button>
          }
        >
          <p className="mt-3 text-label text-fg">
            <bdi>{page.name}</bdi> · <span className="text-fg-2">{planLine(planInfo(app, page), t)}</span>
          </p>
          {transferNote && <p className="mt-3 rounded-control bg-subtle px-3.5 py-2.5 text-label text-fg-2">{transferNote}</p>}
        </ActionCard>

        <ActionCard
          qa="deactivate-card"
          icon={CirclePause}
          title={w.profile.deactivateTitle}
          body={w.profile.deactivateBody(active, page.name)}
          action={
            <button
              type="button"
              disabled={active === 0}
              onClick={() => {
                // One click, as asked; Undo in the message covers a slip.
                const ids = deactivateAll(page.id)
                toast(t.toast.allDeactivated(ids.length), {
                  label: t.common.undo,
                  run: () => toast(t.toast.restored(restoreActive(ids))),
                })
              }}
              data-qa="deactivate-all"
              className={buttonClass('danger', 'sm:min-w-40')}
            >
              {w.profile.deactivateButton}
            </button>
          }
        />

        <CacheCard />

        {/* Removing Welambot's access and deleting what it keeps: how it is done, in the policy's own words. */}
        <ActionCard
          qa="delete-data-card"
          icon={Trash2}
          title={w.meta.deleteTitle}
          body={w.meta.deleteBody}
          action={
            <Link to="/privacy#delete-data" data-qa="delete-data-open" className={buttonClass('secondary', 'sm:min-w-40')}>
              {w.meta.deleteButton}
            </Link>
          }
        />
      </div>
      {/* Moving a plan lives with Profile (the only place that opens it), in the same download. */}
      <TransferPanel />
    </div>
  )
}

const TRANSFER_TITLE = 'transfer-title'

function TransferContent({ onDone }: { onDone: () => void }) {
  const { t, lang } = useSettings()
  const w = profileText[lang]
  const [app, freeze] = useFreezableApp()
  const from = selectedPage(app)
  const targets = app.pages.filter((p) => p.id !== from?.id)
  const [choice, setChoice] = useState<string | null>(() => targets.find((p) => !hasActivePaidPlan(p))?.id ?? null)
  if (!from) return null
  const target = targets.find((p) => p.id === choice && !hasActivePaidPlan(p))
  const days = from.plan ? Math.max(0, daysUntil(from.plan.endsAt)) : 0

  const confirm = () => {
    if (!target) return
    freeze()
    const result = transferPlan(from.id, target.id)
    onDone()
    if (result === 'ok') toast(t.toast.transferred(target.name))
  }

  return (
    <>
      <PanelHeader id={TRANSFER_TITLE} title={w.transfer.title} onClose={onDone} closeLabel={t.common.close} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        <p className="text-caption text-fg-3">{w.transfer.from}</p>
        <p className="mb-5 text-label text-fg">
          <bdi>{from.name}</bdi> · <span className="text-fg-2">{planLine(planInfo(app, from), t)}</span>
        </p>
        <h3 id="transfer-choose" className="mb-2 text-label text-fg">
          {w.transfer.choose}
        </h3>
        <div role="radiogroup" aria-labelledby="transfer-choose" className="flex flex-col gap-2">
          {targets.map((page) => {
            const blocked = hasActivePaidPlan(page)
            const selected = page.id === target?.id
            return (
              <button
                key={page.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={blocked}
                data-qa="transfer-target"
                data-page={page.id}
                onClick={() => setChoice(page.id)}
                className={cx(
                  'flex items-center gap-3 rounded-card border-2 p-3 text-start transition-colors duration-100 disabled:opacity-55',
                  selected ? 'border-accent bg-tint' : 'border-line bg-surface enabled:hover:border-line-strong',
                )}
              >
                <PageAvatar page={{ name: page.name, platform: page.platform }} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-label text-fg">
                    <bdi>{page.name}</bdi>
                  </span>
                  <span className="block truncate text-caption text-fg-2">{blocked ? w.transfer.hasPlan : planLine(planInfo(app, page), t)}</span>
                </span>
                <RadioMark selected={selected} />
              </button>
            )
          })}
        </div>
        {target && (
          <div className="mt-5 flex flex-col gap-2 rounded-control bg-subtle px-4 py-3 text-label">
            <p className="text-fg">{w.transfer.summary(days, target.name)}</p>
            <p className="text-warn">{w.transfer.warning(from.name)}</p>
          </div>
        )}
      </div>
      <div className="flex gap-3 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        <button type="button" onClick={confirm} disabled={!target} data-qa="transfer-confirm" className={buttonClass('primary', 'flex-1')}>
          {w.transfer.confirm}
        </button>
        <button type="button" onClick={onDone} className={buttonClass('secondary')}>
          {t.common.cancel}
        </button>
      </div>
    </>
  )
}

/** Moves the selected page's paid plan to another page of the same account. */
export function TransferPanel() {
  const { open, id } = usePanel('transfer')
  const { closeOverlay } = useRouterActions()
  const app = useApp()
  const from = selectedPage(app)
  const valid = Boolean(from && hasActivePaidPlan(from))
  const [shownFor, setShownFor] = useState('')
  // Checked when the panel opens; after the move the source has no plan, but the panel still shows its summary while closing.
  const allowed = valid || shownFor === id

  useEffect(() => {
    if (open && valid) setShownFor(id)
  }, [open, valid, id])
  useEffect(() => {
    if (open && !allowed) closeOverlay()
  }, [open, allowed, closeOverlay])

  return (
    <Modal open={open && allowed} onClose={closeOverlay} labelledBy={TRANSFER_TITLE} qa="transfer">
      <TransferContent key={id} onDone={closeOverlay} />
    </Modal>
  )
}
