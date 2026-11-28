import { useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ArrowLeft } from '../components/icons'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, CheckBadge, toast } from '../components/ui'
import { assignTemplate, useApp, useFreezableApp, type Post } from '../data/store'
import { cx } from '../lib/cx'
import { TemplateChips, TemplateEditor } from './TemplateEditor'

const TITLE_ID = 'reply-title'

/** Pick a template for a post, or make one right here, then save (and turn the post on). */
function ReplyContent({ postId, activate, onDone }: { postId: string; activate: boolean; onDone: () => void }) {
  const [app, freeze] = useFreezableApp()
  const post = app.posts.find((p) => p.id === postId)
  return post ? <ReplyForm post={post} app={app} freeze={freeze} activate={activate} onDone={onDone} /> : null
}

function ReplyForm({ post, app, freeze, activate, onDone }: { post: Post; app: ReturnType<typeof useApp>; freeze: () => void; activate: boolean; onDone: () => void }) {
  const { t } = useSettings()
  const { navigate } = useRouterActions()
  const [mode, setMode] = useState<'pick' | 'create'>('pick')
  const [choice, setChoice] = useState<string | null>(post.templateId)
  const wantsOn = activate || post.active

  if (mode === 'create') {
    return (
      <>
        <PanelHeader
          id={TITLE_ID}
          title={t.editor.newTitle}
          onClose={onDone}
          closeLabel={t.common.close}
          start={
            <button type="button" aria-label={t.common.back} onClick={() => setMode('pick')} className="-ms-2 inline-flex size-11 items-center justify-center hover:bg-subtle">
              <ArrowLeft size={22} className="text-icon rtl:rotate-180" />
            </button>
          }
        />
        <TemplateEditor
          embedded
          onCancel={() => setMode('pick')}
          onSaved={(template) => {
            setChoice(template.id)
            setMode('pick')
            toast(t.toast.saved)
          }}
        />
      </>
    )
  }

  const save = () => {
    if (!choice) return
    freeze()
    const result = assignTemplate(post.id, choice, activate)
    onDone()
    if (result === 'limit') toast(t.toast.limit)
    else if (result === 'noPlan') toast(t.toast.noPlan)
    else toast(activate && result === 'on' ? t.toast.activated : t.toast.saved)
  }

  return (
    <>
      <PanelHeader id={TITLE_ID} title={t.reply.title} onClose={onDone} closeLabel={t.common.close} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        <p dir="auto" className="mb-4 line-clamp-2 text-start text-label text-fg-2">
          {post.caption}
        </p>
        {activate && !post.templateId && <p className="mb-4 bg-tint px-4 py-3 text-label text-fg">{t.reply.needTemplate}</p>}
        <h3 id="reply-choose" className="mb-2 text-label text-fg">
          {t.reply.choose}
        </h3>
        {app.templates.length === 0 ? (
          <p className="border border-dashed border-line-strong px-4 py-6 text-center text-label text-fg-2">{t.reply.noTemplates}</p>
        ) : (
          <div role="radiogroup" aria-labelledby="reply-choose" className="flex flex-col gap-2">
            {app.templates.map((template) => {
              const selected = template.id === choice
              return (
                <button
                  key={template.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-qa="template-option"
                  data-template={template.id}
                  onClick={() => setChoice(template.id)}
                  className={cx(
                    'flex items-start gap-3 border p-4 text-start transition-colors duration-100',
                    selected ? 'border-accent bg-tint' : 'border-line hover:bg-subtle',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="mb-2 block truncate text-body text-fg">{template.name}</span>
                    <TemplateChips template={template} t={t} />
                  </span>
                  {selected ? <CheckBadge size={20} qa="selected" /> : <span aria-hidden="true" className="size-5 shrink-0 border border-line-strong" />}
                </button>
              )
            })}
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={() => setMode('create')} data-qa="new-template" className={buttonClass('secondary', 'flex-1')}>
            {t.reply.newTemplate}
          </button>
          <button type="button" onClick={() => navigate('/templates')} className={buttonClass('ghost')}>
            {t.reply.manage}
          </button>
        </div>
      </div>
      <div className="flex gap-3 border-t border-line p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        <button type="button" onClick={save} disabled={!choice} data-qa="reply-save" className={buttonClass('primary', 'flex-1')}>
          {wantsOn && !post.active ? t.reply.saveAndActivate : t.common.save}
        </button>
        <button type="button" onClick={onDone} className={buttonClass('secondary')}>
          {t.common.cancel}
        </button>
      </div>
    </>
  )
}

/** Mounted once in the app; opens for the post named in the panel's history entry. */
export function ReplyPanel() {
  const { open, param, id } = usePanel('reply')
  const { closeOverlay } = useRouterActions()
  const app = useApp()
  const [postId = '', intent] = param.split(':')
  const exists = app.posts.some((p) => p.id === postId)

  // A panel entry for a post that no longer exists (an old history entry) closes itself.
  useEffect(() => {
    if (open && !exists) closeOverlay()
  }, [open, exists, closeOverlay])

  return (
    <Modal open={open && exists} onClose={closeOverlay} labelledBy={TITLE_ID} qa="reply">
      <ReplyContent key={id} postId={postId} activate={intent === 'activate'} onDone={closeOverlay} />
    </Modal>
  )
}
