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
 * One-click on/off: shadcn/ui's Switch (Radix: role="switch", aria-checked, Space and Enter), drawn as Welambot's,
 * soft and smooth. The 40 × 24 track lies almost flat in the surface; the 20px white knob rests on a soft, close
 * shadow, 2px from the track's edges. Pressed, it gives way like everything else that can be pressed (lib/press.ts:
 * a slight shrink at once) and a shade comes over it; let go, the knob slides across and eases gently into its
 * place (no bounce) while the brand blue fades in over the grey (or out of it), and the press eases back. Only
 * transform and opacity move (lib/motion.ts): the blue is a layer of its own, faded in and out. The track sits inside a
 * touch area 44px wide and as tall as the device's controls. Inside a form Radix adds a hidden checkbox after it
 * for native form events; the app does not use those, and index.css keeps that box out of the layout.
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
      className="wb-press group -me-0.5 inline-flex h-control w-11 shrink-0 items-center justify-center disabled:opacity-45"
    >
      <span
        data-round=""
        className="relative inline-flex h-6 w-10 items-center rounded-full bg-switch-off shadow-switch-track"
      >
        {/* On: the brand blue over the grey. */}
        <span
          aria-hidden="true"
          data-round=""
          className={cn('absolute inset-0 rounded-full bg-accent shadow-switch-track transition-opacity duration-(--motion-switch) ease-switch', checked ? 'opacity-100' : 'opacity-0')}
        />
        {/* Pressed: a shade over either, at once. */}
        <span aria-hidden="true" data-round="" className="absolute inset-0 rounded-full bg-black opacity-0 group-enabled:group-active:opacity-10" />
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className={cn(
            'absolute start-0.5 h-5 w-5 rounded-full bg-on-accent shadow-switch-knob transition-[translate] duration-(--motion-switch) ease-switch',
            checked && 'ltr:translate-x-4 rtl:-translate-x-4',
          )}
        />
      </span>
    </SwitchPrimitive.Root>
  )
}
