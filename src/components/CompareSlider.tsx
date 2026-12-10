import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ChevronsLeftRight, ImageOff } from 'lucide-react'
import { cn } from '@/lib/utils'

const clamp = (n: number) => Math.min(100, Math.max(0, n))

/**
 * Before/after comparison. Left of the handle shows the move-in photo, right shows move-out.
 * Drag, touch, or use the arrow keys (Shift for bigger steps, Home and End for the extremes).
 */
export function CompareSlider({
  beforeSrc,
  afterSrc,
  beforeLabel = 'Move-in',
  afterLabel = 'Move-out',
  alt,
  className,
  showLabels = true,
}: {
  beforeSrc: string
  afterSrc: string
  beforeLabel?: string
  afterLabel?: string
  alt: string
  className?: string
  /** Off when the surrounding PhotoStage shows the labels in its header, off the photo. */
  showLabels?: boolean
}) {
  const [pos, setPos] = useState(50)
  const box = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)

  if (!beforeSrc || !afterSrc) {
    return (
      <div className={cn('flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-xl bg-zinc-800 text-sm text-zinc-300', className)}>
        <ImageOff className="size-5" aria-hidden /> One of these photos is stored on another device.
      </div>
    )
  }

  function fromPointer(clientX: number) {
    const rect = box.current?.getBoundingClientRect()
    if (rect && rect.width > 0) setPos(clamp(((clientX - rect.left) / rect.width) * 100))
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 10 : 2
    const next: Record<string, number | undefined> = {
      ArrowLeft: pos - step,
      ArrowDown: pos - step,
      ArrowRight: pos + step,
      ArrowUp: pos + step,
      Home: 0,
      End: 100,
    }
    if (next[e.key] !== undefined) {
      e.preventDefault()
      setPos(clamp(next[e.key]!))
    }
  }

  const rounded = Math.round(pos)
  return (
    <div
      ref={box}
      className={cn('relative aspect-[4/3] w-full cursor-ew-resize touch-pan-y overflow-hidden rounded-xl bg-zinc-900 select-none', className)}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        dragging.current = true
        e.currentTarget.setPointerCapture?.(e.pointerId)
        fromPointer(e.clientX)
      }}
      onPointerMove={(e) => dragging.current && fromPointer(e.clientX)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
      data-testid="compare-slider"
    >
      <img src={afterSrc} alt={`${alt}: ${afterLabel}`} className="absolute inset-0 size-full object-cover" draggable={false} />
      <img
        src={beforeSrc}
        alt={`${alt}: ${beforeLabel}`}
        className="absolute inset-0 size-full object-cover"
        style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
        draggable={false}
      />
      {showLabels && <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-obsidian/85 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-snow uppercase">{beforeLabel}</span>}
      {showLabels && <span className="pointer-events-none absolute top-3 right-3 rounded-md bg-obsidian/85 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-snow uppercase">{afterLabel}</span>}

      <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-sheet" style={{ left: `${pos}%` }} />
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Compare ${beforeLabel} and ${afterLabel} photos`}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
        aria-valuetext={`${rounded}% ${beforeLabel}, ${100 - rounded}% ${afterLabel}`}
        onKeyDown={onKeyDown}
        className="absolute top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-sheet text-obsidian outline-none transition-[box-shadow,transform] duration-150 hover:scale-105 focus-visible:ring-4 focus-visible:ring-signal/70 active:scale-95"
        style={{ left: `${pos}%` }}
      >
        <ChevronsLeftRight className="size-5" aria-hidden />
      </div>
    </div>
  )
}
