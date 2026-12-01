import { randomBytes } from 'node:crypto'

/*
 * Files the tests upload: the first bytes of a real JPEG and PNG (what imageInfo reads), a WAV recording of any
 * length (silence), and a small PDF. Nothing here is a complete picture: the API only reads headers.
 */

/** A JPEG's first bytes: SOI, a JFIF header, the frame with its size, then `extra` bytes of "data". */
export function jpeg(width: number, height: number, extra = 64): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])
  const frame = Buffer.alloc(19)
  frame.set([0xff, 0xc0], 0)
  frame.writeUInt16BE(17, 2)
  frame[4] = 8
  frame.writeUInt16BE(height, 5)
  frame.writeUInt16BE(width, 7)
  frame.set([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], 9)
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, frame, randomBytes(extra), Buffer.from([0xff, 0xd9])])
}

/** A PNG's first bytes: the signature and its IHDR chunk. */
export function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(45)
  bytes.writeUInt32BE(0x89504e47, 0)
  bytes.writeUInt32BE(0x0d0a1a0a, 4)
  bytes.writeUInt32BE(13, 8)
  bytes.write('IHDR', 12, 'latin1')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  bytes.set([8, 2, 0, 0, 0], 24)
  return bytes
}

export interface WavOptions {
  /** Samples per second (the app records at 22,050). */
  rate?: number
  channels?: number
  bits?: number
  /** A format other than PCM (1). */
  format?: number
  /** Bytes of sound, instead of the length asked for (an odd count, a file cut short). */
  dataBytes?: number
}

/** A WAV recording of silence: `seconds` long, mono, 16-bit, 22,050 Hz unless asked otherwise. */
export function wav(seconds: number, options: WavOptions = {}): Buffer {
  const { rate = 22_050, channels = 1, bits = 16, format = 1 } = options
  const blockAlign = (channels * bits) / 8
  const data = options.dataBytes ?? Math.round(seconds * rate) * blockAlign
  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'latin1')
  header.writeUInt32LE(36 + data, 4)
  header.write('WAVE', 8, 'latin1')
  header.write('fmt ', 12, 'latin1')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(format, 20)
  header.writeUInt16LE(channels, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * blockAlign, 28)
  header.writeUInt16LE(blockAlign, 32)
  header.writeUInt16LE(bits, 34)
  header.write('data', 36, 'latin1')
  header.writeUInt32LE(data, 40)
  return Buffer.concat([header, Buffer.alloc(data)])
}

/** A small PDF (a page with a line of text): the first bytes and the end marker are what the API checks. */
export function pdf(extra = 0): Buffer {
  const body = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n'
  return Buffer.concat([Buffer.from(body, 'latin1'), Buffer.alloc(extra, 0x20), Buffer.from('trailer<</Root 1 0 R>>\n%%EOF\n', 'latin1')])
}
