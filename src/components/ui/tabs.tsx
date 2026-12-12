import { Tabs as TabsPrimitive } from 'radix-ui'
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import { fadeIn } from '../../lib/motion'
import { cn } from '../../lib/utils'

/*
 * shadcn/ui's Tabs (Radix), drawn as Welambot's: a plain row on a hairline, the chosen tab in the text colour
 * with a 2px line of the brand blue under it. No track and no fill, so a row of tabs is as tall as one control.
 * When another tab is chosen the line glides to it from the one before (Tabs below; the line is the chosen
 * tab's ::after in index.css), and the content under the row fades in where it stands (a quick fade, lib/motion.ts;
 * with reduced motion too, while the line simply moves). Radix gives the tab roles, one tab stop for the whole row
 * (arrow keys move along it, the reading way in Kurdish and Arabic too: App.tsx gives Radix the page's direction)
 * and the panel tied to its tab.
 */

/**
 * Where a tab stands in the row, as laid out: a tab still giving way under a press (lib/press.ts shrinks it about
 * its middle) is measured as it will stand once let go.
 */
function placeOf(tab: HTMLElement): { left: number; width: number } {
  const box = tab.getBoundingClientRect()
  const scale = Number.parseFloat(getComputedStyle(tab).scale)
  if (!(scale > 0) || scale === 1) return { left: box.left, width: box.width }
  const width = box.width / scale
  return { left: box.left - (width - box.width) / 2, width }
}

export function TabsRoot({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={className} {...props} />
}

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      // The hairline is an inset shadow: the tabs' own 2px line is drawn over it, on the same edge.
      className={cn('flex w-full overflow-x-auto shadow-[inset_0_-1px_0_var(--c-line)] [scrollbar-width:none]', className)}
      {...props}
    />
  )
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        // The 2px border keeps the line's room; the line itself is the chosen tab's ::after (index.css).
        'relative h-control min-w-control flex-1 shrink-0 whitespace-nowrap border-b-2 border-transparent px-3 text-label transition-colors duration-150 ease-soft focus-visible:-outline-offset-2 sm:flex-none sm:px-4',
        'data-[state=active]:text-fg data-[state=inactive]:text-fg-2 data-[state=inactive]:hover:text-fg',
        className,
      )}
      {...props}
    />
  )
}

/** The chosen tab's panel. Not a tab stop of its own: what it holds is. */
export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" tabIndex={-1} className={cn('outline-none', className)} {...props} />
}

/**
 * Tabs that switch content in place: the row of tabs and, under it, the chosen one's content (`children`).
 * `data-value` on each tab says which it is; `listClassName` adds to the row (a long row: max-w-full, so it
 * scrolls sideways on its own).
 */
export function Tabs<T extends string>({
  value,
  options,
  onChange,
  label,
  qa,
  children,
  className,
  listClassName,
}: {
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
  label: string
  qa?: string
  children?: ReactNode
  className?: string
  listClassName?: string
}) {
  const list = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const before = useRef(value)
  // Another tab chosen: its content fades in, and its line starts where the line was (under the tab before, at that
  // one's width) and glides into place. Measured on screen, so it goes the right way in either reading direction and
  // in a row that scrolls. Before the browser paints, so the new content never shows before its fade.
  useLayoutEffect(() => {
    const from = before.current
    before.current = value
    if (from === value) return
    if (content.current) fadeIn(content.current)
    const row = list.current
    if (!row) return
    const tabs = [...row.querySelectorAll<HTMLElement>('[data-slot="tabs-trigger"]')]
    const was = tabs.find((tab) => tab.dataset.value === from)
    const now = tabs.find((tab) => tab.dataset.value === value)
    if (!was || !now) return
    const a = placeOf(was)
    const b = placeOf(now)
    if (!a.width || !b.width) return
    now.style.setProperty('--tab-from-x', `${a.left - b.left}px`)
    now.style.setProperty('--tab-from-scale', String(a.width / b.width))
    now.setAttribute('data-glide', '')
    // The browser takes the line's starting place first; without the attribute it then glides home.
    void getComputedStyle(now, '::after').transform
    now.removeAttribute('data-glide')
  }, [value])
  return (
    <TabsRoot value={value} onValueChange={(next: string) => onChange(next as T)} className={className}>
      <TabsList ref={list} aria-label={label} data-qa={qa} className={listClassName}>
        {options.map((option) => (
          <TabsTrigger key={option.value} value={option.value} data-value={option.value}>
            {option.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {children !== undefined && (
        <TabsContent ref={content} value={value}>
          {children}
        </TabsContent>
      )}
    </TabsRoot>
  )
}
