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
 * One-click on/off: shadcn/ui's Switch (Radix: role="switch", aria-checked, Space and Enter), drawn as Welambot's
 * and made to feel like a real one. The 40 × 24 track is cut a little into the surface; the white knob stands
 * above it on a soft shadow. Under a finger or the pointer the knob widens towards where it will go; let go, it
 * runs across, a hair past its place, and settles, while the track's colour turns (blue on, grey off). The track
 * sits inside a touch area 44px wide and as tall as the device's controls. Inside a form Radix adds a hidden
 * checkbox after it for native form events; the app does not use those, and index.css keeps that box out of the
 * layout.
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
      // The 44px touch area is wider than the 40px track; pulling the end edge in by half the difference
      // lines the track up with the content edge of the row it ends.
      className="group -me-0.5 inline-flex h-control w-11 shrink-0 items-center justify-center disabled:opacity-45"
    >
      <span
        data-round=""
        className={cn('relative inline-flex h-6 w-10 items-center rounded-full shadow-switch-track transition-colors duration-200 ease-out', checked ? 'bg-accent' : 'bg-switch-off')}
      >
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className={cn(
            'absolute start-0.5 h-5 w-5 rounded-full bg-on-accent shadow-switch-knob transition-[translate,width] duration-200 ease-switch group-enabled:group-active:w-6',
            checked && 'ltr:translate-x-4 rtl:-translate-x-4 group-enabled:group-active:ltr:translate-x-3 group-enabled:group-active:rtl:-translate-x-3',
          )}
        />
      </span>
    </SwitchPrimitive.Root>
  )
}
