import { Link, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { buttonClass, EmptyState, ScreenHeader, toast } from '../components/ui'
import { useApp } from '../data/store'
import { TemplateChips, TemplateEditor } from './TemplateEditor'

/** Create, edit and delete templates. They belong to the account and work on every page. */
export function TemplatesScreen() {
  const { t } = useSettings()
  const app = useApp()
  const { openOverlay } = useRouterActions()

  return (
    <div data-qa="templates-screen">
      <ScreenHeader
        title={t.templates.title}
        action={
          <Link to="/templates/new" data-qa="template-new" className={buttonClass('primary')}>
            {t.templates.new}
          </Link>
        }
      />
      {app.templates.length === 0 ? (
        <EmptyState title={t.templates.empty} body={t.templates.emptyHint} />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {app.templates.map((template) => {
            const used = app.posts.filter((p) => p.templateId === template.id).length
            return (
              <li key={template.id} data-qa="template-card" data-template={template.id} className="flex flex-col border border-line bg-surface">
                <Link to={`/templates/${template.id}`} className="block flex-1 p-4 hover:bg-subtle">
                  <span className="mb-2 block truncate text-body text-fg">{template.name}</span>
                  <TemplateChips template={template} t={t} />
                  <span className="mt-3 block text-caption text-fg-3">{t.summary.usedBy(used)}</span>
                </Link>
                <div className="grid grid-cols-2 border-t border-line">
                  <Link to={`/templates/${template.id}`} className="flex h-11 items-center justify-center text-label text-fg hover:bg-subtle">
                    {t.common.edit}
                  </Link>
                  <button
                    type="button"
                    onClick={() => openOverlay('confirm', `deleteTemplate:${template.id}`)}
                    data-qa="template-delete"
                    className="flex h-11 items-center justify-center border-s border-line text-label text-danger hover:bg-danger-tint"
                  >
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
        <ScreenHeader title={t.editor.editTitle} />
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
    <div data-qa="template-edit-screen" className="max-w-[720px]">
      <ScreenHeader title={template ? t.editor.editTitle : t.editor.newTitle} />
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
