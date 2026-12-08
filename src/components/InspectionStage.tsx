import { useState } from 'react'
import { Columns2, Layers, SlidersHorizontal } from 'lucide-react'
import { CompareSlider } from '@/components/CompareSlider'
import { AlignmentGuides, PhotoStage, StagePill } from '@/components/PhotoStage'
import { Slider } from '@/components/ui/slider'
import { GHOST_DEFAULT, GHOST_MAX, GHOST_MIN } from '@/components/GhostCapture'
import type { EvidenceView } from '@/lib/repo'

export type InspectionMode = 'ghost' | 'side' | 'slider'

/** Inspect a matched pair three ways inside the obsidian bezel. Defaults to the before/after slider. */
export function InspectionStage({ before, after, alt }: { before: EvidenceView; after: EvidenceView; alt: string }) {
  const [mode, setMode] = useState<InspectionMode>('slider')
  const [opacity, setOpacity] = useState(GHOST_DEFAULT)
  const missing = !before.imageUrl || !after.imageUrl

  return (
    <PhotoStage
      controls={
        <StagePill
          label="Inspection mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'ghost', label: 'Ghost Overlay', short: 'Ghost', icon: <Layers aria-hidden /> },
            { value: 'side', label: 'Side-by-Side', short: 'Side', icon: <Columns2 aria-hidden /> },
            { value: 'slider', label: 'Before/After Slider', short: 'Slider', icon: <SlidersHorizontal aria-hidden /> },
          ]}
        />
      }
      footer={
        mode === 'ghost' ? (
          <div className="grid gap-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-200">Move-in ghost opacity</span>
              <output className="figure text-zinc-300">{opacity}%</output>
            </div>
            <Slider
              tone="dark"
              aria-label="Inspection ghost opacity"
              min={GHOST_MIN}
              max={GHOST_MAX}
              step={1}
              value={[opacity]}
              onValueChange={(v) => setOpacity(Array.isArray(v) ? v[0] : (v as number))}
            />
          </div>
        ) : mode === 'slider' ? (
          <p className="text-[11px] text-zinc-400">Drag the handle, or focus it and use <kbd className="figure rounded border border-zinc-700 px-1">←</kbd> <kbd className="figure rounded border border-zinc-700 px-1">→</kbd> (hold Shift for bigger steps).</p>
        ) : (
          <p className="text-[11px] text-zinc-400">Move-in on the left, move-out on the right, same framing.</p>
        )
      }
    >
      {missing ? (
        <CompareSlider beforeSrc={before.imageUrl} afterSrc={after.imageUrl} alt={alt} />
      ) : mode === 'slider' ? (
        <CompareSlider beforeSrc={before.imageUrl} afterSrc={after.imageUrl} alt={alt} className="rounded-none" />
      ) : mode === 'side' ? (
        <div className="grid grid-cols-2 gap-1 bg-obsidian">
          {[{ item: before, label: 'Move-in' }, { item: after, label: 'Move-out' }].map(({ item, label }) => (
            <figure key={label} className="relative aspect-[4/3] bg-zinc-800">
              <img src={item.imageUrl} alt={`${alt}: ${label}`} className="size-full object-cover" />
              <figcaption className="absolute top-2 left-2 rounded-md bg-obsidian/85 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-paper uppercase">{label}</figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div className="relative aspect-[4/3] bg-zinc-800" data-testid="inspection-ghost">
          <img src={after.imageUrl} alt={`${alt}: Move-out`} className="absolute inset-0 size-full object-cover" />
          <img src={before.imageUrl} alt="" aria-hidden className="pointer-events-none absolute inset-0 size-full object-cover transition-opacity duration-150" style={{ opacity: opacity / 100 }} />
          <AlignmentGuides />
          <span className="figure pointer-events-none absolute top-3 left-3 rounded-md bg-obsidian/85 px-2 py-0.5 text-[11px] text-paper">Move-in ghost at {opacity}%</span>
        </div>
      )}
    </PhotoStage>
  )
}
