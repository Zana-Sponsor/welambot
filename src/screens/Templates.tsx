import { useCallback, useEffect, useState } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { FormSheet, PanelHeader } from '../components/Overlay'
import { LayoutTemplate, Pencil, Plus, Trash2 } from '../components/icons'
import { buttonClass, EmptyState, ScreenHeader, toast } from '../components/ui'
import { useApp, type Template } from '../data/store'
import { loadEditor, TemplateEditor, templateSummaryParts } from './templateParts'

const SHEET_TITLE = 'template-sheet-title'

/**
 * Create, edit and delete templates. They belong to the account and work on every page. Each template is a card:
 * its name, what it does, how many posts use it, and its two actions. A new template and an edit open in a
 * full-screen sheet over the list (`editing`: 'new', a template's id, or nothing); each has its own address, so
 * Back closes the sheet and the list is where it was.
 */
export function TemplatesScreen({ editing = null }: { editing?: string | null }) {
  const { t } = useSettings()
  const app = useApp()
  const { back, openOverlay } = useRouterActions()
  // The editor is a download of its own: here, it is likely to be opened next.
  useEffect(() => void loadEditor(), [])
  const close = useCallback(() => back('/templates'), [back])

  return (
    <div data-qa="templates-screen" className="max-w-[720px]">
      <ScreenHeader
        title={t.templates.title}
        action={
          <Link to="/templates/new" data-qa="template-new" className={buttonClass('primary')}>
            <Plus size={16} />
            {t.templates.new}
          </Link>
        }
      />
      {app.templates.length === 0 ? (
        <EmptyState icon={LayoutTemplate} title={t.templates.empty} body={t.templates.emptyHint} action={{ label: t.templates.new, to: '/templates/new', qa: 'templates-empty-new' }} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {app.templates.map((template) => (
            <TemplateCard
              key={template.id}
              template={template}
              used={app.posts.filter((p) => p.templateId === template.id).length}
              onDelete={() => openOverlay('confirm', `deleteTemplate:${template.id}`)}
            />
          ))}
        </ul>
      )}
      <TemplateSheet editing={editing} onClose={close} />
    </div>
  )
}

/**
 * A template as a card: its name, what it does as small soft chips, a quiet line under a hairline (how many posts
 * use it), and its two actions side by side: Edit, light and quiet, and Delete in a pink blush. Under a pointer the
 * card lifts a little.
 */
function TemplateCard({ template, used, onDelete }: { template: Template; used: number; onDelete: () => void }) {
  const { t } = useSettings()
  return (
    <li data-qa="template-card" data-template={template.id} className="flex flex-col rounded-card border border-line bg-surface p-4 shadow-card transition-shadow duration-150 ease-soft hover:shadow-card-hover">
      <h2 className="truncate text-body text-fg">{template.name}</h2>
      <ul data-qa="template-chips" className="mt-2.5 flex flex-wrap gap-1.5">
        {templateSummaryParts(template, t).map((part, index) => (
          <li key={`${index}-${part}`} className="rounded-mark bg-subtle px-2 py-1 text-caption text-fg-2">
            {part}
          </li>
        ))}
      </ul>
      <div className="mt-auto pt-3">
        <p className="border-t border-line pt-3 text-caption text-fg-3">{t.summary.usedBy(used)}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Link to={`/templates/${template.id}`} aria-label={`${t.common.edit}: ${template.name}`} data-qa="template-edit" className={buttonClass('secondary', 'w-full')}>
            <Pencil size={16} className="text-icon" />
            {t.common.edit}
          </Link>
          <button type="button" onClick={onDelete} aria-label={`${t.common.delete}: ${template.name}`} data-qa="template-delete" data-tone="bad" className={buttonClass('danger', 'w-full')}>
            <Trash2 size={16} />
            {t.common.delete}
          </button>
        </div>
      </div>
    </li>
  )
}

/**
 * The sheet a new template or an edit opens in: the title and its close button, then the form (or, for a template
 * that is not there, a short note and the way to the list). While it fades out it keeps what it showed; each
 * opening starts a fresh form.
 */
function TemplateSheet({ editing, onClose }: { editing: string | null; onClose: () => void }) {
  const { t } = useSettings()
  const app = useApp()
  const open = editing !== null
  const [shown, setShown] = useState(editing)
  const [round, setRound] = useState(0)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setRound((value) => value + 1)
  }
  if (open && editing !== shown) setShown(editing)

  const id = shown !== null && shown !== 'new' ? shown : undefined
  const template = id ? app.templates.find((tpl) => tpl.id === id) : undefined
  const missing = id !== undefined && !template

  return (
    <FormSheet open={open} onClose={onClose} labelledBy={SHEET_TITLE} qa="template-sheet" wide={!missing}>
      <PanelHeader id={SHEET_TITLE} size="lg" title={id ? t.editor.editTitle : t.editor.newTitle} onClose={onClose} closeLabel={t.common.close} />
      {missing ? (
        <EmptyState frame="none" icon={LayoutTemplate} title={t.editor.notFound} body={t.editor.notFoundBody} action={{ label: t.templates.title, to: '/templates' }} className="my-auto" />
      ) : (
        <TemplateEditor
          key={`${round}:${shown ?? ''}`}
          layout="sheet"
          initial={template}
          onCancel={onClose}
          onSaved={() => {
            toast(t.toast.saved)
            onClose()
          }}
        />
      )}
    </FormSheet>
  )
}
