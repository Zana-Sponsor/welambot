/*
 * Pictures for private messages, made ready in the browser before they leave it: read from the file, drawn on
 * a white canvas (a transparent PNG would turn black as a JPEG), at most 1600 pixels on the longer side, and
 * saved as a JPEG small enough for Welambot's server (under 900 KB; its limit is 1 MB). JPEG is what Meta takes
 * everywhere, and a phone's photo of several megabytes becomes a few hundred kilobytes that send quickly.
 */

/** The largest file accepted from the device (a phone's photo); it is made much smaller before it is sent. */
export const IMAGE_FILE_MAX = 20 * 1024 * 1024
const MAX_SIDE = 1600
const TARGET_BYTES = 900_000

export interface PreparedImage {
  blob: Blob
  /** The same picture as a data: address, to show at once (and to keep, in the demo). */
  dataUrl: string
  width: number
  height: number
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('read'))
    reader.readAsDataURL(blob)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('type'))
    image.src = src
  })
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))

/**
 * The file as a JPEG ready to send. Throws Error('type') for anything this browser cannot read as a picture,
 * Error('size') for a file too large to take.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) throw new Error('type')
  if (file.size > IMAGE_FILE_MAX) throw new Error('size')
  let image: HTMLImageElement
  try {
    image = await loadImage(await readDataUrl(file))
  } catch {
    throw new Error('type')
  }
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('type')
  let side = MAX_SIDE
  let quality = 0.86
  // Smaller and plainer until it fits (a busy photo at 1600 pixels can take more than the server's limit).
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight))
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('type')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, width, height)
    const blob = await toJpeg(canvas, quality)
    if (!blob) throw new Error('type')
    if (blob.size <= TARGET_BYTES) return { blob, dataUrl: await readDataUrl(blob), width, height }
    quality = Math.max(0.6, quality - 0.08)
    side = Math.round(side * 0.85)
  }
  throw new Error('size')
}
