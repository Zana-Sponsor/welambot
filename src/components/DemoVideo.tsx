import { useEffect, useRef } from 'react'
import { useSettings } from '../app/settings'
import { asset } from '../lib/base'
import { useReducedMotion } from '../lib/hooks'
import { cx } from '../lib/cx'

/**
 * A short silent screen recording of the app that loops like a GIF, at a fraction of a GIF's
 * size. It plays only while on screen, and shows its first frame when motion is reduced.
 */
export function DemoVideo({ name, label, width, height, className }: { name: string; label: string; width: number; height: number; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const reduced = useReducedMotion()
  const { lang } = useSettings()
  const file = `media/${name}-${lang}`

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
    <video
      key={file}
      ref={ref}
      aria-label={label}
      data-qa="demo-video"
      width={width}
      height={height}
      muted
      loop
      playsInline
      preload={reduced ? 'none' : 'metadata'}
      poster={asset(`${file}.webp`)}
      className={cx('block h-auto w-full bg-subtle', className)}
    >
      <source src={asset(`${file}.mp4`)} type="video/mp4" />
    </video>
  )
}
