import { useCallback, useEffect } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, toast } from '../components/ui'
import { deleteTemplate, logout, useFreezableApp } from '../data/store'

/*
 * Asks before anything that cannot be undone in one click: deleting a template (Templates) and signing out
 * (Profile). Part of the first download, as Templates opens it.
 */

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
      <p className="p-5 text-center text-body text-fg-2">{view.body}</p>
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
