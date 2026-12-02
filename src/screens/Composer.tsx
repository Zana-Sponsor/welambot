import { lazy, Suspense, useRef, useState, type ReactNode } from 'react'
import { useSettings } from '../app/settings'
import { FileText, ImageIcon, ShoppingBag, Trash2, type IconComponent } from '../components/icons'
import { LoaderMark } from '../components/Loader'
import { PlanLock } from '../components/PlanLock'
import { ArrowDown, ArrowUp, Lock, Mic } from '../components/shopIcons'
import { Field, IconButton, inputClass, PRESS, toast } from '../components/ui'
import type { OrderForm, ReplyBlock } from '../data/store'
import { composerText } from '../i18n/composer'
import { shopText } from '../i18n/shop'
import { cx } from '../lib/cx'
import { notGoneElsewhere } from '../lib/focus'
import {
  applyPreset,
  BUTTON_MAX,
  BUYER,
  continueWords,
  firstLine,
  HEADLINE_MAX,
  IMAGES_MAX,
  lostBy,
  MESSAGE_BYTES,
  messageBytes,
  PRESET_IDS,
  PRESETS,
  presetOf,
  previewInput,
  previewOf,
  type ComposerErrors,
  type ComposerState,
  type PresetId,
} from './compose'
import { PictureGrid } from './PictureGrid'
import { ProductsEditor } from './ProductsEditor'

// The recorder (and the encoder behind it) is a download of its own: it comes when a message has a voice part.
const VoiceBlock = lazy(() => import('./VoiceBlock'))

const ICONS: Record<ReplyBlock, IconComponent> = { text: FileText, voice: Mic, images: ImageIcon, products: ShoppingBag }

/** The parts only the paid plans open. */
const PAID_BLOCKS: readonly ReplyBlock[] = ['voice', 'products']

