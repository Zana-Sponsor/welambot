import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../app/settings'
import { Play, Trash2 } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { Mic, Pause, Square, Upload } from '../components/shopIcons'
import { buttonClass, PRESS } from '../components/ui'
import { keepTemplateVoice } from '../data/store'
import { canRecord, prepareFile, startRecording, VoiceError, type Recorder } from '../lib/audio'
import { cx } from '../lib/cx'
import { WAV_SECONDS_MAX, type PreparedVoice } from '../lib/wav'
import { composerText, type VoiceErrors } from '../i18n/composer'
import type { FormVoiceFile } from './compose'

/*
 * The voice part of a message: recorded with the microphone, or an audio file the owner has (m4a, mp3, aac, wav,
 * ogg, webm), made the same small WAV file in the browser (lib/audio.ts) and kept on Welambot's server like a
 * picture. This is a download of its own: it loads when a message with a voice part is opened.
 */

type Update = (update: (current: FormVoiceFile | null) => FormVoiceFile | null) => void

/** 83 seconds as 1:23. */
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/**
 * The address a recording is played from. The demo keeps a recording as a data address (it lives in the browser's
 * storage), which the page's policy does not let sound come from: it is turned into a blob address first (the
 * server's recordings are https addresses and need nothing).
 */
function playable(source: string): { address: string; temporary: boolean } {
  if (!source.startsWith('data:')) return { address: source, temporary: false }
  try {
    const comma = source.indexOf(',')
    const type = source.slice(5, comma).split(';')[0] || 'audio/wav'
    const binary = atob(source.slice(comma + 1))
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
    return { address: URL.createObjectURL(new Blob([bytes], { type })), temporary: true }
  } catch {
    return { address: source, temporary: false }
  }
}

/** What the page can say about a recording that is playing: whether it plays, how far it is, and whether the browser refused. */
function usePlayer(source: string | null) {
  const [state, setState] = useState({ playing: false, time: 0, failed: false })
  const audioRef = useRef<HTMLAudioElement | null>(null)
  useEffect(() => {
    if (!source) return
    const { address, temporary } = playable(source)
    const audio = new Audio()
    audio.preload = 'metadata'
    audio.src = address
    audioRef.current = audio
    const onTime = () => setState((current) => ({ ...current, time: audio.currentTime }))
    const onPlay = () => setState((current) => ({ ...current, playing: true, failed: false }))
    const onPause = () => setState((current) => ({ ...current, playing: false }))
    const onEnded = () => {
      audio.currentTime = 0
      setState((current) => ({ ...current, playing: false, time: 0 }))
    }
    const onError = () => setState((current) => ({ ...current, playing: false, failed: true }))
    audio.addEventListener('timeupdate', onTime)
    audio.addEventListener('play', onPlay)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('error', onError)
    return () => {
      audio.pause()
      audio.removeEventListener('timeupdate', onTime)
      audio.removeEventListener('play', onPlay)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
      audio.removeAttribute('src')
      audio.load()
      if (temporary) URL.revokeObjectURL(address)
      audioRef.current = null
      setState({ playing: false, time: 0, failed: false })
    }
  }, [source])
  const toggle = () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) audio.play().catch(() => setState((current) => ({ ...current, playing: false, failed: true })))
    else audio.pause()
  }
  return { ...state, toggle }
}

/** What a recording that could not be made or kept says. */
function problemText(error: unknown, errors: VoiceErrors): string {
  if (error instanceof VoiceError) return errors[error.problem]
  const code = error instanceof Error ? error.message : ''
  if (code === 'invalid_audio') return errors.invalid
  if (code === 'too_many_recordings') return errors.tooMany
  if (code === 'size') return errors.size
  return errors.upload
}

