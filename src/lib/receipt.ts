import { BUBBLE, W_CUT, WORDMARK } from '../components/Logo'
import { ORDER_FIELDS } from '../data/orderForm'
import { answerOf, phoneShown, type ShopOrder } from '../data/shop'
import { messages, type Lang } from '../i18n'
import { shopText } from '../i18n/shop'

/*
 * An order's receipt as a bank's app shows one, drawn in the app with its own fonts and colours: for the buyer,
 * a picture Messenger shows in the conversation (their language); for the owner, an A5 PDF to print or to send
 * to a delivery company (the owner's language). Drawn on a canvas, so it is the same on every phone; the PDF
 * holds the page as one sharp picture. Part of the Orders screen's download.
 */

export type ReceiptKind = 'image' | 'pdf'

export interface ReceiptInput {
  order: ShopOrder
  /** The page's name, as its buyers know the shop. */
  pageName: string
  lang: Lang
  kind: ReceiptKind
}

/** The app's light colours (a receipt is paper: light in either theme). */
const C = {
  canvas: '#f5f8fc',
  surface: '#ffffff',
  subtle: '#f5f8fc',
  tint: '#edf4ff',
  line: '#e3e8ef',
  lineStrong: '#cdd5df',
  fg: '#101828',
  fg2: '#475467',
  fg3: '#5d677a',
  accent: '#005aee',
  accentText: '#0757d9',
  logo: '#0866ff',
  white: '#ffffff',
} as const

/** The app's font for each language (index.css): Kurdish and Arabic letters drawn to the middle. */
const FAMILY: Record<Lang, string> = { ckb: '"Rabar Sorani", "Rabar", sans-serif', ar: '"Rabar Arabic", "Rabar", sans-serif', en: '"Rabar", sans-serif' }
/** The app's type scale: size → line height. */
const LINE: Record<number, number> = { 12: 18, 14: 22, 16: 24, 18: 28, 20: 30, 24: 34 }
/** Drawn three times its size: sharp on any phone, and printed. */
const SCALE = 3
/** A picture for Messenger is a phone's width; the PDF an A5 page (148 × 210 mm) in points. */
const WIDTH: Record<ReceiptKind, number> = { image: 360, pdf: 420 }
const A5_HEIGHT = Math.round((420 * 210) / 148)

/** Numbers in Kurdish or Arabic digits, read as 0–9. */
const westernDigits = (text: string) => text.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))

/**
 * The price times the quantity, written as the price is ("35,000 دینار" × 2 → "70,000 دینار"); the price itself
 * for one; null when the price is not one clear number ("35,000 - 40,000") or there is none.
 */
export function totalOf(price: string, quantity: number | null): string | null {
  const text = westernDigits(price.trim())
  if (!text) return null
  const numbers = text.match(/\d{1,3}(?:[,٬]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g) ?? []
  const [only] = numbers
  if (numbers.length !== 1 || !only) return null
  const value = Number(only.replace(/[,٬]/g, ''))
  if (!Number.isFinite(value)) return null
  const times = quantity && quantity > 1 ? quantity : 1
  const total = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value * times)
  return text.replace(only, total)
}

/** The first letter that has a direction: Latin, or Arabic-script (Kurdish, Arabic). */
const STRONG = /([A-Za-z\u00c0-\u024f])|([\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff])/

/**
 * Which way a buyer's or an owner's words read, as the app shows them (dir="auto"): by their first letter, else as
 * the page. "2 کیلۆ" in an English receipt still reads right to left; "XL" in a Kurdish one left to right.
 */
function dirOf(text: string, rtl: boolean): 'ltr' | 'rtl' {
  const found = STRONG.exec(text)
  if (!found) return rtl ? 'rtl' : 'ltr'
  return found[1] ? 'ltr' : 'rtl'
}

interface Row {
  label: string
  value: string
  /** The value reads left to right (a phone number, a code). */
  ltr?: boolean
  /** A bigger value (the total). */
  strong?: boolean
}

class Painter {
  readonly ctx: CanvasRenderingContext2D
  readonly width: number
  readonly rtl: boolean
  readonly family: string
  /** Measuring only (the first pass finds the height). */
  readonly drawing: boolean
  private readonly metrics = new Map<number, { ascent: number; descent: number }>()

