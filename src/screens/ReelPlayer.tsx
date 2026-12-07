import { useEffect, useRef, useState } from 'react'
import { usePanel, useRouterActions } from '../app/router'
import { useSettings } from '../app/settings'
import { ExternalLink, X } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { Lightbox } from '../components/Overlay'
import { apiCall } from '../data/api'
import { useApp, type Page, type Post } from '../data/store'
import { asset } from '../lib/base'
import { cx } from '../lib/cx'

const TITLE_ID = 'reel-title'
/** A wait for data this long shows the loading sign over the video (a short hiccup never flashes it). */
const BUFFERING_MS = 400

type Load = { status: 'loading' } | { status: 'ready'; url: string } | { status: 'failed' }

/**
 * Where a reel's video is: asked of the server when the reel opens (Facebook's or Instagram's address for it works
 * for a while, so it is never kept with the post). The demo plays a recording of the app instead.
 */
function useReelVideo(pageId: string | undefined, postId: string | undefined, lang: string): Load {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  useEffect(() => {
    if (!pageId || !postId) return
    if (!__LIVE__) {
      setLoad({ status: 'ready', url: asset(`media/hero-${lang}.mp4`) })
      return
    }
    let gone = false
    setLoad({ status: 'loading' })
    apiCall<{ url?: unknown }>(`/v1/my/pages/${encodeURIComponent(pageId)}/posts/${encodeURIComponent(postId)}/video`, { timeout: 15000 })
      .then((answer) => {
        if (gone) return
        setLoad(typeof answer?.url === 'string' && /^https:\/\//.test(answer.url) ? { status: 'ready', url: answer.url } : { status: 'failed' })
      })
      .catch(() => {
        if (!gone) setLoad({ status: 'failed' })
      })
    return () => {
      gone = true
    }
  }, [pageId, postId, lang])
  return load
}

/** A round button on the video (close, the reel on its platform): white on the dark veil every overlay on artwork uses. */
const ROUND = 'inline-flex size-10 shrink-0 items-center justify-center rounded-pill bg-[rgba(16,24,40,0.6)] text-white transition-colors duration-150 ease-soft hover:bg-[rgba(16,24,40,0.7)]'

function ReelView({ post, page, open, onClose }: { post: Post | undefined; page: Page | undefined; open: boolean; onClose: () => void }) {
  const { t, lang } = useSettings()
  const load = useReelVideo(post?.pageId, post?.id, lang)
  const video = useRef<HTMLVideoElement>(null)
  const [buffering, setBuffering] = useState(false)
  const [broken, setBroken] = useState(false)
  const instagram = page?.platform === 'instagram'

  // Plays as soon as it can, with sound (the tap that opened it allows that); a browser that will not (an iPhone
  // after the wait for the address) plays it muted, and its own controls turn the sound on.
  useEffect(() => {
    const el = video.current
    if (!el || load.status !== 'ready') return
    el.play().catch(() => {
      el.muted = true
      el.play().catch(() => undefined)
    })
  }, [load])

  // Closing: it stops at once (its panel still fades out for a moment).
  useEffect(() => {
    if (!open) video.current?.pause()
  }, [open])

  useEffect(() => {
    const el = video.current
    if (!el) return
    let timer = 0
    const waiting = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setBuffering(true), BUFFERING_MS)
    }
    const resume = () => {
      window.clearTimeout(timer)
      setBuffering(false)
    }
    el.addEventListener('waiting', waiting)
    el.addEventListener('playing', resume)
    el.addEventListener('pause', resume)
    el.addEventListener('canplay', resume)
    return () => {
      window.clearTimeout(timer)
      el.removeEventListener('waiting', waiting)
      el.removeEventListener('playing', resume)
      el.removeEventListener('pause', resume)
      el.removeEventListener('canplay', resume)
    }
  }, [load])

  const failed = load.status === 'failed' || broken || !post
  const waiting = !failed && (load.status === 'loading' || buffering)
  return (
    <>
      <h2 id={TITLE_ID} className="sr-only">
        {post?.caption || t.card.reel}
      </h2>
      <div data-qa="reel-stage" data-state={failed ? 'failed' : load.status} className="relative flex min-h-0 flex-1 items-center justify-center">
        {/* Until the video comes, the reel's own picture holds its place (as it shows in the card). */}
        {load.status !== 'ready' && post?.image && !failed && <img src={post.image} alt="" aria-hidden="true" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-contain opacity-60" />}
        {load.status === 'ready' && !broken && (
          <video
            ref={video}
            data-qa="reel-video"
            src={load.url}
            poster={post?.image ?? undefined}
            controls
            playsInline
            preload="auto"
            onError={() => setBroken(true)}
            className="size-full object-contain"
          />
        )}
        {waiting && (
          <span role="status" aria-label={t.card.reelLoading} className="pointer-events-none absolute inset-0 m-auto flex size-14 items-center justify-center">
            <LoaderMark size={40} inverse />
          </span>
        )}
        {failed && (
          <div data-qa="reel-failed" role="alert" className="flex max-w-[32ch] flex-col items-center gap-4 px-6 text-center">
            <p className="text-body text-white">{t.card.reelFailed}</p>
            {post?.link && (
              <a href={post.link} target="_blank" rel="noopener noreferrer" data-qa="reel-open" className="inline-flex h-control items-center gap-2 rounded-control bg-white px-4 text-label text-[#005aee]">
                <ExternalLink size={16} className="shrink-0" />
                {instagram ? t.menu.openInstagram : t.card.openFacebook}
              </a>
            )}
          </div>
        )}
        {/* On top, clear of the phone's notch: closing (the reading's start) and the reel on its platform (its end). */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-3 px-3 pt-[max(12px,env(safe-area-inset-top))]">
          <button type="button" data-qa="panel-close" aria-label={t.common.close} onClick={onClose} className={cx(ROUND, 'pointer-events-auto')} data-round="">
            <X size={22} />
          </button>
          {post?.link && !failed && (
            <a
              href={post.link}
              target="_blank"
              rel="noopener noreferrer"
              data-qa="reel-open"
              aria-label={instagram ? t.menu.openInstagram : t.card.openFacebook}
              title={instagram ? t.menu.openInstagram : t.card.openFacebook}
              className={cx(ROUND, 'pointer-events-auto')}
              data-round=""
            >
              <ExternalLink size={20} />
            </a>
          )}
        </div>
      </div>
    </>
  )
}

/** A reel, watched in the app: the reel's picture opens it (Posts, Reels, Home), full window, on black. */
export function ReelPlayer() {
  const app = useApp()
  const { open, param, id } = usePanel('reel')
  const { closeOverlay } = useRouterActions()
  const post = app.posts.find((candidate) => candidate.id === param)
  const page = post ? app.pages.find((candidate) => candidate.id === post.pageId) : undefined
  return (
    <Lightbox open={open} onClose={closeOverlay} labelledBy={TITLE_ID} qa="reel">
      <ReelView key={id} post={post} page={page} open={open} onClose={closeOverlay} />
    </Lightbox>
  )
}
