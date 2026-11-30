import { useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ArrowLeft, Plus } from '../components/icons'
import { MediaArt } from '../components/MediaArt'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, PRESS, RadioMark, ROW_GRID, ROW_PRESS, ROW_TINT, toast } from '../components/ui'
import { assignTemplate, useApp, useFreezableApp, type Post } from '../data/store'
import { cx } from '../lib/cx'
import { TemplateEditor, templateSummary } from './TemplateEditor'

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
            <button type="button" aria-label={t.common.back} onClick={() => setMode('pick')} className={cx('inline-flex size-11 items-center justify-center rounded-control hover:bg-subtle active:bg-tint', PRESS)}>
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
        <div className="grid grid-cols-[3rem_minmax(0,1fr)_3rem] items-center gap-3 rounded-control bg-subtle p-2.5 text-center">
          <div aria-hidden="true" className="w-12 shrink-0 overflow-hidden rounded-mark">
            <MediaArt type={post.type} label={post.caption} thumb src={post.image} />
          </div>
          <p dir="auto" className="line-clamp-2 min-w-0 text-center text-label text-fg-2">
            {post.caption}
          </p>
        </div>
        {activate && !post.templateId && <p className="mt-4 rounded-control bg-tint px-4 py-3 text-label text-fg">{t.reply.needTemplate}</p>}
        <h3 id="reply-choose" className="mb-2.5 mt-5 text-center text-label text-fg">
          {t.reply.choose}
        </h3>
        {/* The templates and "new template" as one rounded group. */}
        <div className="overflow-hidden rounded-control border border-line">
          {app.templates.length === 0 ? (
            <p className="px-4 py-6 text-center text-label text-fg-2">{t.reply.noTemplates}</p>
          ) : (
            <div role="radiogroup" aria-labelledby="reply-choose" className="divide-y divide-line">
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
                    // The choice mark at the start, the template's name and what it sends in the middle.
                    className={cx('w-full p-4', ROW_GRID, ROW_PRESS, selected ? 'bg-tint' : cx('bg-surface', ROW_TINT))}
                  >
                    <span className="justify-self-center">
                      <RadioMark selected={selected} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-body text-fg">{template.name}</span>
                      <span className="block text-caption text-fg-3">{templateSummary(template, t)}</span>
                    </span>
                    <span />
                  </button>
                )
              })}
            </div>
          )}
          <button
            type="button"
            onClick={() => setMode('create')}
            data-qa="new-template"
            className={cx('flex h-14 w-full items-center justify-center gap-2 border-t border-line bg-surface px-4 text-label text-accent-text', ROW_PRESS, ROW_TINT)}
          >
            <Plus size={20} className="text-icon" />
            {t.reply.newTemplate}
          </button>
        </div>
        <button
          type="button"
          onClick={() => navigate('/templates')}
          className={cx('mx-auto mt-2 flex h-11 items-center justify-center rounded-control px-3 text-label text-accent-text hover:bg-tint active:bg-tint', PRESS)}
        >
          {t.reply.manage}
        </button>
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
