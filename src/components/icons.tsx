// Icons from Lucide (https://lucide.dev), through the lucide-react package (ISC licence, see THIRD_PARTY_NOTICES.md),
// drawn at Welambot's measures: 20 px unless a place asks for another size, 2 px strokes in the current colour,
// hidden from screen readers (the control's own label says what it does) and named for the design checks
// (data-icon). Each icon is its own export, so unused ones are left out of the build.
import {
  Activity as ActivityLucide,
  ArrowLeft as ArrowLeftLucide,
  ArrowLeftRight as ArrowLeftRightLucide,
  AtSign as AtSignLucide,
  Ban as BanLucide,
  Bell as BellLucide,
  Bug as BugLucide,
  CalendarPlus as CalendarPlusLucide,
  ChartColumn as ChartColumnLucide,
  Check as CheckLucide,
  ChevronDown as ChevronDownLucide,
  ChevronRight as ChevronRightLucide,
  ChevronsUpDown as ChevronsUpDownLucide,
  CircleCheck as CircleCheckLucide,
  CirclePause as CirclePauseLucide,
  CircleX as CircleXLucide,
  Clapperboard as ClapperboardLucide,
  Clock as ClockLucide,
  Crown as CrownLucide,
  Database as DatabaseLucide,
  DatabaseBackup as DatabaseBackupLucide,
  ExternalLink as ExternalLinkLucide,
  FileText as FileTextLucide,
  Flag as FlagLucide,
  Gift as GiftLucide,
  Hourglass as HourglassLucide,
  House as HouseLucide,
  Image as ImageLucide,
  ImagePlus as ImagePlusLucide,
  Info as InfoLucide,
  KeyRound as KeyRoundLucide,
  Languages as LanguagesLucide,
  LayoutDashboard as LayoutDashboardLucide,
  LayoutTemplate as LayoutTemplateLucide,
  LogIn as LogInLucide,
  LogOut as LogOutLucide,
  Megaphone as MegaphoneLucide,
  Menu as MenuLucide,
  MessagesSquare as MessagesSquareLucide,
  PanelsTopLeft as PanelsTopLeftLucide,
  Pencil as PencilLucide,
  Play as PlayLucide,
  Plus as PlusLucide,
  Power as PowerLucide,
  Receipt as ReceiptLucide,
  RefreshCw as RefreshCwLucide,
  RotateCcw as RotateCcwLucide,
  ScrollText as ScrollTextLucide,
  Search as SearchLucide,
  Send as SendLucide,
  Server as ServerLucide,
  ShieldAlert as ShieldAlertLucide,
  ShoppingBag as ShoppingBagLucide,
  Shuffle as ShuffleLucide,
  Tag as TagLucide,
  Trash2 as Trash2Lucide,
  TriangleAlert as TriangleAlertLucide,
  UserPlus as UserPlusLucide,
  UserRound as UserRoundLucide,
  Users as UsersLucide,
  Wallet as WalletLucide,
  Wrench as WrenchLucide,
  X as XLucide,
  type LucideIcon,
} from 'lucide-react'
import { createElement, type ReactElement, type SVGProps } from 'react'

type IconNode = ReadonlyArray<readonly [string, Readonly<Record<string, string>>]>

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children' | 'ref'> {
  size?: number
  strokeWidth?: number
}

export type IconComponent = (props: IconProps) => ReactElement

/** A Lucide icon at Welambot's measures, named `name` for the design checks. */
export function fromLucide(Lucide: LucideIcon, name: string): IconComponent {
  function Icon({ size = 20, strokeWidth = 2, ...rest }: IconProps) {
    return <Lucide size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" data-icon={name} {...rest} />
  }
  Icon.displayName = name
  return Icon
}

/** Welambot's own variant of a Lucide shape (not in Lucide itself), drawn the same way. */
export function createIcon(name: string, node: IconNode): IconComponent {
  function Icon({ size = 20, strokeWidth = 2, ...rest }: IconProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        data-icon={name}
        {...rest}
      >
        {node.map(([tag, attrs], index) => createElement(tag, { key: index, ...attrs }))}
      </svg>
    )
  }
  Icon.displayName = name
  return Icon
}

