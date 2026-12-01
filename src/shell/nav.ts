import type { Route } from '../app/router'
import type { PausableScreen } from '../data/api'
import { ChartColumn, Clapperboard, Crown, FileText, House, LayoutTemplate, ShoppingBag, UserRound, type IconComponent } from '../components/icons'

export type NavKey = 'home' | 'posts' | 'reels' | 'templates' | 'orders' | 'stats' | 'plans' | 'profile'

export interface NavItem {
  key: NavKey
  to: string
  icon: IconComponent
}

/** Most used first; the account comes last. */
export const NAV_ITEMS: readonly NavItem[] = [
  { key: 'home', to: '/home', icon: House },
  { key: 'posts', to: '/posts', icon: FileText },
  { key: 'reels', to: '/reels', icon: Clapperboard },
  { key: 'templates', to: '/templates', icon: LayoutTemplate },
  { key: 'orders', to: '/orders', icon: ShoppingBag },
  { key: 'stats', to: '/stats', icon: ChartColumn },
  { key: 'plans', to: '/plans', icon: Crown },
  { key: 'profile', to: '/profile', icon: UserRound },
]

export function activeNavKey(route: Route): NavKey | null {
  switch (route.name) {
    case 'home':
    case 'posts':
    case 'reels':
    case 'profile':
    case 'orders':
      return route.name
    case 'templates':
    case 'templateNew':
    case 'templateEdit':
      return 'templates'
    case 'plans':
      return 'plans'
    case 'stats':
      return 'stats'
    default:
      return null
  }
}

/** The screen an admin can pause that a route shows (the template editor belongs to Templates; Orders is not paused). */
export function pausableOf(route: Route): PausableScreen | null {
  const key = activeNavKey(route)
  return key === null || key === 'orders' ? null : key
}
