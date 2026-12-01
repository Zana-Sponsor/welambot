import { secondsOf, WAV_RATE, WAV_SECONDS_MAX, WAV_SECONDS_MIN, wavOf, type PreparedVoice } from './wav'

/*
 * Voice for a private message, in the browser: recording with the microphone (Web Audio: an AudioWorklet, a
 * ScriptProcessor where that is missing) and reading an audio file the owner uploads (decodeAudioData). Both end
 * as the same WAV file (lib/wav.ts). This is a download of its own: it loads when a voice block opens.
 */

/** Why a recording or a file could not be made. */
export type VoiceProblem =
  /** This browser (or this connection) cannot record: the owner uploads a file instead. */
  | 'unsupported'
  /** The microphone was refused: the owner must allow it for this site. */
  | 'blocked'
  | 'nomic'
  /** Another app has the microphone. */
  | 'busy'
  | 'failed'
  /** Under half a second. */
  | 'short'
  /** A file this browser cannot read as sound. */
  | 'type'
  /** A file over 10 MB. */
  | 'size'
  /** Over two minutes. */
  | 'long'

export class VoiceError extends Error {
  readonly problem: VoiceProblem
  constructor(problem: VoiceProblem) {
    super(problem)
    this.problem = problem
  }
}

/** The largest audio file taken (before it is made a WAV), in bytes. */
export const FILE_BYTES_MAX = 10 * 1024 * 1024

const audioContext = (): typeof AudioContext | null => window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ?? null

/** Whether this browser can record: a microphone API, Web Audio, and a secure page (the browser allows the microphone on no other). */
export const canRecord = (): boolean => window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia) && audioContext() !== null

function problemOf(error: unknown): VoiceProblem {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'blocked'
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'nomic'
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy'
  return 'failed'
}

const wavFile = (bytes: Uint8Array<ArrayBuffer>): PreparedVoice => ({ blob: new Blob([bytes], { type: 'audio/wav' }), seconds: secondsOf((bytes.length - 44) / 2, WAV_RATE) })

// ------------------------------------------------------------------ recording

export interface RecorderHooks {
  /** The microphone's loudness, 0 to 1, as each block of sound arrives (about 20 times a second). */
  level: (level: number) => void
  /** Seconds recorded so far. */
  time: (seconds: number) => void
  /** The two minutes are used: the page ends the recording. */
  limit: () => void
  /** The microphone went away (unplugged, taken by a call): what was caught can still be kept. */
  lost: () => void
}

export interface Recorder {
  /** Ends the recording and returns the file; throws VoiceError('short') when it caught under half a second. */
  stop: () => Promise<PreparedVoice>
  /** Ends it and drops everything. */
  cancel: () => void
}

/**
 * Starts recording. Called straight from a tap, so the browser lets the sound start (Safari wants that). Throws
 * VoiceError when the microphone cannot be had.
 */
export async function startRecording(hooks: RecorderHooks): Promise<Recorder> {
  const Context = audioContext()
  if (!Context || !navigator.mediaDevices?.getUserMedia) throw new VoiceError('unsupported')
  let context: AudioContext
  try {
    context = new Context()
    void context.resume().catch(() => undefined)
  } catch {
    throw new VoiceError('failed')
  }
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch (error) {
    void context.close().catch(() => undefined)
    throw new VoiceError(problemOf(error))
  }

  const rate = context.sampleRate
  const limit = Math.floor(rate * WAV_SECONDS_MAX)
  const chunks: Float32Array[] = []
  let samples = 0
  let running = true
  let limited = false
  const take = (block: Float32Array) => {
    if (!running) return
    const part = block.length > limit - samples ? block.subarray(0, limit - samples) : block
    chunks.push(part)
    samples += part.length
    let peak = 0
    for (let i = 0; i < part.length; i++) peak = Math.max(peak, Math.abs(part[i] as number))
    // A gentle curve, so quiet speech still moves the meter.
    hooks.level(Math.min(1, Math.sqrt(peak)))
    hooks.time(samples / rate)
    if (samples >= limit && !limited) {
      limited = true
      hooks.limit()
    }
  }

  const source = context.createMediaStreamSource(stream)
  // Muted: something has to lead to the speakers for the graph to run, and the owner must not hear themselves.
  const mute = context.createGain()
  mute.gain.value = 0
  mute.connect(context.destination)
  let worklet: AudioNode | null = null
  if (context.audioWorklet) {
    try {
      await context.audioWorklet.addModule('/recorder-worklet.js')
      const node = new AudioWorkletNode(context, 'welambot-recorder', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' })
      node.port.onmessage = (event: MessageEvent<Float32Array>) => take(event.data)
      worklet = node
    } catch {
      // The worklet file did not load: the older way below does the same.
    }
  }
  const tap: AudioNode =
    worklet ??
    (() => {
      const processor = context.createScriptProcessor(4096, 1, 1)
      processor.onaudioprocess = (event) => take(event.inputBuffer.getChannelData(0).slice())
      return processor
    })()
  source.connect(tap)
  tap.connect(mute)

  const release = () => {
    running = false
    try {
      source.disconnect()
      tap.disconnect()
      mute.disconnect()
    } catch {
      // Already apart.
    }
    for (const track of stream.getTracks()) track.stop()
    void context.close().catch(() => undefined)
  }
  stream.getAudioTracks()[0]?.addEventListener('ended', () => {
    if (running) hooks.lost()
  })

  return {
    async stop() {
      release()
      if (samples / rate < WAV_SECONDS_MIN) throw new VoiceError('short')
      const sound = new Float32Array(samples)
      let at = 0
      for (const chunk of chunks) {
        sound.set(chunk, at)
        at += chunk.length
      }
      chunks.length = 0
      return wavFile(await wavOf([sound], rate))
    },
    cancel() {
      release()
      chunks.length = 0
    },
  }
}

// ------------------------------------------------------------------ an uploaded file

/** The length the browser reads from a file's header (without decoding it), or null when it cannot say. */
function probeSeconds(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const audio = new Audio()
    const url = URL.createObjectURL(file)
    const done = (value: number | null) => {
      window.clearTimeout(timer)
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
      resolve(value)
    }
    const timer = window.setTimeout(() => done(null), 4000)
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : null)
    audio.onerror = () => done(null)
    audio.src = url
  })
}

/**
 * An audio file (m4a, mp3, aac, wav, ogg, webm; up to 10 MB) as the WAV to keep. Throws VoiceError: 'size', 'type'
 * (not sound this browser can read), 'long' (over two minutes), 'short', 'unsupported'.
 */
export async function prepareFile(file: File): Promise<PreparedVoice> {
  const Context = audioContext()
  if (!Context) throw new VoiceError('unsupported')
  if (file.size > FILE_BYTES_MAX) throw new VoiceError('size')
  // A long file is turned away before it is decoded (ten minutes of sound is hundreds of megabytes in memory).
  const known = await probeSeconds(file)
  if (known !== null && known > WAV_SECONDS_MAX + 1) throw new VoiceError('long')
  const context = new Context()
  try {
    let sound: AudioBuffer
    try {
      sound = await context.decodeAudioData(await file.arrayBuffer())
    } catch {
      throw new VoiceError('type')
    }
    if (sound.duration > WAV_SECONDS_MAX + 1) throw new VoiceError('long')
    if (sound.duration < WAV_SECONDS_MIN) throw new VoiceError('short')
    const channels = Array.from({ length: sound.numberOfChannels }, (_, index) => sound.getChannelData(index))
    return wavFile(await wavOf(channels, sound.sampleRate))
  } finally {
    void context.close().catch(() => undefined)
  }
}
