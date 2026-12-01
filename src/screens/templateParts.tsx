import { lazy, Suspense } from 'react'
import { useSettings } from '../app/settings'
import { ScreenLoader } from '../components/Loader'
import type { Template } from '../data/store'
import type { Messages } from '../i18n'
import type { EditorProps } from './TemplateEditor'

/*
 * What the rest of the app needs of the template editor, without the editor itself: its code (with the
 * questions and the order form) is a download of its own, fetched ahead (the Templates screen, a post's reply
 * panel, the app's idle time) so it opens at once.
 */

/** The full-screen editor's form, so a save button outside it (in the title row) can send it. */
export const TEMPLATE_FORM_ID = 'template-form'

/** One quiet line: how many replies, and which extras are on. */
export function templateSummary(template: Template, t: Messages): string {
  const parts = [t.summary.replies(template.replies.length)]
  if (template.tag) parts.push(t.summary.tag)
  if (template.dm) parts.push(t.summary.dm)
  // What the private message is made of, besides its text: a voice, pictures, products.
  if (template.dm && template.blocks.includes('voice') && template.voice) parts.push(t.summary.voice)
  if (template.dm && template.blocks.includes('images') && template.images.length > 0) parts.push(t.summary.images(template.images.length))
  if (template.dm && template.blocks.includes('products') && template.products.length > 0) parts.push(t.summary.products(template.products.length))
  if (template.topics?.length) parts.push(t.summary.topics(template.topics.length))
  if (template.order?.on) parts.push(t.summary.order)
  return parts.join(' · ')
}

type EditorModule = typeof import('./TemplateEditor')
let editor: EditorModule | null = null
let download: Promise<EditorModule> | null = null

/** The editor's code: fetched once. */
export const loadEditor = () =>
  (download ??= import('./TemplateEditor').then((module) => {
    editor = module
    return module
  }))
export const editorReady = () => editor !== null

const Lazy = lazy(() => loadEditor().then((module) => ({ default: module.TemplateEditor })))

function EditorLoading() {
  const { t } = useSettings()
  return <ScreenLoader label={t.common.loading} className="min-h-60 flex-1" />
}

/**
 * The editor: at once when its code is here. Otherwise, in a panel, a loading sign in its place; on its own
 * screen, the screen waits (the app keeps the one before in view until the code has come).
 */
export function TemplateEditor(props: EditorProps) {
  const Ready = editor?.TemplateEditor
  if (Ready) return <Ready {...props} />
  return props.embedded ? (
    <Suspense fallback={<EditorLoading />}>
      <Lazy {...props} />
    </Suspense>
  ) : (
    <Lazy {...props} />
  )
}
