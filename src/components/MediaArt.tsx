import { cx } from '../lib/cx'
import type { MediaType } from '../data/store'
import { Play } from './icons'
import { Picture } from './Picture'

/** The box a post's picture is shown in: wide as in Facebook's feed, square as in Instagram's, tall for a reel. */
export type MediaShape = 'wide' | 'square' | 'tall'

const SHAPES: Record<MediaShape, string> = { wide: 'aspect-[1.91/1]', square: 'aspect-square', tall: 'aspect-[4/5]' }

/**
 * A post's or reel's picture in a box of fixed shape (so the list never moves while pictures arrive). The
 * Welambot mark holds the place until the picture from Facebook arrives, and stays when a post has none or it
 * cannot load. `shape`: the box in a post card, as the platform shows it (a reel's is a button there: its 48px
 * play mark grows a hair under the pointer). `thumb`: a small square at every width (the reply panel,
 * statistics), with a smaller play mark.
 */
export function MediaArt({ type, label, thumb = false, shape = 'wide', src }: { type: MediaType; label: string; thumb?: boolean; shape?: MediaShape; src?: string | null }) {
  return (
    <div role="img" aria-label={label} className={cx('relative w-full overflow-hidden', thumb ? 'aspect-square' : SHAPES[shape])}>
      <Picture src={src} fill mark={thumb ? 'w-1/2 max-w-7' : 'w-[18%] min-w-6 max-w-12'} />
      {type === 'reel' && (
        <span
          data-round=""
          className={cx(
            'absolute inset-0 m-auto flex items-center justify-center rounded-full bg-[#10182899] text-white',
            thumb ? 'size-6' : 'size-12 transition-transform duration-150 ease-soft group-hover:scale-105 group-active:scale-95',
          )}
        >
          <Play size={thumb ? 12 : 22} fill="currentColor" className={thumb ? undefined : 'ml-0.5'} />
        </span>
      )}
    </div>
  )
}
