import { useRef, useState } from 'react'
import { CheckCircle2, Layers, Loader2, RotateCcw, ScanLine } from 'lucide-react'
import { GhostCapture } from '@/components/GhostCapture'
import { InspectionStage } from '@/components/InspectionStage'
import { ProofLines } from '@/components/ProofLines'
import { ProvenanceBadge, ToneBadge } from '@/components/badges'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useScrollEdges } from '@/hooks/useScrollEdges'
import { useWorkspace } from '@/hooks/useWorkspace'
import { formatUtc } from '@/lib/format'
import type { EvidenceView } from '@/lib/repo'
import { saveLiveCapture } from '@/lib/saveCapture'
import { cn } from '@/lib/utils'

export default function MoveOut() {
  const { ws, mutate } = useWorkspace()
  const roomStrip = useScrollEdges<HTMLDivElement>()
  const [roomId, setRoomId] = useState(ws.rooms[0]?.id ?? '')
  const [capturing, setCapturing] = useState<EvidenceView | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const stage = useRef<HTMLDivElement>(null)

  const baseline = ws.evidence.filter((e) => e.phase === 'move_in')
  const moveOutFor = (baselineId: string) =>
    ws.evidence.filter((e) => e.phase === 'move_out' && e.baselineItemId === baselineId).sort((a, b) => b.capturedAtUtc.localeCompare(a.capturedAtUtc))[0]
  const matched = baseline.filter((b) => moveOutFor(b.id))
  const selected = baseline.find((b) => b.id === selectedId)
  const selectedAfter = selected ? moveOutFor(selected.id) : undefined

  function select(id: string) {
    setSelectedId(id)
    // Bring the stage into view on narrow screens, where it sits below the list.
    requestAnimationFrame(() => {
      if (window.matchMedia?.('(max-width: 1023px)').matches) stage.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-[-0.02em]">Move-out comparison</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-ink-3">Pick a fixture. The move-in photo floats over your camera so the angle matches, then inspect the pair.</p>
        </div>
        <div className="min-w-40">
          <p className="figure text-right text-xs text-ink-3"><span className="text-ink">{matched.length}</span> / {baseline.length} matched</p>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-hairline" role="progressbar" aria-label="Fixtures matched" aria-valuemin={0} aria-valuemax={baseline.length} aria-valuenow={matched.length}>
            <div className="h-full bg-obsidian transition-[width] duration-150" style={{ width: `${baseline.length ? (matched.length / baseline.length) * 100 : 0}%` }} />
          </div>
        </div>
      </div>

      {baseline.length === 0 ? (
        <div className="rounded-xl border border-dashed border-strong bg-sheet p-6 text-center text-sm text-ink-2">
          There are no move-in photos to match yet. Add them in the Baseline step first.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
          <Tabs className="min-w-0" value={roomId} onValueChange={(v) => setRoomId(String(v))}>
            <TabsList ref={roomStrip} variant="line" aria-label="Rooms" className="scroll-strip h-auto w-full justify-start gap-0 overflow-x-auto border-b border-hairline p-0">
              {ws.rooms.map((r) => (
                <TabsTrigger key={r.id} value={r.id} className="h-11 min-w-fit flex-none rounded-none px-3.5 text-ink-3 data-active:text-ink group-data-[variant=line]/tabs-list:data-active:after:bg-signal">{r.name}</TabsTrigger>
              ))}
            </TabsList>
            {ws.rooms.map((r) => (
              <TabsContent key={r.id} value={r.id} className="mt-3 min-w-0">
                <ul className="grid grid-cols-1 gap-2">
                  {baseline.filter((b) => b.roomId === r.id).map((b) => {
                    const after = moveOutFor(b.id)
                    const active = b.id === selectedId
                    return (
                      <li
                        key={b.id}
                        className={cn('flex min-w-0 gap-3 rounded-xl border bg-sheet p-2.5 transition-colors duration-150', active ? 'border-ink' : 'border-hairline')}
                        data-testid="moveout-fixture"
                      >
                        {b.imageUrl ? <img src={b.imageUrl} alt={b.note || 'Move-in photo'} className="size-20 shrink-0 rounded-lg object-cover sm:size-[5.5rem]" /> : <div className="size-20 shrink-0 rounded-lg bg-muted" />}
                        <div className="grid min-w-0 flex-1 content-between gap-2">
                          <div className="min-w-0">
                            <h3 className="line-clamp-2 text-sm leading-snug font-semibold break-words">{b.note || 'Untitled fixture'}</h3>
                            {after ? (
                              <ToneBadge tone="emerald" className="mt-1"><CheckCircle2 aria-hidden /> Move-out matched</ToneBadge>
                            ) : (
                              <ToneBadge tone="amber" className="mt-1">No move-out photo yet</ToneBadge>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {after && (
                              <Button type="button" size="sm" variant={active ? 'default' : 'outline'} aria-current={active || undefined} onClick={() => select(b.id)}><ScanLine aria-hidden /> Compare</Button>
                            )}
                            <Button type="button" size="sm" variant={after ? 'ghost' : 'default'} onClick={() => setCapturing(b)}>
                              {after ? <RotateCcw aria-hidden /> : <Layers aria-hidden />} {after ? 'Retake' : 'Capture with ghost overlay'}
                            </Button>
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </TabsContent>
            ))}
          </Tabs>

          {/* Offsets clear the sticky site header (h-14 on phones, h-16 from sm). */}
          <div ref={stage} className="min-w-0 scroll-mt-[calc(4.5rem+env(safe-area-inset-top))] sm:scroll-mt-20 lg:sticky lg:top-20">
            {selected && selectedAfter ? (
              <PairPanel key={selectedAfter.id} before={selected} after={selectedAfter} />
            ) : (
              <div className="grid aspect-[4/3] place-items-center rounded-[20px] bg-obsidian p-6 text-center">
                <div className="max-w-xs">
                  <ScanLine className="mx-auto size-6 text-zinc-400" aria-hidden />
                  <p className="mt-2 text-sm font-semibold text-snow">Inspection stage</p>
                  <p className="mt-1 text-xs text-zinc-400">Choose Compare on a matched fixture, or capture one with the ghost overlay, to inspect it here.</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {capturing && (
        <GhostCaptureDialog
          key={capturing.id}
          fixture={capturing}
          previous={moveOutFor(capturing.id)}
          onClose={() => setCapturing(null)}
          onSaved={() => {
            select(capturing.id)
            setCapturing(null)
          }}
          save={(file, note) =>
            mutate(async (repo) => {
              const old = moveOutFor(capturing.id)
              await saveLiveCapture({ repo, file, roomId: capturing.roomId, phase: 'move_out', baselineItemId: capturing.id, note, tags: [] })
              if (old) await repo.removeEvidence(old.id)
            })
          }
        />
      )}
    </div>
  )
}

function GhostCaptureDialog({
  fixture,
  previous,
  onClose,
  onSaved,
  save,
}: {
  fixture: EvidenceView
  previous?: EvidenceView
  onClose: () => void
  onSaved: () => void
  save: (file: Blob, note: string) => Promise<{ ok: boolean }>
}) {
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [note, setNote] = useState(previous?.note ?? '')
  const [working, setWorking] = useState(false)

  async function use() {
    if (!photo) return
    setWorking(true)
    const out = await save(photo, note.trim())
    setWorking(false)
    if (out.ok) onSaved()
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-xl" data-testid="ghost-dialog">
        <DialogHeader>
          <DialogTitle>Ghost-overlay capture: {fixture.note || 'fixture'}</DialogTitle>
          <DialogDescription>Line the live view up with your move-in photo. It is hashed and timestamped when you use it.</DialogDescription>
        </DialogHeader>
        <GhostCapture baselineUrl={fixture.imageUrl} baselineAlt={`Move-in photo: ${fixture.note || 'fixture'}`} onChange={setPhoto} />
        <div className="grid gap-1.5">
          <Label htmlFor="condition-note">Condition at move-out</Label>
          <Textarea id="condition-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Same scuff as at move-in, nothing new." />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={!photo || working} onClick={() => void use()}>
            {working && <Loader2 className="animate-spin" aria-hidden />} {working ? 'Hashing and timestamping…' : 'Use this photo'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PairPanel({ before, after }: { before: EvidenceView; after: EvidenceView }) {
  const { mutate, busy } = useWorkspace()
  const [note, setNote] = useState(after.note)

  return (
    <section aria-labelledby="pair-heading" className="grid grid-cols-1 gap-3" data-testid="pair-panel">
      <div className="min-w-0">
        <p className="eyebrow">Inspecting</p>
        <h3 id="pair-heading" className="line-clamp-2 text-base font-semibold break-words">{before.note || 'Fixture'}</h3>
      </div>
      <InspectionStage before={before} after={after} alt={before.note || 'Fixture'} />
      <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-hairline bg-sheet md:grid-cols-2">
        <div className="grid min-w-0 content-start gap-2 border-b border-hairline p-3.5 md:border-r md:border-b-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-sm font-semibold">Move-in</h4>
            <span className="figure text-xs text-ink-3">{formatUtc(before.capturedAtUtc)}</span>
          </div>
          <ProvenanceBadge item={before} />
          <details className="text-xs">
            <summary className="cursor-pointer font-semibold text-ink select-none">Technical details (proof ID, SHA-256, time proof)</summary>
            <div className="mt-2"><ProofLines item={before} compact /></div>
          </details>
          {before.note && <p className="text-sm text-ink-2"><span className="text-ink-3">Condition:</span> {before.note}</p>}
        </div>
        <div className="grid min-w-0 content-start gap-2 p-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-sm font-semibold">Move-out</h4>
            <span className="figure text-xs text-ink-3">{formatUtc(after.capturedAtUtc)}</span>
          </div>
          <ProvenanceBadge item={after} />
          <details className="text-xs">
            <summary className="cursor-pointer font-semibold text-ink select-none">Technical details (proof ID, SHA-256, time proof)</summary>
            <div className="mt-2"><ProofLines item={after} compact /></div>
          </details>
          <div className="grid gap-1.5">
            <Label htmlFor="pair-note">Condition note</Label>
            <Textarea id="pair-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" className="w-fit" disabled={busy || note === after.note} onClick={() => void mutate((r) => r.updateEvidence(after.id, { note }))}>Save note</Button>
              {note === after.note && <span className="text-xs text-ink-3" aria-live="polite">No unsaved changes</span>}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
