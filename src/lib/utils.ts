import { clsx, type ClassValue } from 'clsx'

/*
 * shadcn/ui's `cn`, without tailwind-merge (9 KB of the first download, more than the owner's 150 KB budget
 * leaves room for): it joins class names (clsx). Classes given from outside come after a component's own;
 * where two set the same thing the stylesheet's order decides, as everywhere else in the app, so components
 * are given only classes that add to their own (a margin, a width), never ones that fight them.
 */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs)
}
