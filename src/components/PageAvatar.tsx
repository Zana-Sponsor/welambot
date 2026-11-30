import type { Page } from '../data/demo'
import { BrandMark } from './BrandMark'
import { Avatar } from './ui'

/**
 * A page's picture. An Instagram account's carries Instagram's own mark at its corner, on a ring of the
 * surface, so the two kinds tell apart at a glance; a Facebook page (the usual kind) has none.
 */
export function PageAvatar({ page, size, className }: { page: Pick<Page, 'name' | 'picture' | 'platform'>; size: number; className?: string }) {
  const badge = Math.max(14, Math.round(size * 0.42))
  return (
    <span className={`relative inline-flex shrink-0 ${className ?? ''}`} style={{ width: size, height: size }}>
      <Avatar name={page.name} src={page.picture} size={size} />
      {page.platform === 'instagram' && (
        <span
          data-qa="platform-badge"
          data-platform="instagram"
          aria-hidden="true"
          className="absolute -bottom-0.5 -end-0.5 inline-flex items-center justify-center rounded-mark bg-surface"
          style={{ width: badge, height: badge }}
        >
          <BrandMark brand="instagram" size={badge - 3} />
        </span>
      )}
    </span>
  )
}
