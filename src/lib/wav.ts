/*
 * The voice encoder: samples in, a WAV file out, written here so no package is needed. A recording made in the
 * browser, or an audio file the owner uploads (m4a, mp3, aac, ogg, webm, wav), ends as the same file: mono, 16 bits,
 * 22,050 samples a second, at most two minutes (about 2.6 MB a minute). Instagram plays WAV, Messenger takes any
 * audio file, and the server needs no converter. server/src/meta.ts (`wavInfo`) checks the same header.
 *
 * Pure functions: nothing here touches the page, so the same code is checked in Node (tests/wav.test.mjs).
 */

/** Samples a second in the file. */
export const WAV_RATE = 22_050
/** The longest recording, in seconds, and its size in samples; the server's limit (VOICE_SECONDS_MAX). */
export const WAV_SECONDS_MAX = 120
export const WAV_SAMPLES_MAX = WAV_RATE * WAV_SECONDS_MAX
/** The shortest: a tap on the microphone that caught nothing is not a message (the server's VOICE_SECONDS_MIN). */
export const WAV_SECONDS_MIN = 0.5

/** A recording ready to keep: the WAV file and its length in seconds. */
export interface PreparedVoice {
  blob: Blob
  seconds: number
}

/** Several channels as one: their average. */
export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0]
  if (!first) return new Float32Array(0)
  if (channels.length === 1) return first
  const mono = new Float32Array(first.length)
  for (const channel of channels) for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] as number) + (channel[i] ?? 0)
  const share = 1 / channels.length
  for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] as number) * share
  return mono
}

// ------------------------------------------------------------------ resampling

/** Zero crossings of the low-pass filter on each side (a wider one cuts more of what is above the new rate; slower). */
const HALF_WIDTH = 12
/** How finely a position between two input samples is told apart (1/512 of a sample: an error far below hearing). */
const PHASES = 512

interface Kernel {
  /** Input samples on each side of a position that the filter reaches. */
  reach: number
  taps: number
  /** `PHASES + 1` rows of `taps` weights, one for each fraction of a sample (each row adds up to 1). */
  table: Float32Array
  ratio: number
}

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x))
const blackman = (x: number) => 0.42 + 0.5 * Math.cos(Math.PI * x) + 0.08 * Math.cos(2 * Math.PI * x)

/** A windowed-sinc low-pass that stops at the lower of the two rates' halves, so nothing above the new rate folds into the voice. */
function kernel(from: number, to: number): Kernel {
  const ratio = from / to
  const cutoff = Math.min(1, to / from)
  const reach = Math.ceil(HALF_WIDTH / cutoff)
  const taps = reach * 2
  const table = new Float32Array((PHASES + 1) * taps)
  for (let phase = 0; phase <= PHASES; phase++) {
    const fraction = phase / PHASES
    let total = 0
    const row = phase * taps
    for (let k = 0; k < taps; k++) {
      // The input sample at (position − reach + 1 + k) lies at this distance from the position.
      const distance = k - reach + 1 - fraction
      const weight = Math.abs(distance) < reach ? cutoff * sinc(cutoff * distance) * blackman(distance / reach) : 0
      table[row + k] = weight
      total += weight
    }
    for (let k = 0; k < taps; k++) table[row + k] = (table[row + k] as number) / total
  }
  return { reach, taps, table, ratio }
}

/** Output samples `start` to `end` of the resampled signal. */
function resampleRange(input: Float32Array, output: Float32Array, start: number, end: number, { reach, taps, table, ratio }: Kernel) {
  const last = input.length - 1
  for (let n = start; n < end; n++) {
    const position = n * ratio
    let base = Math.floor(position)
    let phase = Math.round((position - base) * PHASES)
    if (phase === PHASES) {
      // Nearer the next sample than 1/1024 short of it: take that one.
      phase = 0
      base += 1
    }
    const first = base - reach + 1
    const row = phase * taps
    let sum = 0
    if (first >= 0 && first + taps - 1 <= last) {
      for (let k = 0; k < taps; k++) sum += (input[first + k] as number) * (table[row + k] as number)
    } else {
      // Near either end the signal is silence beyond it.
      for (let k = 0; k < taps; k++) {
        const at = first + k
        if (at >= 0 && at <= last) sum += (input[at] as number) * (table[row + k] as number)
      }
    }
    output[n] = sum
  }
}

/** Mono samples at `from` samples a second as samples at `to`. */
export function resample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input
  const output = new Float32Array(Math.floor((input.length * to) / from))
  resampleRange(input, output, 0, output.length, kernel(from, to))
  return output
}

/** Gives the page a moment to draw between slices of a long job. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** The same as `resample`, in slices of about 40 ms, so a spinner keeps turning while two minutes are converted. */
export async function resampleAsync(input: Float32Array, from: number, to: number): Promise<Float32Array> {
  if (from === to) return input
  const output = new Float32Array(Math.floor((input.length * to) / from))
  const plan = kernel(from, to)
  const slice = 48_000
  for (let start = 0; start < output.length; start += slice) {
    resampleRange(input, output, start, Math.min(output.length, start + slice), plan)
    if (start + slice < output.length) await breathe()
  }
  return output
}

// ------------------------------------------------------------------ the file

/** The WAV file of mono samples (−1 to 1): a 44-byte header, then 16-bit little-endian samples. */
export function encodeWav(samples: Float32Array, rate: number = WAV_RATE): Uint8Array<ArrayBuffer> {
  const bytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + bytes)
  const view = new DataView(buffer)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + bytes, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // plain PCM
  view.setUint16(22, 1, true) // one channel
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, bytes, true)
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i] as number))
    view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true)
  }
  return new Uint8Array(buffer)
}

/** How long samples at a rate last, in seconds. */
export const secondsOf = (samples: number, rate: number = WAV_RATE) => samples / rate

/**
 * What the owner recorded or uploaded, as the file to keep: mono (the average of the channels), at 22,050 samples
 * a second, cut at two minutes. `channels` are at `rate` samples a second.
 */
export async function wavOf(channels: readonly Float32Array[], rate: number): Promise<Uint8Array<ArrayBuffer>> {
  const mono = await resampleAsync(mixToMono(channels), rate, WAV_RATE)
  return encodeWav(mono.length > WAV_SAMPLES_MAX ? mono.subarray(0, WAV_SAMPLES_MAX) : mono)
}
