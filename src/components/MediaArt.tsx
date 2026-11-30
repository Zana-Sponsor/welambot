import { cx } from '../lib/cx'
import type { MediaType } from '../data/store'
import { Play } from './icons'
import { Picture } from './Picture'

/**
 * A post's or reel's picture in a box of fixed shape (so the list never moves while pictures arrive). The
 * Welambot mark holds the place until the picture from Facebook arrives, and stays when a post has none or it
 * cannot load. `thumb`: a small square at every width (the reply panel, statistics), with a smaller play mark.
 * `banner`: across the top of a post's card, 16:9 at every width.
 */
export function MediaArt({ type, label, thumb = false, banner = false, src }: { type: MediaType; label: string; thumb?: boolean; banner?: boolean; src?: string | null }) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cx(
        'relative w-full overflow-hidden',
        thumb ? 'aspect-square' : banner ? 'aspect-video' : type === 'reel' ? 'aspect-[4/5] md:aspect-square' : 'aspect-square md:aspect-[16/10]',
      )}
    >
      <Picture src={src} fill mark={thumb ? 'w-1/2 max-w-7' : undefined} />
      {type === 'reel' && (
        <span
          data-round=""
          className={cx('absolute inset-0 m-auto flex items-center justify-center rounded-full bg-[#10182899] text-white', thumb ? 'size-6' : banner ? 'size-12' : 'size-8 md:size-12')}
        >
          <Play size={thumb ? 12 : 18} fill="currentColor" />
        </span>
      )}
    </div>
  )
}
