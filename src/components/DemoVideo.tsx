import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../app/settings'
import { asset } from '../lib/base'
import { useReducedMotion } from '../lib/hooks'
import { cx } from '../lib/cx'
import { LoaderMark } from './Loader'

/**
 * A short silent screen recording of the app that loops like a GIF, at a fraction of a GIF's
 * size. It plays only while on screen, and shows its first frame when motion is reduced. `loop={false}`
 * with `onEnded`: plays once, then says so (the landing's steps move on to the next one).
 */
export function DemoVideo({
  name,
  label,
  width,
  height,
  className,
  loop = true,
  onEnded,
}: {
  name: string
  label: string
  width: number
  height: number
  className?: string
  loop?: boolean
  onEnded?: () => void
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const reduced = useReducedMotion()
  const { t, lang } = useSettings()
  const file = `media/${name}-${lang}`
  const [buffering, setBuffering] = useState(false)

  // A slow line: when the video has to stop and wait for data, the loading sign shows over it
  // (after a moment, so a short hiccup never flashes it).
  useEffect(() => {
    const video = ref.current
    if (!video) return
    let timer = 0
    const waiting = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setBuffering(true), 400)
    }
    const resume = () => {
      window.clearTimeout(timer)
      setBuffering(false)
    }
    video.addEventListener('waiting', waiting)
    video.addEventListener('playing', resume)
    video.addEventListener('pause', resume)
    return () => {
      window.clearTimeout(timer)
      video.removeEventListener('waiting', waiting)
      video.removeEventListener('playing', resume)
      video.removeEventListener('pause', resume)
    }
  }, [file])

  useEffect(() => {
    const video = ref.current
    if (!video || reduced) return
    const play = () => {
      video.play().catch(() => {
        // Autoplay refused (battery saver, data saver): the poster stays.
      })
    }
    if (!('IntersectionObserver' in window)) {
      play()
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) play()
        else video.pause()
      },
      { threshold: 0.35 },
    )
    observer.observe(video)
    return () => {
      observer.disconnect()
      video.pause()
    }
  }, [reduced, file])

  return (
    <div className="relative">
      <video
        key={file}
        ref={ref}
        aria-label={label}
        data-qa="demo-video"
        width={width}
        height={height}
        muted
        loop={loop}
        onEnded={onEnded}
        playsInline
        preload={reduced ? 'none' : 'metadata'}
        poster={asset(`${file}.webp`)}
        className={cx('block h-auto w-full bg-subtle', className)}
      >
        <source src={asset(`${file}.mp4`)} type="video/mp4" />
      </video>
      {buffering && (
        <span role="status" aria-label={t.common.loading} data-qa="video-loader" className="absolute inset-0 flex items-center justify-center">
          <LoaderMark size={48} />
        </span>
      )}
    </div>
  )
}
