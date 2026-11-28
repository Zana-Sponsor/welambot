import { useCallback, useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings, type ThemePref } from '../app/settings'
import { Modal, PanelHeader } from '../components/Overlay'
import { Avatar, buttonClass, Card, CheckBadge, ScreenHeader, Segmented, toast } from '../components/ui'
import {
  activeCount,
  daysUntil,
  deactivateAll,
  deleteTemplate,
  hasActivePaidPlan,
  logout,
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

function CardTitle({ title, body }: { title: string; body?: string }) {
  return (
    <div className="min-w-0">
      <h2 className="text-title-sm text-fg">{title}</h2>
      {body && <p className="mt-1 text-label text-fg-2">{body}</p>}
    </div>
  )
}

/** Account, language and theme, moving a plan, stopping every post, and signing out. */
export function ProfileScreen() {
  const { t, lang, theme, setLang, setTheme } = useSettings()
  const app = useApp()
  const { openOverlay } = useRouterActions()
  const page = selectedPage(app)
  if (!page || !app.session) return null

  const active = activeCount(app, page.id)
  const pkg = page.plan ? findPackage(page.plan.packageId) : undefined
  const transferable = hasActivePaidPlan(page)
  const transferNote = transferable ? null : pkg?.free && daysUntil(page.plan?.endsAt ?? '1970-01-01') >= 0 ? t.profile.freeNotTransferable : t.profile.noPaidPlan

  return (
    <div data-qa="profile-screen" className="flex max-w-[720px] flex-col gap-4">
      <ScreenHeader title={t.profile.title} />

      <Card qa="account-card" className="p-4">
        <div className="flex items-center gap-4">
          <Avatar name={app.session.fullName} src={app.session.picture} size={56} tone={1} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-title-sm text-fg">
              <bdi>{app.session.fullName}</bdi>
            </p>
            <p className="text-label text-fg-3">{t.menu.facebookAccount}</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-3 border-t border-line pt-4">
          <button type="button" onClick={() => toast(t.toast.reconnected)} data-qa="reconnect" className={buttonClass('secondary', 'flex-1')}>
            {t.profile.reconnect}
          </button>
          <button type="button" onClick={() => openOverlay('confirm', 'logout')} data-qa="logout" className={buttonClass('danger', 'flex-1')}>
            {t.profile.logout}
          </button>
        </div>
      </Card>

      <Card qa="settings-card" className="flex flex-col gap-5 p-4">
        <CardTitle title={t.profile.settings} />
        <Segmented<Lang>
          name="language"
          legend={t.profile.language}
          value={lang}
          onChange={setLang}
          options={LANGS.map((code) => ({ value: code, label: LANG_NAMES[code], lang: code }))}
        />
        <Segmented<ThemePref>
          name="theme"
          legend={t.profile.theme}
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'light', label: t.profile.themes.light },
            { value: 'dark', label: t.profile.themes.dark },
            { value: 'system', label: t.profile.themes.system },
          ]}
        />
      </Card>

      <Card qa="transfer-card" className="flex flex-col gap-4 p-4">
        <CardTitle title={t.profile.transferTitle} body={t.profile.transferBody} />
        <p className="text-label text-fg">
          <bdi>{page.name}</bdi> · <span className="text-fg-2">{planLine(planInfo(app, page), t)}</span>
        </p>
        {transferNote && <p className="bg-subtle px-3 py-2 text-label text-fg-2">{transferNote}</p>}
        <div>
          <button type="button" disabled={!transferable} onClick={() => openOverlay('transfer')} data-qa="transfer-open" className={buttonClass('secondary')}>
            {t.profile.transferButton}
          </button>
        </div>
      </Card>

      <Card qa="deactivate-card" className="flex flex-col gap-4 p-4">
        <CardTitle title={t.profile.deactivateTitle} body={t.profile.deactivateBody(active, page.name)} />
        <div>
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
            className={buttonClass('danger')}
          >
            {t.profile.deactivateButton}
          </button>
        </div>
      </Card>

    </div>
  )
}

const TRANSFER_TITLE = 'transfer-title'

