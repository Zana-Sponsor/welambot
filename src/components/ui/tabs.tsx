import { Tabs as TabsPrimitive } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/utils'

/*
 * shadcn/ui's Tabs (Radix), drawn as Welambot's: a plain row on a hairline, the chosen tab in the text colour
 * with a 2px line of the brand blue under it. No track and no fill, so a row of tabs is as tall as one control.
 * Radix gives the tab roles, one tab stop for the whole row (arrow keys move along it, the reading way in
 * Kurdish and Arabic too: App.tsx gives Radix the page's direction) and the panel tied to its tab.
 */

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
        'h-control min-w-control flex-1 shrink-0 whitespace-nowrap border-b-2 px-3 text-label transition-colors duration-150 ease-soft focus-visible:-outline-offset-2 sm:flex-none sm:px-4',
        'data-[state=active]:border-accent data-[state=active]:text-fg dark:data-[state=active]:border-accent-text',
        'data-[state=inactive]:border-transparent data-[state=inactive]:text-fg-2 data-[state=inactive]:hover:text-fg',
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
  return (
    <TabsRoot value={value} onValueChange={(next: string) => onChange(next as T)} className={className}>
      <TabsList aria-label={label} data-qa={qa} className={listClassName}>
        {options.map((option) => (
          <TabsTrigger key={option.value} value={option.value} data-value={option.value}>
            {option.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {children !== undefined && <TabsContent value={value}>{children}</TabsContent>}
    </TabsRoot>
  )
}
