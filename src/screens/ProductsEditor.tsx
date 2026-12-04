import { useId, useRef } from 'react'
import { useSettings } from '../app/settings'
import { ChevronDown, ImageIcon, Plus, Trash2 } from '../components/icons'
import { ArrowDown, ArrowUp, Copy } from '../components/shopIcons'
import { Picture } from '../components/Picture'
import { buttonClass, Field, IconButton, inputClass, Switch, toast } from '../components/ui'
import { composerText } from '../i18n/composer'
import { cx } from '../lib/cx'
import { notGoneElsewhere } from '../lib/focus'
import { BUTTON_MAX, CARD_TEXT_MAX, cardLength, CHOICES_MAX, copyProduct, HEADLINE_MAX, imageKey, newProduct, PRODUCT_IMAGES_MAX, PRODUCTS_MAX, type ComposerErrors, type FormProduct } from './compose'
import { PictureGrid } from './PictureGrid'
import { WordsInput } from './WordsInput'

type Update = (update: (products: FormProduct[]) => FormProduct[]) => void

/** Characters left on a card's subtitle (its price and short line together), or how many it is over. */
function Counter({ price, line, qa }: { price: string; line: string; qa: string }) {
  const { lang } = useSettings()
  const p = composerText[lang].products
  const left = CARD_TEXT_MAX - cardLength(price, line)
  return (
    <p data-qa={qa} data-over={left < 0 ? 'true' : 'false'} className={cx('text-caption tabular-nums', left < 0 ? 'text-danger' : 'text-fg-3')}>
      {left < 0 ? p.over(-left) : p.left(left)}
    </p>
  )
}

