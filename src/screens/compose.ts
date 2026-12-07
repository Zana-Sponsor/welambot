import type { ReplyBlock, Template, TemplateImage, TemplateVoice } from '../data/store'

/*
 * What the "Message to the buyer" composer is made of and the rules it follows, as plain functions: the form's
 * shapes, the five ready layouts, what a layout would take away, the checks before saving, what is kept, and what
 * the buyer gets (the preview). The preview follows server/src/sequence.ts line by line; a QA group compares the
 * two. No page code here, so the same file runs in Node (tests/qa.mjs).
 */

// ------------------------------------------------------------------ limits (the server's: server/src/types.ts)

export const IMAGES_MAX = 5
/** A headline (the pictures' card title). */
export const HEADLINE_MAX = 80
/** A button's words (Meta's quick reply title). */
export const BUTTON_MAX = 20
/** Instagram's limit for a message, in bytes (UTF-8). */
export const MESSAGE_BYTES = 1000
export const messageBytes = (text: string) => new TextEncoder().encode(text.trim()).length

// ------------------------------------------------------------------ the form's shapes

/** A picture in the form: kept (it has its id), or still being made ready and sent (`uploading`). */
export interface FormImage extends TemplateImage {
  key: string
  uploading: boolean
}

/** A recording in the form: kept (it has its id), or on its way. `local` is the file just made, which plays at once. */
export interface FormVoiceFile {
  id: string
  url: string
  seconds: number
  local: string | null
  uploading: boolean
}

/** Everything the composer edits; what a block holds stays while the block is out (an undo or adding it again brings it back). */
export interface ComposerState {
  blocks: ReplyBlock[]
  text: string
  textAr: string
  headline: string
  moreButton: string
  voice: FormVoiceFile | null
  voiceAr: FormVoiceFile | null
  images: FormImage[]
}

/** A key for a picture in the form that has no id yet (it is still being made ready and sent). */
export const imageKey = (() => {
  let count = 0
  return () => `new-${(count += 1)}`
})()

export const formImage = (image: TemplateImage): FormImage => ({ ...image, key: image.id, uploading: false })
export const formVoice = (file: { id: string; url: string }, seconds: number): FormVoiceFile => ({ id: file.id, url: file.url, seconds, local: null, uploading: false })

export function composerOf(template: Template | undefined): ComposerState {
  const voice = template?.voice
  const seconds = voice?.seconds ?? 1
  return {
    blocks: template?.dm ? [...template.blocks] : [],
    text: template?.dmText ?? '',
    textAr: template?.dmTextAr ?? '',
    headline: template?.headline ?? '',
    moreButton: template?.moreButton ?? '',
    voice: voice ? formVoice(voice.media, seconds) : null,
    voiceAr: voice?.mediaAr ? formVoice(voice.mediaAr, seconds) : null,
    images: (template?.images ?? []).map(formImage),
  }
}

// ------------------------------------------------------------------ ready layouts

export type PresetId = 'text' | 'textVoice' | 'voice' | 'voicePictures' | 'textPictures'

export const PRESET_IDS: readonly PresetId[] = ['text', 'textVoice', 'voice', 'voicePictures', 'textPictures']

export const PRESETS: Readonly<Record<PresetId, readonly ReplyBlock[]>> = {
  text: ['text'],
  textVoice: ['text', 'voice'],
  voice: ['voice'],
  voicePictures: ['voice', 'images'],
  textPictures: ['text', 'images'],
}

/** The layout the blocks are exactly, if they are one. */
export const presetOf = (blocks: readonly ReplyBlock[]): PresetId | null => PRESET_IDS.find((id) => PRESETS[id].length === blocks.length && PRESETS[id].every((block, index) => block === blocks[index])) ?? null

/** What a block holds, so taking it away would lose something. */
export function isFilled(block: ReplyBlock, state: ComposerState): boolean {
  switch (block) {
    case 'text':
      return Boolean(state.text.trim() || state.textAr.trim())
    case 'voice':
      return Boolean(state.voice || state.voiceAr)
    case 'images':
      return state.images.length > 0
  }
}

/** The blocks with something in them that a layout leaves out. */
export const lostBy = (state: ComposerState, next: readonly ReplyBlock[]): ReplyBlock[] => state.blocks.filter((block) => !next.includes(block) && isFilled(block, state))

/** The layout's blocks, in its order, then the ones the owner keeps that it does not name (they follow, so nothing is lost silently). */
export const applyPreset = (state: ComposerState, id: PresetId): ComposerState => ({ ...state, blocks: [...PRESETS[id]] })

// ------------------------------------------------------------------ texts the app writes (the buyer's language: Kurdish)