/** A round-ended choice that is a button: the two answers to the question about switching a ready layout. */
const chip = 'inline-flex h-11 shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-pill px-4 text-label'
/** A ready layout: the six sit in a grid of equal tiles, and a long name takes a second line instead of being cut. */
const tile = 'flex min-h-11 select-none items-center justify-center gap-1.5 rounded-pill px-3 py-2 text-center text-label'
const chipOff = 'border border-line-strong bg-surface text-fg shadow-button hover:bg-subtle active:bg-tint active:shadow-pressed'
const chipOn = 'bg-accent text-on-accent shadow-button-solid hover:bg-accent-hover active:bg-accent-press active:shadow-pressed'
/** How many columns the parts that can still be added take: one row of equal tiles, two rows when all four are missing. */
const ADD_COLUMNS = ['grid-cols-1', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-2 sm:grid-cols-4']

export type ComposerMode = 'message' | 'topic'

const noop = () => undefined

interface ComposerProps {
  /** The private message of a template (ready layouts, headline, continue button), or a question's answer (the same parts, nothing else). */
  mode: ComposerMode
  state: ComposerState
  /** The state changes by an update function: a recording or a picture arrives after the form may have changed. */
  onChange: (update: (state: ComposerState) => ComposerState) => void
  arabic: boolean
  /** A running paid plan: voice and products are open. */
  paid: boolean
  /** The template's order form: it decides whether cards carry «Order» and whether a continue button can exist. */
  order: OrderForm | null
  errors: ComposerErrors
  /** The words over the text box, and in it (a question has its own). */
  text?: { label: string; placeholder?: string; arabicLabel: string; arabicHint: string }
  /** The product that is open in the products part, kept by the editor so a broken one can be opened for the focus. */
  openProduct?: string | null
  setOpenProduct?: (id: string | null) => void
}

/** The text part: the words, and with Arabic on, the Arabic words under it. */
function TextBlock({ state, onChange, arabic, errors, text }: Pick<ComposerProps, 'state' | 'onChange' | 'arabic' | 'errors' | 'text'>) {
  const { t, lang } = useSettings()
  const w = shopText[lang]
  const label = text?.label ?? t.editor.dmPlaceholder
  const used = messageBytes(state.text)
  return (
    <div className="flex flex-col gap-4">
      <Field label={label} hideLabel={!arabic} error={errors.text} hint={used > MESSAGE_BYTES * 0.85 && used <= MESSAGE_BYTES ? t.editor.dmNearLimit : undefined}>
        {({ id, describedBy, invalid }) => (
          <textarea
            id={id}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            data-qa="dm-text"
            rows={3}
            maxLength={1000}
            placeholder={text?.placeholder}
            value={state.text}
            onChange={(event) => onChange((current) => ({ ...current, text: event.target.value }))}
            className={cx(inputClass(invalid), 'max-h-72 min-h-24 resize-none py-[11px] [field-sizing:content]')}
          />
        )}
      </Field>
      {arabic && (
        <Field label={text?.arabicLabel ?? w.arabicDm} hint={text?.arabicHint ?? w.arabicEmpty} error={errors.textAr}>
          {({ id, describedBy, invalid }) => (
            <textarea
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              dir="rtl"
              lang="ar"
              data-qa="dm-text-ar"
              rows={3}
              maxLength={1000}
              value={state.textAr}
              onChange={(event) => onChange((current) => ({ ...current, textAr: event.target.value }))}
              className={cx(inputClass(invalid), 'max-h-72 min-h-24 resize-none py-[11px] [field-sizing:content]')}
            />
          )}
        </Field>
      )}
    </div>
  )
}

/** One part of the message: its name and when it goes, its content, and moving it or taking it out. */
function BlockCard({
  block,
  index,
  count,
  paid,
  invalid,
  onMove,
  onRemove,
  children,
}: {
  block: ReplyBlock
  index: number
  count: number
  paid: boolean
  invalid: boolean
  onMove: (by: -1 | 1) => void
  onRemove: () => void
  children: ReactNode
}) {
  const { lang } = useSettings()
  const c = composerText[lang]
  const Icon = ICONS[block]
  const name = c.blocks[block]
  return (
    <li data-qa="block" data-block={block} data-position={index === 0 ? 'first' : 'later'} className={cx('overflow-hidden rounded-card border bg-surface shadow-card', invalid ? 'border-danger' : 'border-line')}>
      <div className="flex items-center gap-3 p-3.5 pb-3">
        <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-tint text-accent-text">
          <Icon size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-fg">
            {name}
            {!paid && PAID_BLOCKS.includes(block) && <span className="inline-flex h-6 items-center rounded-pill bg-tint px-2.5 text-caption text-accent-text">{c.lock.chip}</span>}
          </p>
          <p className="text-caption text-fg-3">{index === 0 ? c.sentFirst : c.sentAfter}</p>
        </div>
      </div>
      <div className="px-3.5 pb-3.5 sm:px-4 sm:pb-4">{children}</div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-2 py-1.5">
        <div className="flex">
          <IconButton label={c.moveUp(name)} icon={ArrowUp} onClick={() => onMove(-1)} disabled={index === 0} data-qa="block-up" className="disabled:pointer-events-none disabled:opacity-40" />
          <IconButton label={c.moveDown(name)} icon={ArrowDown} onClick={() => onMove(1)} disabled={index === count - 1} data-qa="block-down" className="disabled:pointer-events-none disabled:opacity-40" />
        </div>
        <IconButton label={c.remove(name)} icon={Trash2} onClick={onRemove} data-qa="block-remove" />
      </div>
    </li>
  )
}

/**
 * What a private message is made of: parts in order (text, voice, pictures, products), the first sent as the first
 * message and the rest after the buyer's first tap or reply. In a template's message it also has the six ready
 * layouts, the words that go before the voice, the pictures or the products, and the words on the continue button;
 * in a question's answer it is the same parts and nothing else.
 */
export function Composer({ mode, state, onChange, arabic, paid, order, errors, text, openProduct = null, setOpenProduct = noop }: ComposerProps) {
  const { lang, t } = useSettings()
  const c = composerText[lang]
  const rootRef = useRef<HTMLDivElement>(null)
  /** A ready layout waiting for a yes (it would take away parts that have something in them). */
  const [ask, setAsk] = useState<PresetId | null>(null)
  /** The part the free plan tried to add: its lock card shows under the choices. */
  const [locked, setLocked] = useState<ReplyBlock | null>(null)

  const kinds: readonly ReplyBlock[] = mode === 'message' ? ['text', 'voice', 'images', 'products'] : ['text', 'voice', 'images']
  const missing = kinds.filter((block) => !state.blocks.includes(block))
  const list = state.blocks.join(',')
  const askSizes = Boolean(order?.on && order.fields.includes('size'))
  const askColors = Boolean(order?.on && order.fields.includes('color'))
  const separator = lang === 'en' ? ', ' : '، '

  const reveal = (block: ReplyBlock) => {
    const from = document.activeElement
    requestAnimationFrame(() => {
      const card = rootRef.current?.querySelector<HTMLElement>(`[data-qa="block"][data-block="${block}"]`)
      if (notGoneElsewhere(from)) card?.querySelector<HTMLElement>('[data-qa="dm-text"]')?.focus({ preventScroll: true })
      card?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    })
  }

  const choosePreset = (id: PresetId) => {
    setLocked(null)
    if (!paid && PRESETS[id].some((block) => PAID_BLOCKS.includes(block))) {
      setAsk(null)
      setLocked(PRESETS[id].find((block) => PAID_BLOCKS.includes(block)) ?? 'voice')
      return
    }
    if (lostBy(state, PRESETS[id]).length) {
      setAsk(id)
      return
    }
    setAsk(null)
    onChange((current) => applyPreset(current, id))
  }

  const add = (block: ReplyBlock) => {
    setAsk(null)
    if (!paid && PAID_BLOCKS.includes(block)) {
      setLocked(block)
      return
    }
    setLocked(null)
    onChange((current) => (current.blocks.includes(block) ? current : { ...current, blocks: [...current.blocks, block] }))
    reveal(block)
  }

  const move = (block: ReplyBlock, by: -1 | 1) => {
    setAsk(null)
    onChange((current) => {
      const at = current.blocks.indexOf(block)
      const to = at + by
      if (at < 0 || to < 0 || to >= current.blocks.length) return current
      const blocks = [...current.blocks]
      blocks.splice(at, 1)
      blocks.splice(to, 0, block)
      return { ...current, blocks }
    })
    const from = document.activeElement
    requestAnimationFrame(() => {
      const card = rootRef.current?.querySelector<HTMLElement>(`[data-qa="block"][data-block="${block}"]`)
      const target = card?.querySelector<HTMLButtonElement>(`[data-qa="${by < 0 ? 'block-up' : 'block-down'}"]`)
      const other = card?.querySelector<HTMLButtonElement>(`[data-qa="${by < 0 ? 'block-down' : 'block-up'}"]`)
      const next = target && !target.disabled ? target : other
      if (notGoneElsewhere(from)) next?.focus({ preventScroll: true })
      card?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    })
  }

  const remove = (block: ReplyBlock) => {
    setAsk(null)
    const at = state.blocks.indexOf(block)
    onChange((current) => ({ ...current, blocks: current.blocks.filter((entry) => entry !== block) }))
    // What the part held stays in the form: putting it back (Undo, or adding it again) brings it back as it was.
    toast(c.removed(c.blocks[block]), {
      label: t.common.undo,
      run: () => onChange((current) => (current.blocks.includes(block) ? current : { ...current, blocks: [...current.blocks.slice(0, at), block, ...current.blocks.slice(at)] })),
    })
  }

  // The words the fields' empty boxes show: what the buyer gets where nothing is written.
  const first = previewOf(previewInput(state, order, 'facebook'))
  const other = previewOf(previewInput(state, order, 'instagram'))
  // The words that go before the first part are asked for only when that is not the text.
  const head = state.blocks[0]
  const headline = head === 'voice' || head === 'images' || head === 'products' ? head : null
  const headlinePlaceholder = headline === 'voice' ? BUYER.voiceLine : headline === 'images' ? firstLine(state.text) || BUYER.cardTitle : firstLine(state.text)
  const moreNext = first.tap !== null ? first.next : other.next
  const hasMore = first.tap !== null || other.tap !== null

  const lostNames = ask ? lostBy(state, PRESETS[ask]).map((block) => c.blocks[block]).join(separator) : ''
  const active = presetOf(state.blocks)

  return (
    <div ref={rootRef} data-qa="composer" data-mode={mode} className="flex flex-col gap-5">
      {mode === 'message' && (
        <div className="flex flex-col gap-3">
          <p id="composer-presets-label" className="text-label text-fg">
            {c.presetsLabel}
          </p>
          <div role="group" aria-labelledby="composer-presets-label" data-qa="composer-presets" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {PRESET_IDS.map((id) => {
              const on = active === id
              const paidOnly = PRESETS[id].some((block) => PAID_BLOCKS.includes(block))
              return (
                <button key={id} type="button" aria-pressed={on} onClick={() => choosePreset(id)} data-qa="preset" data-preset={id} data-selected={on ? 'true' : 'false'} className={cx(tile, PRESS, on ? chipOn : chipOff)}>
                  {!paid && paidOnly && <Lock size={14} className={cx('shrink-0', on ? 'text-on-accent' : 'text-icon')} />}
                  {c.presets[id]}
                </button>
              )
            })}
          </div>
          {ask && (
            <div role="group" aria-live="polite" data-qa="preset-ask" className="flex flex-col gap-3 rounded-control border border-line bg-subtle p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-label text-fg-2">{c.presetLoses(lostNames)}</p>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onChange((current) => applyPreset(current, ask))
                    setAsk(null)
                  }}
                  data-qa="preset-confirm"
                  className={cx(chip, PRESS, chipOn)}
                >
                  {c.presetSwitch}
                </button>
                <button type="button" onClick={() => setAsk(null)} data-qa="preset-cancel" className={cx(chip, PRESS, chipOff)}>
                  {c.presetKeep}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {errors.blocks && (
        <p role="alert" data-qa="blocks-error" className="text-caption text-danger">
          {errors.blocks}
        </p>
      )}

      {state.blocks.length === 0 ? (
        <p data-qa="blocks-empty" tabIndex={-1} aria-invalid={Boolean(errors.blocks)} className="rounded-card border border-dashed border-line-strong p-4 text-center text-label text-fg-3 outline-none">
          {c.blocksEmpty}
        </p>
      ) : (
        <ol data-qa="blocks" data-blocks={list} className="flex flex-col gap-3">
          {state.blocks.map((block, index) => (
            <BlockCard
              key={block}
              block={block}
              index={index}
              count={state.blocks.length}
              paid={paid}
              invalid={Boolean(block === 'text' ? errors.text || errors.textAr : block === 'voice' ? errors.voice : block === 'images' ? errors.images : errors.products || Object.keys(errors.product).length)}
              onMove={(by) => move(block, by)}
              onRemove={() => remove(block)}
            >
              {block === 'text' && <TextBlock state={state} onChange={onChange} arabic={arabic} errors={errors} text={text} />}
              {block === 'voice' && (
                <Suspense
                  fallback={
                    <div role="status" className="flex min-h-[72px] items-center justify-center rounded-control bg-subtle">
                      <LoaderMark size={24} />
                    </div>
                  }
                >
                  <VoiceBlock
                    voice={state.voice}
                    voiceAr={state.voiceAr}
                    arabic={arabic}
                    onVoice={(update) => onChange((current) => ({ ...current, voice: update(current.voice) }))}
                    onVoiceAr={(update) => onChange((current) => ({ ...current, voiceAr: update(current.voiceAr) }))}
                    error={errors.voice}
                  />
                </Suspense>
              )}
              {block === 'images' && (
                <div>
                  <p className="mb-2.5 text-caption text-fg-3">{c.pictures.hint(IMAGES_MAX)}</p>
                  <PictureGrid scope={mode === 'message' ? 'message' : 'topic'} images={state.images} onChange={(update) => onChange((current) => ({ ...current, images: update(current.images) }))} max={IMAGES_MAX} error={errors.images} />
                </div>
              )}
              {block === 'products' && (
                <div>
                  <p className="mb-3 text-caption text-fg-3">{c.products.hint}</p>
                  <ProductsEditor
                    products={state.products}
                    onChange={(update) => onChange((current) => ({ ...current, products: update(current.products) }))}
                    arabic={arabic}
                    askSizes={askSizes}
                    askColors={askColors}
                    errors={errors}
                    open={openProduct}
                    setOpen={setOpenProduct}
                  />
                </div>
              )}
            </BlockCard>
          ))}
        </ol>
      )}

      {missing.length > 0 && (
        <div data-qa="block-add-row" className="flex flex-col gap-2.5">
          <p className="text-caption text-fg-3">{c.addTitle}</p>
          <div className={cx('grid gap-2', ADD_COLUMNS[missing.length])}>
            {missing.map((block) => {
              const Icon = !paid && PAID_BLOCKS.includes(block) ? Lock : ICONS[block]
              return (
                <button
                  key={block}
                  type="button"
                  onClick={() => add(block)}
                  data-qa="block-add"
                  data-block={block}
                  aria-label={c.add(c.blocks[block])}
                  className={cx(
                    'flex min-h-16 select-none flex-col items-center justify-center gap-1 rounded-control border border-dashed border-line-strong bg-surface px-2 py-2.5 text-label text-fg',
                    'hover:bg-subtle active:bg-tint',
                    PRESS,
                  )}
                >
                  <Icon size={20} className="text-icon" />
                  <span className="max-w-full text-center">{c.blocks[block]}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {locked && (
        <PlanLock qa="composer-lock" inset art={locked === 'products' ? 'productsLocked' : 'voiceLocked'} title={c.lock.title} body={c.lock.body} points={c.lock.points} action={c.lock.action} />
      )}

      {mode === 'message' && (headline || hasMore) && (
        <div className="flex flex-col gap-4 border-t border-line pt-5">
          {headline && (
            <Field label={c.headline[headline].label} hint={c.headline[headline].hint}>
              {({ id, describedBy }) => (
                <input
                  id={id}
                  aria-describedby={describedBy}
                  dir="auto"
                  data-qa="headline"
                  value={state.headline}
                  maxLength={HEADLINE_MAX}
                  placeholder={headlinePlaceholder}
                  onChange={(event) => onChange((current) => ({ ...current, headline: event.target.value }))}
                  className={cx(inputClass(false), 'h-12')}
                />
              )}
            </Field>
          )}
          {hasMore && (
            <Field label={c.moreButton.label} hint={c.moreButton.hint}>
              {({ id, describedBy }) => (
                <input
                  id={id}
                  aria-describedby={describedBy}
                  dir="auto"
                  data-qa="more-button"
                  value={state.moreButton}
                  maxLength={BUTTON_MAX}
                  placeholder={continueWords(moreNext ?? undefined)}
                  onChange={(event) => onChange((current) => ({ ...current, moreButton: event.target.value }))}
                  className={cx(inputClass(false), 'h-12')}
                />
              )}
            </Field>
          )}
        </div>
      )}
    </div>
  )
}
