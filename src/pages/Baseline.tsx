import { useState } from 'react'
import { ArrowRight, Camera, History, ImagePlus } from 'lucide-react'
import { ToneBadge } from '@/components/badges'
import { EvidenceCard } from '@/components/EvidenceCard'
import { LiveCaptureDialog } from '@/components/LiveCaptureDialog'
import { RetroImportDialog } from '@/components/RetroImportDialog'
import { DocumentsPanel } from '@/components/DocumentsPanel'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { useWorkspace } from '@/hooks/useWorkspace'
import { PROVENANCE_LABELS } from '@/lib/provenance'
import { cn } from '@/lib/utils'

/** Protect mode, step 1: photos of each room at move-in, plus the documents from the start of the tenancy. */
export default function Baseline() {
  return (
    <div className="grid grid-cols-1 gap-8">
      <PhotoEvidence variant="protect" />
      <DocumentsPanel intro="Your rental agreement and the receipt for the deposit you paid." />
    </div>
  )
}

/**
 * Photos by room. Protect: live capture first. Dispute: importing photos you already have comes first,
 * because a tenant answering deductions usually cannot go back and take move-in photos.
 */
export function PhotoEvidence({ variant }: { variant: 'protect' | 'dispute' }) {
  const { ws } = useWorkspace()
  const [roomId, setRoomId] = useState(ws.rooms[0]?.id ?? '')
  const [live, setLive] = useState(false)
  const [retro, setRetro] = useState(false)
  const baseline = ws.evidence.filter((e) => e.phase === 'move_in' && (e.kind ?? 'photo') === 'photo')
  const room = ws.rooms.find((r) => r.id === roomId) ?? ws.rooms[0]
  const tier2 = baseline.filter((e) => e.provenance === 'retro_exif' || e.provenance === 'retro_manual').length

  return (
    <div className="grid grid-cols-1 gap-6">
      <section aria-labelledby="baseline-heading" className="grid grid-cols-1 gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 id="baseline-heading" className="text-xl font-bold tracking-[-0.02em]">{variant === 'protect' ? 'Move-in photos' : 'Photos you already have'}</h2>
            <p className="mt-0.5 text-sm text-ink-3">
              <span className="figure text-ink-2">{baseline.length}</span> photo{baseline.length === 1 ? '' : 's'} across <span className="figure text-ink-2">{ws.rooms.length}</span> rooms
              {tier2 > 0 && <> · <span className="figure text-ink-2">{tier2}</span> self-reported</>}
            </p>
          </div>
        </div>

        {/* Two distinct upload paths. Tier 1 is the primary action; Tier 2 is the honest fallback. */}
        {variant === 'dispute' && (
          <p className="max-w-2xl text-sm text-ink-3">Photos from when you moved in, even from your camera roll or a chat, help answer charges for damage that was already there. They are labelled as self-reported, because their dates come from the file or from you.</p>
        )}
        {/* Grid order puts importing first for disputes; the reading order follows it. */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className={cn('flex min-w-0 flex-col gap-3 rounded-xl border border-hairline bg-sheet p-4', variant === 'dispute' && 'order-2')}>
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-obsidian text-snow"><Camera className="size-4" aria-hidden /></span>
              <div className="min-w-0">
                <p className="figure text-[11px] text-ink-3">Tier 1 · recommended</p>
                <h3 className="text-sm font-semibold">Capture now, sealed on the spot</h3>
                <p className="mt-0.5 text-xs text-ink-3">SHA-256 in your browser, then an RFC 3161 timestamp from an independent time authority.</p>
              </div>
            </div>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
              <ToneBadge tone="emerald">{PROVENANCE_LABELS.live_tsa}</ToneBadge>
              <Button type="button" onClick={() => setLive(true)} disabled={!room}><Camera aria-hidden /> Live capture (Tier 1)</Button>
            </div>
          </div>
          <div className={cn('flex min-w-0 flex-col gap-3 rounded-xl border border-dashed border-amber-300 bg-amber-50/40 p-4', variant === 'dispute' && 'order-1')}>
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-amber-300 bg-sheet text-amber-900"><History className="size-4" aria-hidden /></span>
              <div className="min-w-0">
                <p className="figure text-[11px] text-amber-900">Tier 2 · retroactive</p>
                <h3 className="text-sm font-semibold">Already moved in? Import your photos</h3>
                <p className="mt-0.5 text-xs text-ink-3">Keeps each photo’s own EXIF date, always labelled as self-reported.</p>
              </div>
            </div>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
              <ToneBadge tone="amber">{PROVENANCE_LABELS.retro_exif}</ToneBadge>
              <Button type="button" variant="outline" onClick={() => setRetro(true)} disabled={!room}><History aria-hidden /> I already moved in (Tier 2)</Button>
            </div>
          </div>
        </div>

        <Tabs className="min-w-0" value={room?.id} onValueChange={(v) => setRoomId(String(v))}>
          <TabsList variant="line" className="scroll-strip h-auto w-full justify-start gap-0 overflow-x-auto border-b border-hairline p-0">
            {ws.rooms.map((r) => {
              const count = baseline.filter((e) => e.roomId === r.id).length
              return (
                <TabsTrigger key={r.id} value={r.id} className="h-11 min-w-fit flex-none rounded-none px-3.5 text-ink-3 data-active:text-ink group-data-[variant=line]/tabs-list:data-active:after:bg-signal">
                  {r.name} <span className="figure ml-1.5 rounded-md border border-hairline bg-sheet px-1.5 text-[11px] text-ink-2">{count}</span>
                </TabsTrigger>
              )
            })}
          </TabsList>

          {ws.rooms.map((r) => {
            const items = baseline.filter((e) => e.roomId === r.id)
            return (
              <TabsContent key={r.id} value={r.id} className="mt-4 min-w-0">
                <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => (
                    <li key={item.id} className="min-w-0"><EvidenceCard item={item} /></li>
                  ))}
                  <li className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setLive(true)}
                      className="group flex h-full min-h-44 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-strong bg-paper p-4 text-sm font-semibold text-ink-2 transition-colors duration-150 hover:border-ink hover:bg-sheet hover:text-ink"
                    >
                      <ImagePlus className="size-5" aria-hidden /> Add a fixture photo to {r.name}
                      <span className="flex items-center gap-1 text-xs font-medium text-ink-3">Tier 1 live capture <ArrowRight className="size-3 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden /></span>
                    </button>
                  </li>
                </ul>
              </TabsContent>
            )
          })}
        </Tabs>
      </section>

      {room && <LiveCaptureDialog open={live} onOpenChange={setLive} roomId={room.id} roomName={room.name} />}
      {room && <RetroImportDialog open={retro} onOpenChange={setRetro} defaultRoomId={room.id} />}
    </div>
  )
}