function ProductCard({
  product,
  index,
  count,
  open,
  onToggle,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
  arabic,
  askSizes,
  askColors,
  errors,
}: {
  product: FormProduct
  index: number
  count: number
  open: boolean
  onToggle: () => void
  onChange: (update: (product: FormProduct) => FormProduct) => void
  onMove: (by: -1 | 1) => void
  onDuplicate: () => void
  onRemove: () => void
  arabic: boolean
  askSizes: boolean
  askColors: boolean
  errors: ComposerErrors['product'][string] | undefined
}) {
  const { lang } = useSettings()
  const p = composerText[lang].products
  const panel = useId()
  const name = product.name.trim() || p.untitled
  const set = (patch: Partial<FormProduct>) => onChange((current) => ({ ...current, ...patch }))
  const problem = errors?.name ?? errors?.images ?? errors?.line ?? errors?.lineAr
  const lineOver = cardLength(product.price, product.line) > CARD_TEXT_MAX

  return (
    <li data-qa="product" data-product={product.id} data-state={open ? 'open' : 'closed'} className={cx('overflow-hidden rounded-card border bg-surface shadow-card', problem ? 'border-danger' : 'border-line')}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={onToggle}
        data-qa="product-toggle"
        className="flex w-full items-center gap-3 p-3.5 text-start transition-colors duration-100 hover:bg-subtle active:bg-tint"
      >
        <span className="relative inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-control border border-line bg-subtle">
          {product.images[0] ? <Picture src={product.images[0].url} lazy={false} className="size-full" /> : <ImageIcon size={22} className="text-icon" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-label text-fg">{name}</span>
          {problem ? (
            <span className="block truncate text-caption text-danger">{problem}</span>
          ) : (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-fg-3">
              {product.price.trim() && <bdi className="truncate">{product.price.trim()}</bdi>}
              <span className={cx('inline-flex h-6 items-center rounded-mark px-2.5', product.inStock ? 'bg-tint text-accent-text' : 'border border-line bg-surface text-fg-2')}>{product.inStock ? p.stockOn : p.stockOff}</span>
            </span>
          )}
        </span>
        <ChevronDown size={20} className={cx('shrink-0 text-icon transition-transform duration-150', open && 'rotate-180')} />
      </button>

      {open && (
        <div id={panel} className="flex flex-col gap-5 border-t border-line p-3.5 sm:p-4">
          <div>
            <p className="text-label text-fg">{p.pictures}</p>
            <p className="mb-2.5 mt-0.5 text-caption text-fg-3">{p.picturesHint(PRODUCT_IMAGES_MAX)}</p>
            <PictureGrid scope={`product:${product.id}`} images={product.images} onChange={(update) => onChange((current) => ({ ...current, images: update(current.images) }))} max={PRODUCT_IMAGES_MAX} error={errors?.images} />
          </div>

          <Field label={p.name} error={errors?.name}>
            {({ id, describedBy, invalid }) => (
              <input id={id} aria-describedby={describedBy} aria-invalid={invalid} data-qa="product-name" value={product.name} maxLength={HEADLINE_MAX} placeholder={p.namePlaceholder} onChange={(event) => set({ name: event.target.value })} className={cx(inputClass(invalid), 'h-control')} />
            )}
          </Field>
          {arabic && (
            <Field label={p.nameAr}>
              {({ id, describedBy }) => (
                <input id={id} aria-describedby={describedBy} dir="rtl" lang="ar" data-qa="product-name-ar" value={product.nameAr} maxLength={HEADLINE_MAX} onChange={(event) => set({ nameAr: event.target.value })} className={cx(inputClass(false), 'h-control')} />
              )}
            </Field>
          )}

          <div className="flex flex-col gap-2">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <Field label={p.price}>
                {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} dir="auto" data-qa="product-price" value={product.price} maxLength={40} placeholder={p.pricePlaceholder} onChange={(event) => set({ price: event.target.value })} className={cx(inputClass(false), 'h-control')} />}
              </Field>
              <Field label={p.line} error={errors?.line}>
                {({ id, describedBy, invalid }) => (
                  <input id={id} aria-describedby={describedBy} aria-invalid={invalid || lineOver} data-qa="product-line" value={product.line} maxLength={CARD_TEXT_MAX} placeholder={p.linePlaceholder} onChange={(event) => set({ line: event.target.value })} className={cx(inputClass(invalid || lineOver), 'h-control')} />
                )}
              </Field>
            </div>
            <Counter price={product.price} line={product.line} qa="product-left" />
          </div>
          {arabic && (
            <div className="flex flex-col gap-2">
              <Field label={p.lineAr} error={errors?.lineAr}>
                {({ id, describedBy, invalid }) => (
                  <input id={id} aria-describedby={describedBy} aria-invalid={invalid} dir="rtl" lang="ar" data-qa="product-line-ar" value={product.lineAr} maxLength={CARD_TEXT_MAX} onChange={(event) => set({ lineAr: event.target.value })} className={cx(inputClass(invalid), 'h-control')} />
                )}
              </Field>
              <Counter price={product.price} line={product.lineAr} qa="product-left-ar" />
            </div>
          )}

          {askSizes && <WordsInput label={p.sizes} hint={p.choicesHint} value={product.sizes} onChange={(sizes) => set({ sizes })} max={CHOICES_MAX} maxLength={BUTTON_MAX} qa="product-sizes" />}
          {askColors && <WordsInput label={p.colors} hint={p.choicesHint} value={product.colors} onChange={(colors) => set({ colors })} max={CHOICES_MAX} maxLength={BUTTON_MAX} qa="product-colors" />}

          <div className="flex items-center justify-between gap-4 rounded-control bg-subtle ps-3.5 pe-3.5">
            <div className="min-w-0 py-2.5">
              <p className="text-label text-fg">{p.inStock}</p>
              <p className="text-caption text-fg-3">{p.inStockHint}</p>
            </div>
            <Switch checked={product.inStock} onChange={() => set({ inStock: !product.inStock })} label={p.inStock} qa="product-stock" />
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
            <div className="flex gap-1">
              <IconButton label={p.moveUp(name)} icon={ArrowUp} onClick={() => onMove(-1)} disabled={index === 0} data-qa="product-up" className="disabled:pointer-events-none disabled:opacity-40" />
              <IconButton label={p.moveDown(name)} icon={ArrowDown} onClick={() => onMove(1)} disabled={index === count - 1} data-qa="product-down" className="disabled:pointer-events-none disabled:opacity-40" />
            </div>
            <div className="flex gap-1">
              <IconButton label={p.duplicate(name)} icon={Copy} onClick={onDuplicate} disabled={count >= PRODUCTS_MAX} data-qa="product-duplicate" className="disabled:pointer-events-none disabled:opacity-40" />
              <IconButton label={p.remove(name)} icon={Trash2} onClick={onRemove} data-qa="product-remove" />
            </div>
          </div>
        </div>
      )}
    </li>
  )
}

