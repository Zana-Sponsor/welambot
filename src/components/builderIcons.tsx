// Icons from Lucide (https://lucide.dev), through the lucide-react package (ISC licence, see THIRD_PARTY_NOTICES.md).
// The icons only the message builder uses (its parts, the voice recorder, the lock on the paid plans' parts): kept
// apart from icons.tsx, so they come with its download and not with the first one.
import { ArrowDown as ArrowDownLucide, Lock as LockLucide, Mic as MicLucide, Pause as PauseLucide, Square as SquareLucide, Upload as UploadLucide } from 'lucide-react'
import { fromLucide } from './icons'

// The up arrow is shared with the back-to-top button (icons.tsx); the message builder's parts move up with it.
export { ArrowUp } from './icons'

export const Lock = /* @__PURE__ */ fromLucide(LockLucide, 'lock')

// The message composer's: recording and listening to a voice, moving a part up or down, uploading an audio file.
export const Mic = /* @__PURE__ */ fromLucide(MicLucide, 'mic')
export const Pause = /* @__PURE__ */ fromLucide(PauseLucide, 'pause')
export const Square = /* @__PURE__ */ fromLucide(SquareLucide, 'square')
export const ArrowDown = /* @__PURE__ */ fromLucide(ArrowDownLucide, 'arrow-down')
export const Upload = /* @__PURE__ */ fromLucide(UploadLucide, 'upload')