function TransferContent({ onDone }: { onDone: () => void }) {
  const { t } = useSettings()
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
      <PanelHeader id={TRANSFER_TITLE} title={t.transfer.title} onClose={onDone} closeLabel={t.common.close} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        <p className="text-caption text-fg-3">{t.transfer.from}</p>
        <p className="mb-5 text-body text-fg">
          <bdi>{from.name}</bdi> · <span className="text-fg-2">{planLine(planInfo(app, from), t)}</span>
        </p>
        <h3 id="transfer-choose" className="mb-2 text-label text-fg">
          {t.transfer.choose}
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
                  'flex items-center gap-3 border p-3 text-start transition-colors duration-100 disabled:opacity-55',
                  selected ? 'border-accent bg-tint' : 'border-line enabled:hover:bg-subtle',
                )}
              >
                <Avatar name={page.name} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body text-fg">
                    <bdi>{page.name}</bdi>
                  </span>
                  <span className="block truncate text-caption text-fg-2">{blocked ? t.transfer.hasPlan : planLine(planInfo(app, page), t)}</span>
                </span>
                {selected ? <CheckBadge size={20} qa="selected" /> : <span aria-hidden="true" className="size-5 shrink-0 border border-line-strong" />}
              </button>
            )
          })}
        </div>
        {target && (
          <div className="mt-5 flex flex-col gap-2 bg-subtle px-4 py-3 text-label">
            <p className="text-fg">{t.transfer.summary(days, target.name)}</p>
            <p className="text-warn">{t.transfer.warning(from.name)}</p>
          </div>
        )}
      </div>
      <div className="flex gap-3 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        <button type="button" onClick={confirm} disabled={!target} data-qa="transfer-confirm" className={buttonClass('primary', 'flex-1')}>
          {t.transfer.confirm}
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

const CONFIRM_TITLE = 'confirm-title'

interface ConfirmView {
  title: string
  body: string
  action: string
  run: () => void
}

function useConfirmView(kind: string, id: string): ConfirmView | null {
  const { t } = useSettings()
  const [app, freeze] = useFreezableApp()
  const { closeOverlay, navigate } = useRouterActions()

  if (kind === 'deleteTemplate') {
    const template = app.templates.find((tpl) => tpl.id === id)
    if (!template) return null
    const used = app.posts.filter((p) => p.templateId === template.id && p.active).length
    return {
      title: t.confirm.deleteTemplateTitle,
      body: t.confirm.deleteTemplateBody(template.name, used),
      action: t.common.delete,
      run: () => {
        freeze()
        deleteTemplate(template.id)
        closeOverlay()
        toast(t.toast.templateDeleted)
      },
    }
  }
  if (kind === 'logout') {
    return {
      title: t.confirm.logoutTitle,
      body: t.confirm.logoutBody,
      action: t.profile.logout,
      run: () => {
        logout()
        navigate('/', { replace: true })
      },
    }
  }
  return null
}

function ConfirmContent({ kind, id, onClose, onMissing }: { kind: string; id: string; onClose: () => void; onMissing: () => void }) {
  const { t } = useSettings()
  const view = useConfirmView(kind, id)
  const missing = view === null
  useEffect(() => {
    if (missing) onMissing()
  }, [missing, onMissing])
  if (!view) return null
  return (
    <>
      <PanelHeader id={CONFIRM_TITLE} title={view.title} onClose={onClose} closeLabel={t.common.close} />
      <p className="p-4 text-body text-fg-2">{view.body}</p>
      <div className="flex gap-3 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        <button type="button" onClick={view.run} data-qa="confirm-yes" className={buttonClass('destructive', 'flex-1')}>
          {view.action}
        </button>
        <button type="button" onClick={onClose} data-qa="confirm-no" className={buttonClass('secondary')}>
          {t.common.cancel}
        </button>
      </div>
    </>
  )
}

/** Asks before anything that cannot be undone in one click. The action is named in the panel's history entry. */
export function ConfirmPanel() {
  const { open, param, id } = usePanel('confirm')
  const { closeOverlay } = useRouterActions()
  const [kind = '', target = ''] = param.split(':')
  const onMissing = useCallback(() => {
    if (open) closeOverlay()
  }, [open, closeOverlay])
  return (
    <Modal open={open} onClose={closeOverlay} labelledBy={CONFIRM_TITLE} qa="confirm">
      <ConfirmContent key={id} kind={kind} id={target} onClose={closeOverlay} onMissing={onMissing} />
    </Modal>
  )
}
