import { Switch as SwitchPrimitive } from 'radix-ui'
import { cn } from '../../lib/utils'

interface SwitchProps {
  checked: boolean
  onChange: () => void
  label: string
  disabled?: boolean
  qa?: string
}

/**
 * One-click on/off: shadcn/ui's Switch (Radix: role="switch", aria-checked, Space and Enter), drawn as Welambot's.
 * The visible 46 × 26 track sits inside a 56 × 44 touch area. Inside a form Radix adds a hidden checkbox after
 * it for native form events; the app does not use those, and index.css keeps that box out of the layout.
 */
export function Switch({ checked, onChange, label, disabled, qa }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={() => onChange()}
      aria-label={label}
      disabled={disabled}
      data-qa={qa}
      data-slot="switch"
      // The 56×44 touch area is wider than the 46px track; pulling the end edge in by the difference
      // lines the track up with the content edge of the row it ends.
      className="group -me-[5px] inline-flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-45"
    >
      <span
        data-round=""
        className={cn(
          'relative inline-flex h-[26px] w-[46px] items-center rounded-full border-2 transition-colors duration-150',
          checked ? 'border-accent bg-accent' : 'border-switch-off bg-surface',
        )}
      >
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className={cn(
            'absolute start-[3px] size-4 rounded-full transition-transform duration-150 ease-soft',
            checked ? 'bg-on-accent ltr:translate-x-5 rtl:-translate-x-5' : 'bg-switch-off',
          )}
        />
      </span>
    </SwitchPrimitive.Root>
  )
}
