import { Lock } from './shopIcons'
import { EmptyState } from './ui'

/**
 * In place of what only the plans open (the free plan has no orders, no answers by question, no Arabic
 * replies, no voice or products in private messages): the same shape as every empty place, marked with a lock:
 * what is not there, one short line, and the way to the plans. `inset`: inside a form, the quieter frame (the
 * form's own save stays its one primary button); else a card on a screen.
 */
export function PlanLock({ qa, title, body, action, inset = false, className }: { qa: string; title: string; body: string; action: string; inset?: boolean; className?: string }) {
  return <EmptyState qa={qa} icon={Lock} title={title} body={body} action={{ label: action, to: '/plans', qa: `${qa}-plans` }} frame={inset ? 'inset' : 'card'} className={className} />
}
