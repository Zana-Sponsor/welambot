import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cx } from '../../lib/cx'
import { cn } from '../../lib/utils'

/*
 * shadcn/ui's Button, drawn as Welambot's. Everything that can be pressed gives way a little under the finger
 * (lib/press.ts), so taps feel answered at once.
 */

/**
 * The press (lib/press.ts, its pace in lib/motion.ts), for what has a shape of its own: a button, an icon button,
 * a chip, a switch. It gives way a little under the finger at once (a 3% shrink) and eases smoothly back as it is
 * let go, taking its pressed colour (its active: classes) at once. Everything else that can be pressed (a row of a
 * list, a tab, a card's action bar) answers with its colour only. Colours change at once: what can be pressed
 * animates only transform and opacity (index.css). Nothing shrinks for people who ask for less motion.
 */
export const PRESS = 'wb-press'

/**
 * A card pressed as a whole (a step of the landing page, the plan's card): the same press. Under a finger it waits
 * a moment before it gives way (lib/press.ts), so a scroll that starts on it does not make it jump.
 */
export const CARD_PRESS = PRESS

/*
 * Every button in the app has one shape, soft and in proportion: as tall as the device's controls (index.css
 * --wb-control: 40px under a finger, 36px under a mouse, the height of a text field beside it), 10px corners (a
 * little softer than the field's 8), 16px of room either side of its words and never narrower than 96px, so a
 * short label ("New template") is not a stubby block. An icon in it is 16px, 8px from the words. Only the colour
 * says what kind it is: primary solid blue, secondary white in a light hairline frame, danger the same with red
 * words (mark it data-tone="bad" so its icon is red too), ghost words alone (ghostDanger: in red, for a quiet way
 * to undo something, such as cancelling an order), destructive solid red (the confirm of a destructive dialog). Shadows are a light 1px contact shadow (index.css --shadow-button*), with a faint
 * hairline of light on solid ones and a soft inset when pressed. A button that cannot be
 * used now is drawn quiet, in the subtle fill with grey words (not faded, so it stays readable as itself); one
 * that is busy keeps its colours, shows the loading ring, and takes no second tap. `icon` is a square button
 * holding only an icon.
 */
export const buttonVariants = cva(
  [
    'inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-button text-label [&_svg]:size-4 [&_svg]:shrink-0',
    PRESS,
    'disabled:pointer-events-none disabled:shadow-none aria-busy:pointer-events-none aria-busy:cursor-progress',
  ],
  {
    variants: {
      variant: {
        primary: 'wb-solid bg-accent text-on-accent shadow-button-solid hover:bg-accent-hover active:bg-accent-press active:shadow-pressed',
        secondary: 'wb-quiet border border-line bg-surface text-fg shadow-button hover:bg-subtle active:bg-tint active:shadow-pressed',
        ghost: 'wb-ghost text-accent-text hover:bg-tint active:bg-tint',
        ghostDanger: 'wb-ghost text-danger hover:bg-danger-tint active:bg-danger-tint',
        danger: 'wb-quiet border border-line bg-surface text-danger shadow-button hover:bg-danger-tint active:bg-danger-tint active:shadow-pressed',
        destructive: 'wb-solid bg-danger text-bg shadow-button-danger hover:opacity-90 active:opacity-90 active:shadow-pressed',
      },
      size: {
        md: 'h-control min-w-24 px-4',
        icon: 'size-control',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>['variant']>
export type ButtonSize = NonNullable<VariantProps<typeof buttonVariants>['size']>

/**
 * Class names for anything that looks like a button, links included (shadcn's buttonVariants; disabled looks:
 * index.css, .wb-solid). `extra` is added after them, as it always was: where the button sits and how wide it is
 * (a margin, w-full, flex-1, a wider minimum), never its height, padding, corners or colours.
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