  constructor(ctx: CanvasRenderingContext2D, width: number, lang: Lang, drawing: boolean) {
    this.ctx = ctx
    this.width = width
    this.rtl = lang !== 'en'
    this.family = FAMILY[lang]
    this.drawing = drawing
  }

  font(size: number) {
    this.ctx.font = `400 ${size}px ${this.family}`
  }

  /** Where a line's letters sit in its line box, as CSS places them. */
  baseline(top: number, size: number): number {
    let found = this.metrics.get(size)
    if (!found) {
      this.font(size)
      const measured = this.ctx.measureText('Hgکیعپ')
      found = { ascent: measured.fontBoundingBoxAscent || size * 0.9, descent: measured.fontBoundingBoxDescent || size * 0.3 }
      this.metrics.set(size, found)
    }
    const line = LINE[size] ?? Math.round(size * 1.5)
    return top + (line - (found.ascent + found.descent)) / 2 + found.ascent
  }

  measure(text: string, size: number): number {
    this.font(size)
    return this.ctx.measureText(text).width
  }

  /** The x of the start (or end) side, `inset` in from the edge. */
  start(inset: number) {
    return this.rtl ? this.width - inset : inset
  }

  end(inset: number) {
    return this.rtl ? inset : this.width - inset
  }

  /**
   * One line of text: its line box's top, its side (start, end or centre), its colour; read in the page's direction,
   * or `dir` (a code, a phone number: always left to right; people's words: their own).
   */
  text(text: string, x: number, top: number, size: number, color: string, side: 'start' | 'end' | 'center', dir?: 'ltr' | 'rtl') {
    if (!this.drawing) return
    const { ctx } = this
    this.font(size)
    ctx.fillStyle = color
    ctx.direction = dir ?? (this.rtl ? 'rtl' : 'ltr')
    // The side, as left or right on the page.
    ctx.textAlign = side === 'center' ? 'center' : (side === 'start') === this.rtl ? 'right' : 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(text, x, this.baseline(top, size))
  }

