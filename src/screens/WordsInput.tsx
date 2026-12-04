import { useId, useState, type KeyboardEvent } from 'react'
import { useSettings } from '../app/settings'
import { X } from '../components/icons'
import { shopText } from '../i18n/shop'
import { cx } from '../lib/cx'

/** At most this many words, and this long (letters), unless the list says otherwise. */
const WORDS_MAX = 40
const WORD_MAX = 40

/** Words as chips: typed and added (Enter, a comma or the button), removed with their X. */
export function WordsInput({
  label,
  hint,
  value,
  onChange,
  error,
  max = WORDS_MAX,
  maxLength = WORD_MAX,
  qa,
}: {
  label: string
  hint?: string
  value: string[]
  onChange: (value: string[]) => void
  error?: string
  max?: number
  maxLength?: number
  qa: string
}) {
  const { lang } = useSettings()
  const w = shopText[lang]
  const [draft, setDraft] = useState('')
  const id = useId()
  const add = () => {
    const words = draft
      .split(/[,،\n]/)
      .map((word) => word.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
    if (!words.length) return
    const next = [...value]
    for (const word of words) if (!next.some((kept) => kept.toLowerCase() === word.toLowerCase()) && next.length < max) next.push([...word].slice(0, maxLength).join(''))
    onChange(next)
    setDraft('')
  }
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',' || event.key === '،') {
      event.preventDefault()
      add()
    } else if (event.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1))
  }
  return (
    <div data-qa={qa} className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label text-fg">
        {label}
      </label>
      <div className={cx('flex flex-wrap items-center gap-1.5 rounded-control border bg-surface p-1.5', error ? 'border-danger' : 'border-line-strong')}>
        {/* Each word is its own button: a tap takes it out (its X says so). */}
        {value.map((word, index) => (
          <button
            key={`${word}-${index}`}
            type="button"
            aria-label={w.removeWord(word)}
            onClick={() => onChange(value.filter((_, at) => at !== index))}
            data-qa="word"
            className="inline-flex h-control max-w-full items-center gap-1.5 rounded-control bg-tint ps-3.5 pe-2.5 text-label text-accent-text transition-colors duration-100 hover:bg-line"
          >
            <bdi className="min-w-0 break-words">{word}</bdi>
            <X size={16} className="shrink-0" />
          </button>
        ))}
        <span className="flex min-w-40 flex-1 items-center gap-1">
          <input
            id={id}
            value={draft}
            dir="auto"
            maxLength={maxLength}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKey}
            onBlur={add}
            placeholder={w.newWord}
            aria-invalid={Boolean(error)}
            disabled={value.length >= max}
            data-qa="word-input"
            className="h-control min-w-0 flex-1 bg-transparent px-2 text-label text-fg outline-none placeholder:text-fg-3"
          />
          <button type="button" onClick={add} disabled={!draft.trim()} data-qa="word-add" className="inline-flex h-control shrink-0 items-center rounded-control px-3 text-label text-accent-text hover:bg-tint disabled:opacity-45">
            {w.addWord}
          </button>
        </span>
      </div>
      {hint && <p className="text-caption text-fg-3">{hint}</p>}
      {error && (
        <p role="alert" className="text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
