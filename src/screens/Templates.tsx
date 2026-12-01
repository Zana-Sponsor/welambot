import { useEffect } from 'react'
import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { LayoutTemplate } from '../components/icons'
import { buttonClass, EmptyState, ScreenHeader, toast } from '../components/ui'
import { useApp } from '../data/store'
import { loadEditor, TEMPLATE_FORM_ID, TemplateEditor, templateSummary } from './templateParts'

/** Create, edit and delete templates. They belong to the account and work on every page. */
export function TemplatesScreen() {
  const { t } = useSettings()
  const app = useApp()
  const { openOverlay } = useRouterActions()
  // The editor is a download of its own: here, it is likely to be opened next.
  useEffect(() => void loadEditor(), [])

  return (
    <div data-qa="templates-screen" className="max-w-[720px]">
      <ScreenHeader
        title={t.templates.title}
        action={
          <Link to="/templates/new" data-qa="template-new" className={buttonClass('primary')}>
            {t.templates.new}
          </Link>
        }
      />
      {app.templates.length === 0 ? (
        <EmptyState icon={LayoutTemplate} title={t.templates.empty} body={t.templates.emptyHint} />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card">
          {app.templates.map((template) => {
            const used = app.posts.filter((p) => p.templateId === template.id).length
            return (
              // The row opens the template. Phones: the row is the way to edit, so Delete is the only button.
              <li key={template.id} data-qa="template-card" data-template={template.id} className="flex items-center gap-3 p-4 sm:gap-6">
                <Link to={`/templates/${template.id}`} className="group flex min-h-11 min-w-0 flex-1 flex-col justify-center">
                  <span className="block truncate text-body text-fg group-hover:text-accent-text">{template.name}</span>
                  <span className="block text-caption text-fg-3">
                    {templateSummary(template, t)} · {t.summary.usedBy(used)}
                  </span>
                </Link>
                <div className="flex shrink-0 gap-2">
                  <Link to={`/templates/${template.id}`} className={buttonClass('secondary', 'max-sm:hidden')}>
                    {t.common.edit}
                  </Link>
                  <button type="button" onClick={() => openOverlay('confirm', `deleteTemplate:${template.id}`)} data-qa="template-delete" className={buttonClass('danger', 'max-sm:px-3')}>
                    {t.common.delete}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export function TemplateEditScreen({ id }: { id?: string }) {
  const { t } = useSettings()
  const app = useApp()
  const { back } = useRouterActions()
  const template = id ? app.templates.find((tpl) => tpl.id === id) : undefined

  if (id && !template) {
    return (
      <div>
        <ScreenHeader title={t.editor.editTitle} back={{ label: t.common.back, onClick: () => back('/templates') }} />
        <EmptyState
          title={t.editor.notFound}
          action={
            <Link to="/templates" className={buttonClass('secondary')}>
              {t.templates.title}
            </Link>
          }
        />
      </div>
    )
  }

  return (
    <div data-qa="template-edit-screen" className="max-w-[720px] xl:max-w-none">
      <ScreenHeader
        title={template ? t.editor.editTitle : t.editor.newTitle}
        back={{ label: t.common.back, onClick: () => back('/templates') }}
        action={
          <button type="submit" form={TEMPLATE_FORM_ID} data-qa="template-save-top" className={buttonClass('primary', 'min-w-24')}>
            {t.common.save}
          </button>
        }
      />
      <TemplateEditor
        key={id ?? 'new'}
        initial={template}
        onCancel={() => back('/templates')}
        onSaved={() => {
          toast(t.toast.saved)
          back('/templates')
        }}
      />
    </div>
  )
}
