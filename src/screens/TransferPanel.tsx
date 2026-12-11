import { useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, PlanBadge, RadioMark, toast } from '../components/ui'
import { PageAvatar } from '../components/PageAvatar'
import { daysUntil, hasActivePaidPlan, planInfo, planKind, selectedPage, transferPlan, useApp, useFreezableApp } from '../data/store'
import { buzz } from '../lib/motion'
import { cx } from '../lib/cx'
import { planLine } from '../lib/plan'
import { profileText } from '../i18n/profile'

/*
 * Moving a page's paid plan to another page of the same account: Plans opens it (its “Transfer plan” button,
 * under a running paid plan), in Plans' own download.
 */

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
    if (result === 'ok') {
      buzz('save')
      toast(t.toast.transferred(target.name))
    }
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
                <PlanBadge kind={planKind(page)} />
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