/** server/src/answers.ts APP_TEXTS.ckb: what the buyer reads where the owner wrote nothing. A QA group compares them. */
export const BUYER = {
  imagesButton: 'وێنەکان ببینە',
  cardTitle: 'سڵاو 👋 وێنەکانمان بۆت ئامادەن',
  voiceLine: 'پەیامێکی دەنگیمان بۆ ناردیت 🎙️',
  listen: 'گوێ بگرە',
  readMore: 'زیاتر بخوێنەوە',
} as const

// ------------------------------------------------------------------ the card's words

/** Cuts a text to `max` characters, with "…" when it was longer. */
export function cut(text: string, max: number): string {
  const letters = [...text]
  return letters.length <= max ? text : `${letters.slice(0, max - 1).join('').trimEnd()}…`
}

/** The text's first line, as a headline (at most 80 characters). */
export function firstLine(text: string, max = HEADLINE_MAX): string {
  return cut(text.split(/\r?\n/).find((part) => part.trim())?.trim() ?? '', max)
}

// ------------------------------------------------------------------ the buyer's side (the preview)

export type Platform = 'facebook' | 'instagram'

export type PreviewItem =
  | { kind: 'text'; text: string }
  | { kind: 'voice'; seconds: number }
  | { kind: 'album'; images: string[] }
  | { kind: 'card'; title: string; subtitle: string; image: string | null; buttons: string[] }

/** One message the buyer gets, and the quick replies under it. */
export interface PreviewBubble {
  item: PreviewItem
  replies: string[]
}

export interface PreviewInput {
  platform: Platform
  /** The blocks with something to send (the server leaves out an empty one). */
  blocks: readonly ReplyBlock[]
  text: string
  headline: string
  moreButton: string
  /** Seconds of the recording, or null when there is none. */
  voice: number | null
  images: readonly string[]
}

export interface Preview {
  first: PreviewBubble
  /** The words of the button that brings the rest (null: nothing follows, so no button). */
  tap: string | null
  /** The block the button leads to, for its ready words. */
  next: ReplyBlock | null
  after: PreviewBubble[]
}

/** A sequence is at most this many messages: the text, the voice note and the pictures (server SEQUENCE_MAX). */
const SEQUENCE_MAX = 3

const title = (text: string) => cut(text.trim(), BUTTON_MAX)

/** The continue button's ready words, fitting what comes next. */
export const continueWords = (next: ReplyBlock | undefined): string => (next === 'voice' ? BUYER.listen : next === 'images' ? BUYER.imagesButton : BUYER.readMore)

/** The blocks that have something to send now: a text with words, a recording, pictures. */
export function sendable(state: ComposerState): ReplyBlock[] {
  return state.blocks.filter((block) => (block === 'text' ? Boolean(state.text.trim()) : block === 'voice' ? Boolean(state.voice) : state.images.length > 0))
}

export function previewInput(state: ComposerState, platform: Platform): PreviewInput {
  return {
    platform,
    blocks: sendable(state),
    // A text that is not in the message does not go (and is not the headline's fallback either).
    text: state.blocks.includes('text') ? state.text.trim() : '',
    headline: state.headline.trim(),
    moreButton: state.moreButton.trim(),
    voice: state.blocks.includes('voice') && state.voice ? state.voice.seconds : null,
    images: state.blocks.includes('images') ? state.images.map((image) => image.url) : [],
  }
}

/**
 * What the buyer gets, on a platform: the first message (by the first block), and, after their first tap on its
 * button or their first written reply, the other blocks in order (server/src/sequence.ts `buildFirst`, `restSteps`).
 */