  /** Words in lines no wider than `max` (a word longer than a line has a line of its own). */
  wrap(text: string, size: number, max: number): string[] {
    const lines: string[] = []
    for (const paragraph of text.split(/\n+/)) {
      let line = ''
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word
        if (line && this.measure(next, size) > max) {
          lines.push(line)
          line = word
        } else line = next
      }
      if (line) lines.push(line)
    }
    return lines.length ? lines : ['']
  }

  rect(x: number, y: number, w: number, h: number, radius: number, fill: string | null, stroke: string | null = null) {
    if (!this.drawing) return
    const { ctx } = this
    // By arcs (older Safari has no roundRect).
    const r = Math.min(radius, w / 2, h / 2)
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
    if (fill) {
      ctx.fillStyle = fill
      ctx.fill()
    }
    if (stroke) {
      ctx.strokeStyle = stroke
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }

  line(x1: number, x2: number, y: number, color: string, dashed = false) {
    if (!this.drawing) return
    const { ctx } = this
    ctx.save()
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.setLineDash(dashed ? [5, 5] : [])
    ctx.beginPath()
    ctx.moveTo(x1, y + 0.5)
    ctx.lineTo(x2, y + 0.5)
    ctx.stroke()
    ctx.restore()
  }

  /** The app's tick (the check icon's path) in a round mark; for an order turned down or cancelled, a grey cross. */
  mark(cx: number, cy: number, radius: number, cancelled: boolean) {
    if (!this.drawing) return
    const { ctx } = this
    ctx.beginPath()
    ctx.arc(cx, cy, radius, 0, Math.PI * 2)
    ctx.fillStyle = cancelled ? C.subtle : C.tint
    ctx.fill()
    if (cancelled) {
      ctx.strokeStyle = C.line
      ctx.lineWidth = 1
      ctx.stroke()
    }
    ctx.save()
    const unit = (radius * (cancelled ? 0.9 : 1.05)) / 24
    ctx.translate(cx - 12 * unit, cy - 12 * unit)
    ctx.scale(unit, unit)
    ctx.strokeStyle = cancelled ? C.fg3 : C.accent
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(new Path2D(cancelled ? 'M18 6 6 18M6 6l12 12' : 'M20 6 9 17l-5-5'))
    ctx.restore()
  }

  /** The Welambot logo (mark and name), `height` tall, from its left edge. */
  logo(left: number, top: number, height: number, color: string, background: string, wordmark = true) {
    if (!this.drawing) return
    const { ctx } = this
    ctx.save()
    ctx.translate(left, top)
    ctx.scale(height / 300, height / 300)
    // The mark: the speech bubble, with the W cut through it in the background's colour.
    ctx.save()
    ctx.scale(0.39062, 0.39062)
    ctx.translate(-128, -128)
    ctx.fillStyle = color
    ctx.fill(new Path2D(BUBBLE))
    const circle = new Path2D()
    circle.arc(512, 512, 384, 0, Math.PI * 2)
    ctx.clip(circle)
    ctx.strokeStyle = background
    ctx.lineWidth = 60
    ctx.lineJoin = 'miter'
    ctx.miterLimit = 10
    ctx.stroke(new Path2D(W_CUT))
    ctx.restore()
    if (wordmark) {
      ctx.translate(371.25, 206.06)
      ctx.fillStyle = color
      ctx.fill(new Path2D(WORDMARK))
    }
    ctx.restore()
  }

  /** A ticket's tear line: dashes across, a half-circle notch at each edge of the card. */
  tear(cardLeft: number, cardRight: number, y: number, background: string) {
    if (!this.drawing) return
    const { ctx } = this
    this.line(cardLeft + 16, cardRight - 16, y, C.lineStrong, true)
    for (const x of [cardLeft, cardRight]) {
      ctx.beginPath()
      ctx.arc(x, y, 9, 0, Math.PI * 2)
      ctx.fillStyle = background
      ctx.fill()
      ctx.beginPath()
      if (x === cardLeft) ctx.arc(x, y, 9, -Math.PI / 2, Math.PI / 2)
      else ctx.arc(x, y, 9, Math.PI / 2, (Math.PI * 3) / 2)
      ctx.strokeStyle = C.line
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }

  /**
   * Label and value rows, as a bank's receipt: the label at the start, the value at the end; a value too long
   * for its side wraps there. Returns the height used.
   */
  rows(rows: readonly Row[], left: number, right: number, top: number, gap = 12): number {
    let y = top
    const width = right - left
    rows.forEach((row, index) => {
      const size = row.strong ? 18 : 14
      const valueLine = LINE[size] ?? 22
      const labelWidth = this.measure(row.label, 14)
      const room = width - labelWidth - 24
      const oneLine = row.ltr || this.measure(row.value, size) <= room
      const dir = row.ltr ? 'ltr' : dirOf(row.value, this.rtl)
      if (oneLine) {
        // Label at the start, value at the end, on one line.
        this.text(row.label, this.rtl ? right : left, y + (valueLine - 22) / 2, 14, row.strong ? C.fg : C.fg3, 'start')
        this.text(row.value, this.rtl ? left : right, y, size, row.strong ? C.accentText : C.fg, 'end', dir)
        y += valueLine
      } else {
        // Too long for its side (an address): the label, then the value across the width, from its own start
        // (a Kurdish address in an English receipt lines up on the right, with the other values).
        this.text(row.label, this.rtl ? right : left, y, 14, C.fg3, 'start')
        y += 22 + 2
        const own = (dir === 'rtl') === this.rtl ? 'start' : 'end'
        for (const line of this.wrap(row.value, size, width)) {
          this.text(line, dir === 'rtl' ? right : left, y, size, row.strong ? C.accentText : C.fg, own, dir)
          y += valueLine
        }
      }
      if (index < rows.length - 1) y += gap
    })
    return y - top
  }
}

/** Answers that say how it is delivered (when, and the buyer's notes): with the address, for the delivery company. */
const DELIVERY_FIELDS = new Set<string>(['date', 'notes'])

/** The order's details as rows: what was ordered, the answers to the form, the price; then where it goes. */
function sections(order: ShopOrder, lang: Lang) {
  const w = shopText[lang]
  const answer = (field: (typeof ORDER_FIELDS)[number]): Row | null => {
    const value = order.steps.includes(field) ? answerOf(order, field) : null
    return value ? { label: w.fields[field], value: field === 'quantity' ? String(order.quantity) : value } : null
  }
  const what: Row[] = [{ label: w.product, value: order.product }]
  for (const field of ORDER_FIELDS) {
    const row = DELIVERY_FIELDS.has(field) ? null : answer(field)
    if (row) what.push(row)
  }
  if (order.price) what.push({ label: w.price, value: order.price })
  const total = order.price ? totalOf(order.price, order.quantity) : null
  const where: Row[] = []
  if (order.buyerName) where.push({ label: w.buyer, value: order.buyerName })
  if (order.phone) where.push({ label: w.fields.phone, value: phoneShown(order.phone), ltr: true })
  if (order.city) where.push({ label: w.fields.city, value: order.city })
  if (order.address) where.push({ label: w.fields.address, value: order.address })
  for (const field of ORDER_FIELDS) {
    const row = DELIVERY_FIELDS.has(field) ? answer(field) : null
    if (row) where.push(row)
  }
  return { what, total: total ? ({ label: w.doc.total, value: total, strong: true } satisfies Row) : null, where }
}

/** The day and time, as the receipt's language writes them. */
function when(date: Date, lang: Lang): string {
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return `${messages[lang].formatDate(date)} · ${time}`
}

/** The buyer's picture: the shop, the approval, the code; the order; where it goes; thanks. */
function paintImage(p: Painter, input: ReceiptInput): number {
  const { order, lang } = input
  const w = shopText[lang]
  const W = p.width
  const outer = 16
  const cardLeft = outer
  const cardRight = W - outer
  const left = cardLeft + 20
  const right = cardRight - 20
  const { what, total, where } = sections(order, lang)
  let y = outer
  const cardTop = y
  y += 20
  // The shop: its initial in a round mark, its name, "order receipt"; Welambot's logo on the other side.
  const initial = [...input.pageName.trim()][0] ?? 'W'
  const markX = p.rtl ? right - 40 : left
  if (p.drawing) {
    p.ctx.beginPath()
    p.ctx.arc(markX + 20, y + 20, 20, 0, Math.PI * 2)
    p.ctx.fillStyle = C.tint
    p.ctx.fill()
  }
  p.text(initial, markX + 20, y + 9, 16, C.accentText, 'center')
  const nameEdge = p.rtl ? right - 52 : left + 52
  const logoHeight = 14
  const logoWidth = (logoHeight * 1468.4) / 300
  const nameRoom = right - left - 52 - logoWidth - 16
  const name = p.wrap(input.pageName, 16, nameRoom)[0] ?? ''
  p.text(name, nameEdge, y - 2, 16, C.fg, 'start', dirOf(name, p.rtl))
  p.text(w.doc.title, nameEdge, y + 22, 12, C.fg3, 'start')
  p.logo(p.rtl ? left : right - logoWidth, y + 13, logoHeight, C.logo, C.surface)
  y += 40 + 20
  const firstLine = y
  y += 24
  // The approval: the tick, the words, the code, when.
  p.mark(W / 2, y + 26, 26, order.status === 'cancelled' || order.status === 'rejected')
  y += 52 + 14
  const headline = order.status === 'approved' ? w.doc.approved : w.statuses[order.status]
  for (const line of p.wrap(headline, 20, right - left)) {
    p.text(line, W / 2, y, 20, C.fg, 'center')
    y += 30
  }
  y += 10
  const codeText = `${w.code}: `
  const codeWidth = p.measure(codeText, 14) + p.measure(order.code, 16) + 32
  p.rect(W / 2 - codeWidth / 2, y, codeWidth, 34, 17, C.subtle, C.line)
  // The words, then the code beside them (in the reading order of the language).
  const wordsWidth = p.measure(codeText, 14)
  const rowStart = W / 2 + (p.rtl ? codeWidth / 2 - 16 : -codeWidth / 2 + 16)
  p.text(codeText, rowStart, y + 6, 14, C.fg3, 'start')
  // The code after the words: to their left in Kurdish and Arabic (its right edge there), to their right in English.
  p.text(order.code, p.rtl ? rowStart - wordsWidth : rowStart + wordsWidth, y + 5, 16, C.fg, 'start', 'ltr')
  y += 34 + 10
  p.text(when(new Date(order.placedAt ?? order.createdAt), lang), W / 2, y, 12, C.fg3, 'center')
  y += 18 + 22
  const tears: number[] = [y]
  y += 22
  // The order.
  p.text(w.doc.order, p.start(left), y, 12, C.fg3, 'start')
  y += 18 + 10
  y += p.rows(what, left, right, y)
  if (total) {
    y += 14
    p.line(left, right, y, C.line)
    y += 14
    y += p.rows([total], left, right, y)
  }
  y += 22
  tears.push(y)
  y += 22
  // Where it goes.
  if (where.length) {
    p.text(w.doc.delivery, p.start(left), y, 12, C.fg3, 'start')
    y += 18 + 10
    y += p.rows(where, left, right, y)
    y += 22
    tears.push(y)
    y += 22
  }
  // Thanks, and who made the receipt.
  p.text(w.doc.thanks, W / 2, y, 14, C.fg2, 'center')
  y += 22 + 6
  p.text(w.doc.madeWith, W / 2, y, 12, C.fg3, 'center')
  y += 18 + 20
  const cardBottom = y
  if (p.drawing) {
    // The card goes under what was drawn: drawn last, behind (destination-over).
    const { ctx } = p
    ctx.save()
    ctx.globalCompositeOperation = 'destination-over'
    p.rect(cardLeft, cardTop, cardRight - cardLeft, cardBottom - cardTop, 16, C.surface, null)
    ctx.restore()
    p.line(left, right, firstLine, C.line)
    // The card's edge on top, then the tears through it.
    p.rect(cardLeft + 0.5, cardTop + 0.5, cardRight - cardLeft - 1, cardBottom - cardTop - 1, 16, null, C.line)
    for (const at of tears) p.tear(cardLeft, cardRight, at, C.canvas)
  }
  return cardBottom + outer
}

/** The owner's page: Welambot's band, the code, when and the status; the order and the delivery in boxes. */
function paintPage(p: Painter, input: ReceiptInput, pageHeight: number): number {
  const { order, lang } = input
  const w = shopText[lang]
  const W = p.width
  const pad = 28
  const left = pad
  const right = W - pad
  const { what, total, where } = sections(order, lang)
  // The band: the title and the shop on the start side, the logo on the other.
  const band = 84
  if (p.drawing) p.rect(0, 0, W, band, 0, C.accent)
  p.text(w.doc.title, p.start(left), 18, 20, C.white, 'start')
  const shop = p.wrap(input.pageName, 14, right - left - 140)[0] ?? ''
  p.text(shop, p.start(left), 48, 14, C.white, 'start', dirOf(shop, p.rtl))
  const logoHeight = 22
  const logoWidth = (logoHeight * 1468.4) / 300
  p.logo(p.rtl ? left : right - logoWidth, (band - logoHeight) / 2, logoHeight, C.white, C.accent)
  let y = band + 24
  // The summary, as a bank's: the code large, its status beside it, when it was ordered under it.
  const summaryTop = y
  const inner = 16
  const summaryHeight = inner + 18 + 2 + 34 + 4 + 18 + inner
  p.rect(left, y, right - left, summaryHeight, 12, C.subtle, C.line)
  p.text(w.code, p.start(left + inner), y + inner, 12, C.fg3, 'start')
  p.text(order.code, p.start(left + inner), y + inner + 18 + 2, 24, C.fg, 'start', 'ltr')
  p.text(when(new Date(order.placedAt ?? order.createdAt), lang), p.start(left + inner), y + inner + 18 + 2 + 34 + 4, 12, C.fg3, 'start')
  const status = w.statuses[order.status]
  const pillWidth = p.measure(status, 12) + 24
  const pillTop = summaryTop + (summaryHeight - 28) / 2
  const pillLeft = p.rtl ? left + inner : right - inner - pillWidth
  p.rect(pillLeft, pillTop, pillWidth, 28, 14, C.tint)
  p.text(status, pillLeft + pillWidth / 2, pillTop + 5, 12, C.accentText, 'center')
  y += summaryHeight + 16
  // A box with a title and its rows.
  const box = (title: string, rows: readonly Row[], extra: Row | null) => {
    const top = y
    const inner = 16
    let at = top + inner
    p.text(title, p.start(left + inner), at, 14, C.fg, 'start')
    at += 22 + 12
    at += p.rows(rows, left + inner, right - inner, at)
    if (extra) {
      at += 14
      p.line(left + inner, right - inner, at, C.line)
      at += 14
      at += p.rows([extra], left + inner, right - inner, at)
    }
    at += inner
    if (p.drawing) {
      const { ctx } = p
      ctx.save()
      ctx.globalCompositeOperation = 'destination-over'
      p.rect(left, top, right - left, at - top, 12, C.surface)
      ctx.restore()
      p.rect(left + 0.5, top + 0.5, right - left - 1, at - top - 1, 12, null, C.line)
    }
    y = at + 16
  }
  box(w.doc.order, what, total)
  if (where.length) box(w.doc.delivery, where, null)
  // The foot of the page: thanks, and who made the receipt (Welambot's address on the other side).
  const footTop = Math.max(y + 8, pageHeight - 76)
  p.line(left, right, footTop, C.line)
  p.text(w.doc.thanks, p.start(left), footTop + 14, 14, C.fg2, 'start')
  p.text(w.doc.madeWith, p.start(left), footTop + 40, 12, C.fg3, 'start')
  p.text('welambot.com', p.end(left), footTop + 40, 12, C.accentText, 'end', 'ltr')
  return footTop + 76
}

/** Waits for the receipt's language's fonts (Kurdish or Arabic letters, and Latin ones for codes and numbers). */
async function fontsReady(lang: Lang) {
  if (!document.fonts?.load) return
  await Promise.all([document.fonts.load(`400 16px ${FAMILY[lang]}`, 'کوردی عربي'), document.fonts.load(`400 16px ${FAMILY[lang]}`, 'ABC xyz 0123')]).catch(() => undefined)
}

/** The receipt on a canvas, three times its size. */
export async function drawReceipt(input: ReceiptInput): Promise<HTMLCanvasElement> {
  await fontsReady(input.lang)
  const width = WIDTH[input.kind]
  // First its height, then the drawing.
  const scratch = document.createElement('canvas').getContext('2d')
  if (!scratch) throw new Error('no canvas')
  const measured = input.kind === 'image' ? paintImage(new Painter(scratch, width, input.lang, false), input) : paintPage(new Painter(scratch, width, input.lang, false), input, A5_HEIGHT)
  const height = input.kind === 'pdf' ? Math.max(A5_HEIGHT, Math.ceil(measured)) : Math.ceil(measured)
  // A picture for Messenger stays within what the server takes (6000 px tall): an order with very long answers is
  // drawn a little smaller instead.
  const scale = input.kind === 'image' ? Math.min(SCALE, 5990 / height) : SCALE
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(width * scale)
  canvas.height = Math.floor(height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')
  ctx.scale(scale, scale)
  const painter = new Painter(ctx, width, input.lang, true)
  if (input.kind === 'image') paintImage(painter, input)
  else paintPage(painter, input, height)
  // The background last, under everything (a JPEG has no transparency).
  ctx.save()
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = input.kind === 'image' ? C.canvas : C.surface
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
  return canvas
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no picture'))), type, quality))

/** The buyer's picture, as Messenger takes it (PNG). */
export async function receiptImage(input: Omit<ReceiptInput, 'kind'>): Promise<Blob> {
  return toBlob(await drawReceipt({ ...input, kind: 'image' }), 'image/png')
}

/** The owner's PDF: one A5 page (longer if the order needs it) holding the receipt as a sharp picture. */
export async function receiptPdf(input: Omit<ReceiptInput, 'kind'>): Promise<Blob> {
  const canvas = await drawReceipt({ ...input, kind: 'pdf' })
  const jpeg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.92)).arrayBuffer())
  const pageWidth = 419.53
  const pageHeight = Math.round(((pageWidth * canvas.height) / canvas.width) * 100) / 100
  return pdfOf(jpeg, canvas.width, canvas.height, pageWidth, pageHeight, `Welambot ${input.order.code}`)
}

/** A one-page PDF showing a JPEG over the whole page. */
export function pdfOf(jpeg: Uint8Array, pixelWidth: number, pixelHeight: number, pageWidth: number, pageHeight: number, title: string): Blob {
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const push = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk
    parts.push(bytes)
    length += bytes.length
  }
  const object = (number: number, body: string) => {
    offsets[number] = length
    push(`${number} 0 obj\n${body}\nendobj\n`)
  }
  push('%PDF-1.4\n')
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`)
  offsets[4] = length
  push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`)
  push(jpeg)
  push('\nendstream\nendobj\n')
  const content = `q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Im0 Do\nQ\n`
  object(5, `<< /Length ${content.length} >>\nstream\n${content}endstream`)
  object(6, `<< /Title (${title.replace(/[()\\]/g, '')}) /Producer (Welambot) /Creator (Welambot) >>`)
  const table = length
  const entries = [1, 2, 3, 4, 5, 6].map((number) => `${String(offsets[number]).padStart(10, '0')} 00000 n \n`).join('')
  push(`xref\n0 7\n0000000000 65535 f \n${entries}trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${table}\n%%EOF\n`)
  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}