export const Menu = /* @__PURE__ */ fromLucide(MenuLucide, 'menu')
export const Bell = /* @__PURE__ */ fromLucide(BellLucide, 'bell')
export const X = /* @__PURE__ */ fromLucide(XLucide, 'x')
export const ArrowLeft = /* @__PURE__ */ fromLucide(ArrowLeftLucide, 'arrow-left')
export const ChevronDown = /* @__PURE__ */ fromLucide(ChevronDownLucide, 'chevron-down')
export const ChevronsUpDown = /* @__PURE__ */ fromLucide(ChevronsUpDownLucide, 'chevrons-up-down')
export const ExternalLink = /* @__PURE__ */ fromLucide(ExternalLinkLucide, 'external-link')
export const House = /* @__PURE__ */ fromLucide(HouseLucide, 'house')
export const FileText = /* @__PURE__ */ fromLucide(FileTextLucide, 'file-text')
export const Clapperboard = /* @__PURE__ */ fromLucide(ClapperboardLucide, 'clapperboard')
export const LayoutTemplate = /* @__PURE__ */ fromLucide(LayoutTemplateLucide, 'layout-template')
export const Crown = /* @__PURE__ */ fromLucide(CrownLucide, 'crown')
export const UserRound = /* @__PURE__ */ fromLucide(UserRoundLucide, 'user-round')
export const Check = /* @__PURE__ */ fromLucide(CheckLucide, 'check')
export const Plus = /* @__PURE__ */ fromLucide(PlusLucide, 'plus')
export const ImagePlus = /* @__PURE__ */ fromLucide(ImagePlusLucide, 'image-plus')
export const Play = /* @__PURE__ */ fromLucide(PlayLucide, 'play')
export const RefreshCw = /* @__PURE__ */ fromLucide(RefreshCwLucide, 'refresh-cw')
export const AtSign = /* @__PURE__ */ fromLucide(AtSignLucide, 'at-sign')
export const ImageIcon = /* @__PURE__ */ fromLucide(ImageLucide, 'image')
export const Send = /* @__PURE__ */ fromLucide(SendLucide, 'send')
// The like and the comment switches, off and on: drawn here in pairs (Lucide's shapes; on: solid, the thumb keeping
// its cuff line in the surface colour), so both states are always exactly the same shape.
export const ThumbsUp = /* @__PURE__ */ createIcon('thumbs-up', [["path",{"d":"M7 10v12"}],["path",{"d":"M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"}]])
export const ThumbsUpActive = /* @__PURE__ */ createIcon('thumbs-up-active', [["path",{"d":"M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z","fill":"currentColor"}],["path",{"d":"M7 10v12","className":"text-surface"}]])
export const MessageCircle = /* @__PURE__ */ createIcon('message-circle', [["path",{"d":"M7.9 20A9 9 0 1 0 4 16.1L2 22Z"}]])
export const MessageCircleActive = /* @__PURE__ */ createIcon('message-circle-active', [["path",{"d":"M7.9 20A9 9 0 1 0 4 16.1L2 22Z","fill":"currentColor"}]])
// Instagram's like is a heart: the same pair for an Instagram account's posts.
export const Heart = /* @__PURE__ */ createIcon('heart', [["path",{"d":"M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"}]])
export const HeartActive = /* @__PURE__ */ createIcon('heart-active', [["path",{"d":"M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z","fill":"currentColor"}]])
export const Clock = /* @__PURE__ */ fromLucide(ClockLucide, 'clock')
export const LogIn = /* @__PURE__ */ fromLucide(LogInLucide, 'log-in')
export const Languages = /* @__PURE__ */ fromLucide(LanguagesLucide, 'languages')
export const Shuffle = /* @__PURE__ */ fromLucide(ShuffleLucide, 'shuffle')
export const ArrowLeftRight = /* @__PURE__ */ fromLucide(ArrowLeftRightLucide, 'arrow-left-right')
export const Flag = /* @__PURE__ */ fromLucide(FlagLucide, 'flag')

