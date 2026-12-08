import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { cn } from "@/lib/utils"

/**
 * shadcn slider on Base UI. `tone="dark"` is the variant used inside the obsidian photo bezel:
 * a zinc track, a signal-orange fill and a large white thumb that is easy to grab on touch screens.
 */
function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  tone = "default",
  'aria-label': ariaLabel,
  ...props
}: SliderPrimitive.Root.Props & { 'aria-label'?: string; tone?: "default" | "dark" }) {
  const _values = Array.isArray(value)
    ? value
    : Array.isArray(defaultValue)
      ? defaultValue
      : [min, max]
  const dark = tone === "dark"

  return (
    <SliderPrimitive.Root
      className={cn("data-horizontal:w-full data-vertical:h-full", className)}
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      thumbAlignment="edge"
      {...props}
    >
      <SliderPrimitive.Control className="relative flex w-full touch-none items-center py-2 select-none data-disabled:opacity-40 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col">
        <SliderPrimitive.Track
          data-slot="slider-track"
          className={cn(
            "relative grow overflow-hidden rounded-full select-none data-horizontal:h-1 data-horizontal:w-full data-vertical:h-full data-vertical:w-1",
            dark ? "bg-zinc-700" : "bg-zinc-200"
          )}
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className={cn("select-none data-horizontal:h-full data-vertical:w-full", dark ? "bg-signal" : "bg-obsidian")}
          />
        </SliderPrimitive.Track>
        {Array.from({ length: _values.length }, (_, index) => (
          <SliderPrimitive.Thumb
            data-slot="slider-thumb"
            aria-label={ariaLabel}
            key={index}
            className={cn(
              "relative block size-4 shrink-0 rounded-full border-2 transition-[box-shadow,transform] duration-150 select-none after:absolute after:-inset-3 focus-visible:outline-hidden active:scale-110 disabled:pointer-events-none disabled:opacity-50",
              dark
                ? "border-white bg-white focus-visible:ring-4 focus-visible:ring-signal/50"
                : "border-obsidian bg-white focus-visible:ring-4 focus-visible:ring-ink/15"
            )}
          />
        ))}
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }
