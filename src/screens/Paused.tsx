import { Link } from '../app/router'
import { useSettings } from '../app/settings'
import { Send, Wrench } from '../components/icons'
import { buttonClass } from '../components/ui'
import { TELEGRAM_URL } from '../data/catalog'
import { PublicHeader } from '../shell/PublicHeader'

/*
 * What customers see while an admin has paused a screen (it is being worked on) or closed the whole app: a
 * calm page that says what is happening, in the admin's words when there are some, and where to go meanwhile.
 */

/** The notice itself: the mark, the title, the words, and the way out (home, and support on Telegram). */
export function PausedNotice({ title, body, home = true }: { title: string; body: string; home?: boolean }) {
  const { t } = useSettings()
  return (
    <div data-qa="paused-screen" className="mx-auto flex max-w-[520px] flex-col items-center px-2 py-12 text-center sm:py-20">
      <span aria-hidden="true" data-round="" className="flex size-28 items-center justify-center rounded-pill border border-line bg-surface shadow-card">
        <span data-round="" className="flex size-20 items-center justify-center rounded-pill bg-tint">
          <Wrench size={34} className="text-icon" />
        </span>
      </span>
      <h1 id="screen-title" tabIndex={-1} className="mt-7 text-balance text-display-sm text-fg outline-none">
        {title}
      </h1>
      <p role="status" className="mt-2 text-body text-fg-2">
        <bdi>{body}</bdi>
      </p>
      <div className="mt-7 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
        {home && (
          <Link to="/home" data-qa="paused-home" className={buttonClass('primary', 'h-12 px-6 text-body')}>
            {t.paused.home}
          </Link>
        )}
        <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" data-qa="paused-support" className={buttonClass('secondary', 'h-12 px-6 text-body')}>
          <Send size={18} className="text-icon" />
          {t.paused.support}
        </a>
      </div>
    </div>
  )
}

/** The whole app while it is closed: the page frame (logo, language) and the notice, with the admin's message. */
export function ClosedScreen({ message }: { message: string }) {
  const { t } = useSettings()
  return (
    <div data-qa="app-closed-screen" className="flex min-h-dvh flex-col bg-bg">
      <PublicHeader />
      <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center px-4 outline-none">
        <PausedNotice title={t.appClosed.title} body={message || t.appClosed.body} home={false} />
      </main>
    </div>
  )
}
