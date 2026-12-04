import * as m from 'motion/react-m'
import { Tabs as TabsPrimitive } from 'radix-ui'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '../../lib/utils'

/*
 * shadcn/ui's Tabs (Radix), drawn as Welambot's: a rounded track with the chosen part lifted on a white pill
 * that glides to the tab chosen (Motion, layoutId). Radix gives the tab roles, one tab stop for the whole row
 * (arrow keys move along it, the reading way in Kurdish and Arabic too: App.tsx gives Radix the page's
 * direction) and the panel tied to its tab.
 */

export function TabsRoot({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={className} {...props} />
}

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn('flex w-full gap-1 overflow-x-auto rounded-card bg-line p-1 [scrollbar-width:none] sm:w-fit dark:bg-subtle', className)}
      {...props}
    />
  )
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'relative isolate h-11 min-w-11 flex-1 shrink-0 rounded-control px-4 text-label transition-colors duration-150 ease-soft sm:flex-none sm:px-6',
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
  // One pill per row: it moves from tab to tab (a spring that settles in about a quarter of a second).
  const pill = `tab-pill-${useId()}`
  return (
    <TabsRoot value={value} onValueChange={(next: string) => onChange(next as T)} className={className}>
      <TabsList aria-label={label} data-qa={qa} className={listClassName}>
        {options.map((option) => (
          <TabsTrigger key={option.value} value={option.value} data-value={option.value}>
            {option.value === value && (
              <m.span
                layoutId={pill}
                aria-hidden="true"
                data-qa="tab-pill"
                transition={{ type: 'spring', bounce: 0.12, duration: 0.3 }}
                className="absolute inset-0 -z-10 rounded-control bg-surface shadow-card dark:bg-line-strong"
              />
            )}
            {option.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {children !== undefined && <TabsContent value={value}>{children}</TabsContent>}
    </TabsRoot>
  )
}