function VoiceSlot({ slot, title, hint, value, update, error }: { slot: 'ckb' | 'ar'; title?: string; hint?: string; value: FormVoiceFile | null; update: Update; error?: string }) {
  const { lang, t } = useSettings()
  const v = composerText[lang].voice
  const errors = v.errors
  const fileRef = useRef<HTMLInputElement>(null)
  const meterRef = useRef<HTMLDivElement>(null)
  /** The microphone's recorder while one is running; a plain object, so it can be let go of when the page is left. */
  const [session] = useState<{ recorder: Recorder | null }>(() => ({ recorder: null }))
  const [phase, setPhase] = useState<'starting' | 'recording' | 'working' | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const finishRef = useRef<(reason?: 'lost') => void>(() => undefined)
  const player = usePlayer(value && !value.uploading ? (value.local ?? value.url) : null)
  const recordable = canRecord()

  useEffect(
    () => () => {
      // Leaving while the microphone is on: let go of it.
      session.recorder?.cancel()
      session.recorder = null
    },
    [session],
  )

  const release = () => {
    if (value?.local) URL.revokeObjectURL(value.local)
  }

  /** A recording or a file, made ready: shown at once, then kept (a recording that cannot be kept is taken out again). */
  const take = async (make: () => Promise<PreparedVoice>) => {
    setProblem(null)
    setPhase('working')
    let prepared: PreparedVoice
    try {
      prepared = await make()
    } catch (error) {
      setPhase(null)
      setProblem(problemText(error, errors))
      return
    }
    const local = URL.createObjectURL(prepared.blob)
    release()
    update(() => ({ id: '', url: '', seconds: Math.max(1, Math.ceil(prepared.seconds)), local, uploading: true }))
    setPhase(null)
    try {
      const kept = await keepTemplateVoice(prepared)
      update((current) => (current?.local === local ? { id: kept.id, url: kept.url, seconds: kept.seconds, local, uploading: false } : current))
    } catch (error) {
      update((current) => (current?.local === local ? null : current))
      URL.revokeObjectURL(local)
      setProblem(problemText(error, errors))
    }
  }

  const begin = async () => {
    if (phase) return
    setProblem(null)
    setSeconds(0)
    setPhase('starting')
    try {
      session.recorder = await startRecording({
        level: (level) => {
          if (meterRef.current) meterRef.current.style.transform = `scaleX(${Math.max(0.03, level)})`
        },
        time: (elapsed) => setSeconds(Math.floor(elapsed)),
        limit: () => finishRef.current(),
        lost: () => finishRef.current('lost'),
      })
      setPhase('recording')
    } catch (error) {
      setPhase(null)
      setProblem(problemText(error, errors))
    }
  }

  const finish = (reason?: 'lost') => {
    const recorder = session.recorder
    if (!recorder) return
    session.recorder = null
    void take(async () => {
      const prepared = await recorder.stop()
      // The microphone went away: what was caught is kept, and the line says so.
      if (reason === 'lost') setProblem(errors.lost)
      return prepared
    })
  }

  const cancel = () => {
    session.recorder?.cancel()
    session.recorder = null
    setPhase(null)
  }

  useEffect(() => {
    finishRef.current = finish
  })

  const onFile = (files: FileList | null) => {
    const file = files?.[0]
    if (fileRef.current) fileRef.current.value = ''
    if (file) void take(() => prepareFile(file))
  }

  const remove = () => {
    release()
    setProblem(null)
    update(() => null)
  }

  const again = () => {
    release()
    update(() => null)
    void begin()
  }

  const message = problem ?? error ?? (player.failed ? v.playFailed : null)
  const state = phase === 'recording' || phase === 'starting' ? 'recording' : phase === 'working' ? 'working' : value ? (value.uploading ? 'uploading' : 'ready') : 'empty'
  const total = value?.seconds ?? 0
  const percent = total > 0 ? Math.min(100, (player.time / total) * 100) : 0

  return (
    <div data-qa="voice-slot" data-slot={slot} data-state={state} className="flex flex-col gap-3">
      {title && (
        <div>
          <p className="text-label text-fg">{title}</p>
          {hint && <p className="mt-0.5 text-caption text-fg-3">{hint}</p>}
        </div>
      )}

      {state === 'empty' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap gap-2">
            {recordable && (
              <button type="button" onClick={() => void begin()} data-qa="voice-record" aria-invalid={Boolean(error)} className={buttonClass('primary', 'min-w-36 flex-1 sm:flex-none')}>
                <Mic size={18} />
                {v.record}
              </button>
            )}
            <button type="button" onClick={() => fileRef.current?.click()} data-qa="voice-upload" aria-invalid={!recordable && Boolean(error)} className={buttonClass('secondary', 'min-w-36 flex-1 sm:flex-none')}>
              <Upload size={18} className="text-icon" />
              {v.upload}
            </button>
          </div>
          <p className="text-caption text-fg-3">{recordable ? v.maxNote : `${errors.unsupported} · ${v.maxNote}`}</p>
        </div>
      )}

      {state === 'recording' && (
        <div className="flex flex-col gap-3 rounded-control bg-subtle p-3">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" data-round="" className="size-2.5 shrink-0 animate-pulse rounded-full bg-danger motion-reduce:animate-none" />
            <span dir="ltr" data-qa="voice-timer" className="shrink-0 text-body text-fg tabular-nums">
              {clock(seconds)}
              <span className="text-fg-3"> / {clock(WAV_SECONDS_MAX)}</span>
            </span>
            <div role="img" aria-label={v.level} className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-pill bg-line">
              <div ref={meterRef} data-qa="voice-meter" className="h-full origin-left rounded-pill bg-accent transition-transform duration-75 rtl:origin-right" style={{ transform: 'scaleX(0.03)' }} />
            </div>
          </div>
          <span role="status" className="sr-only">
            {v.recording}
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={() => finish()} disabled={phase === 'starting'} data-qa="voice-stop" className={buttonClass('primary', 'flex-1')}>
              <Square size={16} fill="currentColor" />
              {v.stop}
            </button>
            <button type="button" onClick={cancel} data-qa="voice-cancel" className={buttonClass('secondary')}>
              {t.common.cancel}
            </button>
          </div>
        </div>
      )}

      {state === 'working' && (
        <div role="status" className="flex items-center gap-3 rounded-control bg-subtle p-3 text-label text-fg-2">
          <LoaderMark size={24} />
          {v.preparing}
        </div>
      )}

      {(state === 'ready' || state === 'uploading') && value && (
        <div className="flex flex-col gap-3">
          <div data-qa="voice-player" role="group" aria-label={v.ready} className="flex items-center gap-3 rounded-control bg-subtle p-2 pe-4">
            <button
              type="button"
              onClick={player.toggle}
              disabled={state === 'uploading'}
              aria-label={player.playing ? v.pause : v.play}
              data-qa="voice-play"
              data-playing={player.playing ? 'true' : 'false'}
              className={cx('inline-flex size-11 shrink-0 items-center justify-center rounded-pill bg-accent text-on-accent shadow-button-solid hover:bg-accent-hover active:bg-accent-press active:shadow-pressed disabled:opacity-60', PRESS)}
            >
              {state === 'uploading' ? <LoaderMark size={22} inverse /> : player.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>
            <div aria-hidden="true" className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-pill bg-line">
              <div className="h-full rounded-pill bg-accent" style={{ width: `${percent}%` }} />
            </div>
            <span dir="ltr" data-qa="voice-time" className="shrink-0 text-label text-fg-2 tabular-nums">
              {clock(player.time)} / {clock(total)}
            </span>
          </div>
          {state === 'uploading' ? (
            <p role="status" className="text-caption text-fg-3">
              {v.uploading}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={again} data-qa="voice-again" className={buttonClass('secondary')}>
                <Mic size={18} className="text-icon" />
                {v.again}
              </button>
              <button type="button" onClick={remove} data-qa="voice-remove" className={buttonClass('secondary')}>
                <Trash2 size={18} className="text-icon" />
                {v.remove}
              </button>
            </div>
          )}
        </div>
      )}

      <input ref={fileRef} type="file" accept="audio/*,.m4a,.mp3,.aac,.wav,.ogg,.webm" className="sr-only" tabIndex={-1} aria-hidden="true" data-qa="voice-file" onChange={(event) => onFile(event.target.files)} />
      {message && (
        <p role="alert" data-qa="voice-error" className="text-caption text-danger">
          {message}
        </p>
      )}
    </div>
  )
}

/** The voice part: the Kurdish recording, and, with Arabic on, an optional Arabic one. */
export default function VoiceBlock({ voice, voiceAr, arabic, onVoice, onVoiceAr, error }: { voice: FormVoiceFile | null; voiceAr: FormVoiceFile | null; arabic: boolean; onVoice: Update; onVoiceAr: Update; error?: string }) {
  const { lang } = useSettings()
  const v = composerText[lang].voice
  return (
    <div className="flex flex-col gap-5">
      <VoiceSlot slot="ckb" title={arabic ? v.kurdish : undefined} value={voice} update={onVoice} error={error} />
      {arabic && <VoiceSlot slot="ar" title={v.arabic} hint={v.arabicHint} value={voiceAr} update={onVoiceAr} />}
    </div>
  )
}