export function previewOf(input: PreviewInput): Preview {
  const facebook = input.platform === 'facebook'
  const [head, ...others] = input.blocks
  const heading = input.headline || firstLine(input.text)

  // What is left for the first tap: the blocks, and what of the pictures the first message has not shown.
  let rest: ReplyBlock[] = others
  let restImages = input.images
  let first: PreviewBubble = { item: { kind: 'text', text: '' }, replies: [] }
  const continueFor = (blocks: readonly ReplyBlock[]) => (blocks.length ? title(input.moreButton || continueWords(blocks[0])) : null)

  switch (head) {
    case 'voice': {
      if (facebook && input.voice !== null) first = { item: { kind: 'voice', seconds: input.voice }, replies: [] }
      else {
        rest = [...input.blocks]
        first = { item: { kind: 'text', text: input.headline || BUYER.voiceLine }, replies: [] }
      }
      break
    }
    case 'images': {
      const line = heading || BUYER.cardTitle
      if (facebook && input.images[0]) {
        rest = input.images.length > 1 ? ['images', ...others] : others
        restImages = input.images.slice(1)
        first = { item: { kind: 'card', title: cut(line, HEADLINE_MAX), subtitle: '', image: input.images[0], buttons: [] }, replies: [] }
      } else {
        rest = [...input.blocks]
        first = { item: { kind: 'text', text: cut(line, HEADLINE_MAX) }, replies: [] }
      }
      break
    }
    case 'text':
      first = { item: { kind: 'text', text: input.text }, replies: [] }
      break
    default:
      first = { item: { kind: 'text', text: '' }, replies: [] }
  }

  // The continue button: a card's button, or a quick reply under a message.
  const tap = continueFor(rest)
  const buttonOn = (bubble: PreviewBubble, label: string): PreviewBubble =>
    bubble.item.kind === 'card' ? { ...bubble, item: { ...bubble.item, buttons: [...bubble.item.buttons, label].slice(0, 3) } } : { ...bubble, replies: [...bubble.replies, label] }
  if (tap) first = buttonOn(first, tap)

  // After the tap.
  const after: PreviewBubble[] = []
  if (rest.length) {
    for (const block of rest) {
      if (block === 'text') {
        if (input.text) after.push({ item: { kind: 'text', text: input.text }, replies: [] })
      } else if (block === 'voice') {
        if (input.voice !== null) after.push({ item: { kind: 'voice', seconds: input.voice }, replies: [] })
      } else if (restImages.length) {
        after.push({ item: { kind: 'album', images: [...restImages] }, replies: [] })
      }
    }
  }
  return { first, tap, next: rest[0] ?? null, after: after.slice(0, SEQUENCE_MAX) }
}

/** Whether a continue button can exist at all (on either platform): the field for its words shows only then. */
export const hasContinue = (state: ComposerState): boolean => (['facebook', 'instagram'] as const).some((platform) => previewOf(previewInput(state, platform)).tap !== null)

// ------------------------------------------------------------------ checks before saving (as the server's)

export interface ComposerErrors {
  /** No block at all. */
  blocks?: string
  text?: string
  textAr?: string
  voice?: string
  images?: string
}

export interface ComposerStrings {
  noBlocks: string
  text: string
  textLong: string
  voice: string
  voiceBusy: string
  images: string
  imagesBusy: string
}

/** No problem found (before a save is tried). */
export const NO_ERRORS: ComposerErrors = {}

export const hasComposerErrors = (errors: ComposerErrors): boolean => Object.values(errors).some(Boolean)

/** The checks for the private message while it is on; the `arabic` ones only while Arabic is on. */
export function checkComposer(state: ComposerState, arabic: boolean, strings: ComposerStrings): ComposerErrors {
  const errors: ComposerErrors = {}
  if (!state.blocks.length) errors.blocks = strings.noBlocks
  if (state.blocks.includes('text')) {
    if (!state.text.trim()) errors.text = strings.text
    else if (messageBytes(state.text) > MESSAGE_BYTES) errors.text = strings.textLong
    if (arabic && messageBytes(state.textAr) > MESSAGE_BYTES) errors.textAr = strings.textLong
  }
  if (state.blocks.includes('voice')) {
    if (!state.voice) errors.voice = strings.voice
    else if (state.voice.uploading || (arabic && state.voiceAr?.uploading)) errors.voice = strings.voiceBusy
  }
  if (state.blocks.includes('images')) {
    if (!state.images.length) errors.images = strings.images
    else if (state.images.some((image) => image.uploading)) errors.images = strings.imagesBusy
  }
  return errors
}

// ------------------------------------------------------------------ what is kept

const keptImage = ({ id, url }: FormImage): TemplateImage => ({ id, url })

export type KeptMessage = Pick<Template, 'dm' | 'blocks' | 'dmText' | 'headline' | 'moreButton' | 'voice' | 'images'> & { dmTextAr: string }

/**
 * The private message as it is kept: only the blocks it has, and what each carries (a block's words, recording or
 * pictures that are not in the message leave with it). With the message off, nothing.
 */
export function cleanComposer(state: ComposerState, dm: boolean, arabic: boolean): KeptMessage {
  const has = (block: ReplyBlock) => dm && state.blocks.includes(block)
  const voice: TemplateVoice | null =
    has('voice') && state.voice
      ? {
          media: { id: state.voice.id, url: state.voice.url },
          mediaAr: arabic && state.voiceAr ? { id: state.voiceAr.id, url: state.voiceAr.url } : null,
          seconds: Math.max(1, Math.ceil(Math.max(state.voice.seconds, arabic && state.voiceAr ? state.voiceAr.seconds : 0))),
        }
      : null
  return {
    dm,
    blocks: dm ? [...state.blocks] : [],
    dmText: has('text') ? state.text.trim() : '',
    dmTextAr: has('text') && arabic ? state.textAr.trim() : '',
    headline: dm ? state.headline.trim() : '',
    moreButton: dm ? state.moreButton.trim() : '',
    voice,
    images: has('images') ? state.images.map(keptImage) : [],
  }
}
