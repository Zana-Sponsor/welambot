import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cx } from '../../lib/cx'
import { cn } from '../../lib/utils'

/*
 * shadcn/ui's Button, drawn as Welambot's. Everything that can be pressed gives way a little under the finger
 * (a 2% press), so taps feel answered at once.
 */

/**
 * The press, for buttons: a slight shrink that comes at once (75 ms) and eases back (150 ms). No movement for
 * people who ask for less motion.
 */
export const PRESS =
  'transition-[transform,background-color,color,border-color,box-shadow,opacity] duration-150 ease-soft active:scale-[0.98] active:duration-75 motion-reduce:active:scale-100'

/**
 * The press for large tappable cards (a package, a page in a list): the colour answers, nothing moves, so a
 * finger that starts a scroll on a card does not make it jump.
 */
export const CARD_PRESS = 'transition-[background-color,border-color,box-shadow] duration-150 ease-soft active:duration-75'

/*
 * One height for every button of a kind, from the device (index.css --wb-control): 40px under a finger and
 * 36px under a mouse; a screen's main action (pay, start, sign in) is `lg`, one step taller. Shadows are a 1px
 * contact shadow (index.css --shadow-button*), with a hairline of light on solid ones and an inset when pressed.
 * A button that cannot be used now is drawn quiet, in the subtle fill with grey words (not faded, so it stays
 * readable as itself); one that is busy keeps its colours, shows the loading ring, and takes no second tap.
 */
export const buttonVariants = cva(
  [
    'inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-control text-label',
    PRESS,
    'disabled:pointer-events-none disabled:shadow-none aria-busy:pointer-events-none aria-busy:cursor-progress',
  ],
  {
    variants: {
      variant: {
        primary: 'wb-solid bg-accent text-on-accent shadow-button-solid hover:bg-accent-hover active:bg-accent-press active:shadow-pressed',
        secondary: 'wb-quiet border border-line-strong bg-surface text-fg shadow-button hover:bg-subtle active:bg-tint active:shadow-pressed',
        ghost: 'wb-ghost text-accent-text hover:bg-tint active:bg-tint',
        danger: 'wb-quiet border border-line-strong bg-surface text-danger shadow-button hover:bg-danger-tint active:bg-danger-tint active:shadow-pressed',
        /* A card's own quiet action (a template's Edit): the subtle fill and no frame, so it stays light beside the
           card's words; a soft contact shadow answers a pointer. */
        soft: 'wb-quiet bg-subtle text-fg-2 hover:text-fg hover:shadow-button active:bg-tint active:shadow-pressed',
        /* A card's delete: the same soft shape in a pink blush, its words and its icon red (mark the button
           data-tone="bad" so the icon takes the red). */
        'soft-danger': 'wb-quiet bg-danger-tint text-danger hover:shadow-button active:shadow-pressed',
        /* The confirm button of a destructive dialog. */
        destructive: 'wb-solid bg-danger text-bg shadow-button-danger hover:opacity-90 active:opacity-90 active:shadow-pressed',
      },
      size: {
        md: 'h-control px-3.5',
        lg: 'h-control-lg px-5',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>['variant']>
export type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>['size']>

/**
 * Class names for anything that looks like a button, links included (shadcn's buttonVariants; disabled looks:
 * index.css, .wb-solid). `extra` is added after them, as it always was; `size` 'lg' for a screen's main action.
 */
export function buttonClass(variant: ButtonVariant = 'primary', extra?: string, size: ButtonSize = 'md'): string {
  return cx(buttonVariants({ variant, size }), extra)
}

/**
 * A button (shadcn/ui). `asChild` draws its one child (a link) as the button instead; `className` is merged,
 * the last word winning (cn). A plain button does not send a form unless it says type="submit".
 */
export function Button({ className, variant, size, asChild = false, type, ...props }: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button'
  return <Comp data-slot="button" type={asChild ? undefined : (type ?? 'button')} className={cn(buttonVariants({ variant, size }), className)} {...props} />
}
