import { useEffect, useState } from 'react'
import { ArrowLeftRight, CirclePause } from '../components/icons'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings, type ThemePref } from '../app/settings'
import { Modal, PanelHeader } from '../components/Overlay'
import { Avatar, buttonClass, Card, RadioMark, ROW_GRID, ROW_PRESS, ScreenHeader, Segmented, toast } from '../components/ui'
import { PageAvatar } from '../components/PageAvatar'
import {
  activeCount,
  daysUntil,
  deactivateAll,
  hasActivePaidPlan,
  planInfo,
  restoreActive,
  selectedPage,
  transferPlan,
  useApp,
  useFreezableApp,
} from '../data/store'
import { findPackage } from '../data/catalog'
import { LANG_NAMES, LANGS, type Lang } from '../i18n'
import { cx } from '../lib/cx'
import { planLine } from '../lib/plan'
import { profileText } from '../i18n/profile'
import { ActionCard, CacheCard, DevicesCard } from './ProfileAccount'

function CardTitle({ title, body }: { title: string; body?: string }) {
  return (
    <div className="min-w-0 text-center">
      <h2 className="text-title-sm text-fg">{title}</h2>
      {body && <p className="mx-auto mt-1 max-w-prose text-label text-fg-2">{body}</p>}
    </div>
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
    <div data-qa="profile-screen" className="mx-auto max-w-[720px]">
      <ScreenHeader title={w.profile.title} />
      {/* Cards 16px apart; the title above keeps its own 20px (no gap added to it). */}
      <div className="flex flex-col gap-4">
        <Card qa="account-card" className="p-4 sm:p-5 lg:p-6">
          {/* The person in the middle: the picture, the name, the account it is. */}
          <div className="flex flex-col items-center gap-2 text-center">
            <Avatar name={app.session.fullName} src={app.session.picture} size={64} tone={1} />
            <div className="min-w-0 max-w-full">
              <p className="truncate text-title-sm text-fg">
                <bdi>{app.session.fullName}</bdi>
              </p>
              <p className="text-label text-fg-3">{t.menu.facebookAccount}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:justify-center">
            <button type="button" onClick={() => toast(t.toast.reconnected)} data-qa="reconnect" className={buttonClass('secondary', 'sm:min-w-40')}>
              {w.profile.reconnect}
            </button>
            <button type="button" onClick={() => openOverlay('confirm', 'logout')} data-qa="logout" className={buttonClass('danger', 'sm:min-w-40')}>
              {t.profile.logout}
            </button>
          </div>
        </Card>

        <Card qa="settings-card" className="flex flex-col gap-5 p-4 sm:p-5">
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
          <p className="mt-3 text-center text-label text-fg">
            <bdi>{page.name}</bdi> · <span className="text-fg-2">{planLine(planInfo(app, page), t)}</span>
          </p>
          {transferNote && <p className="mt-3 rounded-control bg-subtle px-3.5 py-2.5 text-center text-label text-fg-2">{transferNote}</p>}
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
        <p className="text-center text-caption text-fg-3">{w.transfer.from}</p>
        <p className="mb-5 text-center text-body text-fg">
          <bdi>{from.name}</bdi> · <span className="text-fg-2">{planLine(planInfo(app, from), t)}</span>
        </p>
        <h3 id="transfer-choose" className="mb-2 text-center text-label text-fg">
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
                  'rounded-card border-2 p-3 disabled:opacity-55',
                  ROW_GRID,
                  ROW_PRESS,
                  selected ? 'border-accent bg-tint' : 'border-line bg-surface enabled:hover:border-line-strong',
                )}
              >
                <PageAvatar page={{ name: page.name, platform: page.platform }} size={36} className="justify-self-center" />
                <span className="min-w-0">
                  <span className="block truncate text-body text-fg">
                    <bdi>{page.name}</bdi>
                  </span>
                  <span className="block truncate text-caption text-fg-2">{blocked ? w.transfer.hasPlan : planLine(planInfo(app, page), t)}</span>
                </span>
                <span className="justify-self-center">
                  <RadioMark selected={selected} />
                </span>
              </button>
            )
          })}
        </div>
        {target && (
          <div className="mt-5 flex flex-col gap-2 rounded-control bg-subtle px-4 py-3 text-center text-label">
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
