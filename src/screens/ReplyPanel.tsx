import { useEffect, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ArrowLeft, Plus } from '../components/icons'
import { MediaArt } from '../components/MediaArt'
import { Modal, PanelHeader } from '../components/Overlay'
import { buttonClass, EmptyNote, RadioMark, toast } from '../components/ui'
import { assignTemplate, useApp, useFreezableApp, type Post } from '../data/store'
import { buzz } from '../lib/motion'
import { EMPTY } from '../i18n/empty'
import { cx } from '../lib/cx'
import { postStateLine } from './PostCard'
import { loadEditor, TemplateEditor, templateSummary } from './templateParts'

const TITLE_ID = 'reply-title'

/**
 * Pick a template for a post, or make one right here, then save (and turn the post on). The sheet, as grouped
 * settings: on the page's grey, the post (its picture, page, state and date) as one white row, then the templates
 * as one white list (64px rows, the chosen one tinted) ending with "new template", each under its label (the
 * way to every template at the end of its line); Save and Cancel at its foot.
 */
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
  // "New template" is one tap away: its editor's code comes now.
  useEffect(() => void loadEditor(), [])

  if (mode === 'create') {
    return (
      <>
        <PanelHeader
          id={TITLE_ID}
          title={t.editor.newTitle}
          onClose={onDone}
          closeLabel={t.common.close}
          start={
            <button type="button" aria-label={t.common.back} onClick={() => setMode('pick')} className="-ms-2 inline-flex size-control items-center justify-center rounded-control hover:bg-subtle">
              <ArrowLeft size={22} className="text-icon rtl:rotate-180" />
            </button>
          }
        />
        <TemplateEditor
          layout="panel"
          onCancel={() => setMode('pick')}
          onSaved={(template) => {
            setChoice(template.id)
            setMode('pick')
            buzz('save')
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
    else {
      buzz(activate && result === 'on' ? 'enable' : 'save')
      toast(activate && result === 'on' ? t.toast.activated : t.toast.saved)
    }
  }

  const page = app.pages.find((item) => item.id === post.pageId)
  const name = page ? (page.platform === 'instagram' && page.handle ? page.handle : page.name) : ''
  const { state, when } = postStateLine(t, post)

  return (
    <>
      <PanelHeader id={TITLE_ID} title={t.reply.title} onClose={onDone} closeLabel={t.common.close} />
      {/* Two groups on the page's grey, each a label (40px line, its words 16px in, as the rows' are) over a white
          card: the post, then the templates. */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-canvas px-4 pb-6 pt-2">
        <section aria-labelledby="reply-post-title">
          <h3 id="reply-post-title" className="flex h-10 items-center px-4 text-label text-fg-2">
            {post.type === 'reel' ? t.card.reel : t.reply.post}
          </h3>
          {/* Which post: its picture, its page, and its state and date, as its card's header says them (its words
              are not shown, as on the card). One 64px row. */}
          <div data-qa="reply-post" className="flex min-h-16 items-center gap-3 rounded-card border border-line bg-surface px-4 py-2">
            <div aria-hidden="true" className="w-12 shrink-0 overflow-hidden rounded-control">
              <MediaArt type={post.type} label={post.caption} thumb src={post.image} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-body text-fg">
                <bdi>{name}</bdi>
              </p>
              <p className="flex flex-wrap items-center gap-x-1.5 text-caption text-fg-3">
                <span>{state}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{when}</span>
              </p>
            </div>
          </div>
        </section>
        <section aria-labelledby="reply-choose" className="mt-3">
          {/* Its label, and the way to every template at the line's end. */}
          <div className="flex h-10 items-center justify-between gap-3 pe-2 ps-4">
            <h3 id="reply-choose" className="text-label text-fg-2">
              {t.reply.choose}
            </h3>
            <button
              type="button"
              onClick={() => navigate('/templates')}
              data-qa="reply-manage"
              className="wb-press inline-flex h-control shrink-0 items-center rounded-control px-2 text-label text-accent-text transition-colors duration-150 ease-soft hover:bg-tint active:bg-tint"
            >
              {t.reply.manage}
            </button>
          </div>
          {/* The templates, each a 64px row, and "new template" last. */}
          <div className="overflow-hidden rounded-card border border-line bg-surface">
            {app.templates.length === 0 ? (
              <EmptyNote qa="reply-templates-empty" text={EMPTY.templates} compact />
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
                      className={cx(
                        'flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-start transition-colors duration-150 ease-soft',
                        selected ? 'bg-tint' : 'bg-surface hover:bg-subtle active:bg-subtle',
                      )}
                    >
                      <RadioMark selected={selected} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body text-fg">{template.name}</span>
                        <span className="block text-caption text-fg-3">{templateSummary(template, t)}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => setMode('create')}
              data-qa="new-template"
              className="flex min-h-14 w-full items-center gap-3 border-t border-line bg-surface px-4 text-body text-accent-text transition-colors duration-150 ease-soft hover:bg-tint active:bg-tint"
            >
              {/* The plus in the 22px column of the round marks above. */}
              <span className="inline-flex w-[22px] shrink-0 justify-center">
                <Plus size={20} className="text-icon" />
              </span>
              {t.reply.newTemplate}
            </button>
          </div>
          {/* Turning the post on: a template first, said under the group. */}
          {activate && !post.templateId && (
            <p data-qa="reply-need" className="px-4 pt-2 text-caption text-fg-2">
              {t.reply.needTemplate}
            </p>
          )}
        </section>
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
