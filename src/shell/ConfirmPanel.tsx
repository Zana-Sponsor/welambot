import { useCallback, useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Modal, PanelHeader } from '../components/Overlay'
import { LoaderMark } from '../components/Loader'
import { buttonClass, toast } from '../components/ui'
import { cancelOrder, deleteTemplate, logout, useFreezableApp } from '../data/store'
import { formatNumber } from '../i18n'
import { liveText } from '../i18n/live'

/*
 * Asks before anything that cannot be undone in one click: deleting a template (Templates), signing out
 * (Profile) and, live, cancelling an order that waits for its payment (Plans). Part of the first download, as
 * Templates opens it.
 */

const CONFIRM_TITLE = 'confirm-title'

interface ConfirmView {
  title: string
  body: string
  action: string
  /** The other button's word (by default, Cancel). */
  keep?: string
  /** Waited for (the button busy meanwhile) when it asks the server. */
  run: () => void | Promise<void>
}

function useConfirmView(kind: string, id: string): ConfirmView | null {
  const { t, lang } = useSettings()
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
  // Live: an order that waits for its payment, not wanted after all. The server asks FastPay first.
  if (__LIVE__ && kind === 'cancelOrder') {
    const order = app.purchases.find((p) => p.id === id && p.status === 'pending')
    if (!order) return null
    const l = liveText[lang].cancelOrder
    return {
      title: l.title,
      body: `${l.body(t.packages[order.packageId], t.common.price(formatNumber(order.amount)))}${order.special ? ` ${l.special}` : ''}`,
      action: l.confirm,
      keep: l.keep,
      run: async () => {
        // The question stays as it is while the server answers (the order leaves the list once cancelled).
        freeze()
        const outcome = await cancelOrder(order.id)
        if (outcome === 'cancelled') {
          toast(l.done)
          navigate('/plans', { replace: true })
          return
        }
        closeOverlay()
        if (outcome === 'paid') toast(l.paid)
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
  const [busy, setBusy] = useState(false)
  const missing = view === null
  useEffect(() => {
    if (missing) onMissing()
  }, [missing, onMissing])
  if (!view) return null
  const run = () => {
    if (busy) return
    const waiting = view.run()
    if (!waiting) return
    setBusy(true)
    void waiting.finally(() => setBusy(false))
  }
  return (
    <>
      <PanelHeader id={CONFIRM_TITLE} title={view.title} onClose={onClose} closeLabel={t.common.close} />
      <p className="p-4 text-label text-fg-2">{view.body}</p>
      <div className="flex gap-3 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        {/* Busy, it keeps its colour and shows the spinner (it takes no second tap). */}
        <button type="button" onClick={run} aria-busy={busy} data-qa="confirm-yes" className={buttonClass('destructive', 'flex-1')}>
          {busy && <LoaderMark size={16} inverse />}
          {view.action}
        </button>
        <button type="button" onClick={onClose} disabled={busy} data-qa="confirm-no" className={buttonClass('secondary')}>
          {view.keep ?? t.common.cancel}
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