// The admin console (welambot.com/admin).
export const LayoutDashboard = /* @__PURE__ */ fromLucide(LayoutDashboardLucide, 'layout-dashboard')
export const Users = /* @__PURE__ */ fromLucide(UsersLucide, 'users')
export const Receipt = /* @__PURE__ */ fromLucide(ReceiptLucide, 'receipt')
export const ChartColumn = /* @__PURE__ */ fromLucide(ChartColumnLucide, 'chart-column')
export const Tag = /* @__PURE__ */ fromLucide(TagLucide, 'tag')
export const Megaphone = /* @__PURE__ */ fromLucide(MegaphoneLucide, 'megaphone')
export const Power = /* @__PURE__ */ fromLucide(PowerLucide, 'power')
export const ScrollText = /* @__PURE__ */ fromLucide(ScrollTextLucide, 'scroll-text')
export const KeyRound = /* @__PURE__ */ fromLucide(KeyRoundLucide, 'key-round')
export const Search = /* @__PURE__ */ fromLucide(SearchLucide, 'search')
export const LogOut = /* @__PURE__ */ fromLucide(LogOutLucide, 'log-out')
export const Ban = /* @__PURE__ */ fromLucide(BanLucide, 'ban')
export const CircleCheck = /* @__PURE__ */ fromLucide(CircleCheckLucide, 'circle-check')
export const TriangleAlert = /* @__PURE__ */ fromLucide(TriangleAlertLucide, 'triangle-alert')
export const RotateCcw = /* @__PURE__ */ fromLucide(RotateCcwLucide, 'rotate-ccw')
export const ChevronRight = /* @__PURE__ */ fromLucide(ChevronRightLucide, 'chevron-right')
export const ShieldAlert = /* @__PURE__ */ fromLucide(ShieldAlertLucide, 'shield-alert')
export const Server = /* @__PURE__ */ fromLucide(ServerLucide, 'server')
export const DatabaseBackup = /* @__PURE__ */ fromLucide(DatabaseBackupLucide, 'database-backup')
export const Database = /* @__PURE__ */ fromLucide(DatabaseLucide, 'database')
export const Trash2 = /* @__PURE__ */ fromLucide(Trash2Lucide, 'trash-2')
export const UserPlus = /* @__PURE__ */ fromLucide(UserPlusLucide, 'user-plus')
export const Gift = /* @__PURE__ */ fromLucide(GiftLucide, 'gift')
export const Bug = /* @__PURE__ */ fromLucide(BugLucide, 'bug')
export const CircleX = /* @__PURE__ */ fromLucide(CircleXLucide, 'circle-x')
export const Hourglass = /* @__PURE__ */ fromLucide(HourglassLucide, 'hourglass')
export const PanelsTopLeft = /* @__PURE__ */ fromLucide(PanelsTopLeftLucide, 'panels-top-left')
export const Activity = /* @__PURE__ */ fromLucide(ActivityLucide, 'activity')
export const Pencil = /* @__PURE__ */ fromLucide(PencilLucide, 'pencil')
export const CalendarPlus = /* @__PURE__ */ fromLucide(CalendarPlusLucide, 'calendar-plus')
export const Wallet = /* @__PURE__ */ fromLucide(WalletLucide, 'wallet')
export const Wrench = /* @__PURE__ */ fromLucide(WrenchLucide, 'wrench')
export const Info = /* @__PURE__ */ fromLucide(InfoLucide, 'info')
export const CirclePause = /* @__PURE__ */ fromLucide(CirclePauseLucide, 'circle-pause')
export const MessagesSquare = /* @__PURE__ */ fromLucide(MessagesSquareLucide, 'messages-square')
export const ShoppingBag = /* @__PURE__ */ fromLucide(ShoppingBagLucide, 'shopping-bag')
