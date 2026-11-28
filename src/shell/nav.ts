import type { Route } from '../app/router'
import { Clapperboard, Crown, FileText, House, LayoutTemplate, UserRound, type IconComponent } from '../components/icons'

export type NavKey = 'home' | 'posts' | 'reels' | 'templates' | 'plans' | 'profile'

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
  { key: 'plans', to: '/plans', icon: Crown },
  { key: 'profile', to: '/profile', icon: UserRound },
]

export function activeNavKey(route: Route): NavKey | null {
  switch (route.name) {
    case 'home':
    case 'posts':
    case 'reels':
    case 'profile':
      return route.name
    case 'templates':
    case 'templateNew':
    case 'templateEdit':
      return 'templates'
    case 'plans':
      return 'plans'
    default:
      return null
  }
}
