// Icons from Lucide (https://lucide.dev), through the lucide-react package (ISC licence, see THIRD_PARTY_NOTICES.md).
// The icons only the Orders screen and the template editor's paid parts use: kept apart from icons.tsx, so they
// come with those downloads and not with the first one.
import {
  ArrowDown as ArrowDownLucide,
  ArrowUp as ArrowUpLucide,
  ClipboardList as ClipboardListLucide,
  Copy as CopyLucide,
  Download as DownloadLucide,
  Lock as LockLucide,
  MapPin as MapPinLucide,
  MessageCircleQuestionMark as MessageCircleQuestionMarkLucide,
  Mic as MicLucide,
  Pause as PauseLucide,
  Phone as PhoneLucide,
  Square as SquareLucide,
  Upload as UploadLucide,
} from 'lucide-react'
import { fromLucide } from './icons'

export const Phone = /* @__PURE__ */ fromLucide(PhoneLucide, 'phone')
export const Copy = /* @__PURE__ */ fromLucide(CopyLucide, 'copy')
export const Download = /* @__PURE__ */ fromLucide(DownloadLucide, 'download')
export const MapPin = /* @__PURE__ */ fromLucide(MapPinLucide, 'map-pin')
export const Lock = /* @__PURE__ */ fromLucide(LockLucide, 'lock')
export const MessageCircleQuestion = /* @__PURE__ */ fromLucide(MessageCircleQuestionMarkLucide, 'message-circle-question')
export const ClipboardList = /* @__PURE__ */ fromLucide(ClipboardListLucide, 'clipboard-list')

// The message composer's: recording and listening to a voice, moving a part up or down, uploading an audio file.
export const Mic = /* @__PURE__ */ fromLucide(MicLucide, 'mic')
export const Pause = /* @__PURE__ */ fromLucide(PauseLucide, 'pause')
export const Square = /* @__PURE__ */ fromLucide(SquareLucide, 'square')
export const ArrowUp = /* @__PURE__ */ fromLucide(ArrowUpLucide, 'arrow-up')
export const ArrowDown = /* @__PURE__ */ fromLucide(ArrowDownLucide, 'arrow-down')
export const Upload = /* @__PURE__ */ fromLucide(UploadLucide, 'upload')