/**
 * The products part of a message: up to ten, each its own card in Messenger. One is open at a time. Moving,
 * duplicating and removing sit at the foot of an open product; a removed product comes back with Undo.
 */
export function ProductsEditor({
  products,
  onChange,
  arabic,
  askSizes,
  askColors,
  errors,
  open,
  setOpen,
}: {
  products: FormProduct[]
  onChange: Update
  arabic: boolean
  /** The order form asks for a size or a colour, so a product may have its own answers. */
  askSizes: boolean
  askColors: boolean
  errors: ComposerErrors
  open: string | null
  setOpen: (id: string | null) => void
}) {
  const { lang, t } = useSettings()
  const p = composerText[lang].products
  const listRef = useRef<HTMLUListElement>(null)

  /** A frame later, once the product is drawn: unless the person has already gone on to another field. */
  const focus = (id: string, qa: string) => {
    const from = document.activeElement
    requestAnimationFrame(() => {
      if (notGoneElsewhere(from)) listRef.current?.querySelector<HTMLElement>(`[data-product="${id}"] [data-qa="${qa}"]`)?.focus()
    })
  }

  const add = () => {
    const product = newProduct()
    onChange((list) => (list.length < PRODUCTS_MAX ? [...list, product] : list))
    setOpen(product.id)
    focus(product.id, 'product-name')
  }
  const move = (id: string, by: -1 | 1) => {
    onChange((list) => {
      const at = list.findIndex((product) => product.id === id)
      const to = at + by
      if (at < 0 || to < 0 || to >= list.length) return list
      const next = [...list]
      const [moved] = next.splice(at, 1)
      if (moved) next.splice(to, 0, moved)
      return next
    })
    focus(id, by < 0 ? 'product-up' : 'product-down')
  }
  const duplicate = (product: FormProduct) => {
    const copy = copyProduct(product, imageKey)
    onChange((list) => {
      const at = list.findIndex((entry) => entry.id === product.id)
      return list.length >= PRODUCTS_MAX || at < 0 ? list : [...list.slice(0, at + 1), copy, ...list.slice(at + 1)]
    })
    setOpen(copy.id)
  }
  const remove = (product: FormProduct, index: number) => {
    onChange((list) => list.filter((entry) => entry.id !== product.id))
    if (open === product.id) setOpen(null)
    toast(p.removed(product.name.trim() || p.untitled), {
      label: t.common.undo,
      run: () => onChange((list) => (list.some((entry) => entry.id === product.id) ? list : [...list.slice(0, index), product, ...list.slice(index)])),
    })
  }

  return (
    <div data-qa="products-editor" className="flex flex-col gap-3">
      {products.length > 0 && (
        <ul ref={listRef} className="flex flex-col gap-2.5">
          {products.map((product, index) => (
            <ProductCard
              key={product.id}
              product={product}
              index={index}
              count={products.length}
              open={open === product.id}
              onToggle={() => setOpen(open === product.id ? null : product.id)}
              onChange={(update) => onChange((list) => list.map((entry) => (entry.id === product.id ? update(entry) : entry)))}
              onMove={(by) => move(product.id, by)}
              onDuplicate={() => duplicate(product)}
              onRemove={() => remove(product, index)}
              arabic={arabic}
              askSizes={askSizes}
              askColors={askColors}
              errors={errors.product[product.id]}
            />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {products.length < PRODUCTS_MAX && (
          <button type="button" onClick={add} data-qa="product-add" aria-invalid={Boolean(errors.products)} className={buttonClass('secondary')}>
            <Plus size={18} className="text-icon" />
            {p.add}
          </button>
        )}
        <span className="text-caption text-fg-3 tabular-nums">{p.count(products.length, PRODUCTS_MAX)}</span>
      </div>
      {errors.products && (
        <p role="alert" data-qa="products-error" className="text-caption text-danger">
          {errors.products}
        </p>
      )}
    </div>
  )
}
