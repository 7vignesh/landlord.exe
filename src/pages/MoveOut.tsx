import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Layers, Loader2, RotateCcw, ScanLine } from 'lucide-react'
import { CompareSlider } from '@/components/CompareSlider'
import { GhostCapture } from '@/components/GhostCapture'
import { ProofLines } from '@/components/ProofLines'
import { ProvenanceBadge, ToneBadge } from '@/components/badges'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useWorkspace } from '@/hooks/useWorkspace'
import { formatUtc } from '@/lib/format'
import type { EvidenceView } from '@/lib/repo'
import { saveLiveCapture } from '@/lib/saveCapture'

export default function MoveOut() {
  const { ws, mutate } = useWorkspace()
  const [roomId, setRoomId] = useState(ws.rooms[0]?.id ?? '')
  const [capturing, setCapturing] = useState<EvidenceView | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const panel = useRef<HTMLDivElement>(null)

  const baseline = ws.evidence.filter((e) => e.phase === 'move_in')
  const moveOutFor = (baselineId: string) => ws.evidence.filter((e) => e.phase === 'move_out' && e.baselineItemId === baselineId).sort((a, b) => b.capturedAtUtc.localeCompare(a.capturedAtUtc))[0]
  const captured = baseline.filter((b) => moveOutFor(b.id)).length
  const selected = baseline.find((b) => b.id === selectedId)
  const selectedAfter = selected ? moveOutFor(selected.id) : undefined

  useEffect(() => {
    if (selectedAfter) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [selectedAfter?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid grid-cols-1 gap-4">
      <section className="grid gap-1">
        <h2 className="text-lg font-semibold text-slate-900">Move-out photos</h2>
        <p className="text-sm text-slate-600">
          Pick a fixture. Your move-in photo floats over the camera so you can match the exact angle. {captured} of {baseline.length} matched.
        </p>
      </section>

      {baseline.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-700">
          There are no move-in photos to match yet. Add them on the Move-In tab first.
        </div>
      ) : (
        <Tabs className="min-w-0" value={roomId} onValueChange={(v) => setRoomId(String(v))}>
          <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto p-1">
            {ws.rooms.map((r) => (
              <TabsTrigger key={r.id} value={r.id} className="h-9 min-w-fit flex-none px-3">{r.name}</TabsTrigger>
            ))}
          </TabsList>
          {ws.rooms.map((r) => (
            <TabsContent key={r.id} value={r.id} className="mt-3 min-w-0">
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {baseline.filter((b) => b.roomId === r.id).map((b) => {
                  const after = moveOutFor(b.id)
                  return (
                    <li key={b.id} className="flex min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-3" data-testid="moveout-fixture">
                      {b.imageUrl ? <img src={b.imageUrl} alt={b.note || 'Move-in photo'} className="size-20 shrink-0 rounded-lg object-cover sm:size-24" /> : <div className="size-20 shrink-0 rounded-lg bg-slate-100" />}
                      <div className="grid min-w-0 flex-1 content-between gap-2">
                        <div className="min-w-0">
                          <h3 className="line-clamp-2 text-sm font-semibold break-words text-slate-900">{b.note || 'Untitled fixture'}</h3>
                          {after ? (
                            <ToneBadge tone="emerald" className="mt-1"><CheckCircle2 aria-hidden /> Move-out matched</ToneBadge>
                          ) : (
                            <ToneBadge tone="amber" className="mt-1">No move-out photo yet</ToneBadge>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {after && (
                            <Button type="button" size="sm" variant="outline" onClick={() => setSelectedId(b.id)}><ScanLine aria-hidden /> Compare</Button>
                          )}
                          <Button type="button" size="sm" onClick={() => setCapturing(b)}>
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
      )}

      <div ref={panel} className="scroll-mt-4">
        {selected && selectedAfter ? (
          <PairPanel before={selected} after={selectedAfter} />
        ) : baseline.length > 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-600">
            Capture or compare a fixture to see the before/after slider here.
          </p>
        ) : null}
      </div>

      {capturing && (
        <GhostCaptureDialog
          key={capturing.id}
          fixture={capturing}
          previous={moveOutFor(capturing.id)}
          onClose={() => setCapturing(null)}
          onSaved={() => {
            setSelectedId(capturing.id)
            setCapturing(null)
          }}
          save={(file, note) =>
            mutate(async (repo) => {
              await saveLiveCapture({ repo, file, roomId: capturing.roomId, phase: 'move_out', baselineItemId: capturing.id, note, tags: [] })
              const old = moveOutFor(capturing.id)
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
          <DialogDescription>Line the live view up with your move-in photo. The photo is hashed and timestamped when you use it.</DialogDescription>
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
  useEffect(() => setNote(after.note), [after.id, after.note])

  return (
    <section aria-labelledby="pair-heading" className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4" data-testid="pair-panel">
      <div>
        <h3 id="pair-heading" className="text-base font-semibold text-slate-900">Before / After: {before.note || 'fixture'}</h3>
        <p className="text-sm text-slate-600">Drag the handle, or focus it and use the arrow keys.</p>
      </div>
      <CompareSlider beforeSrc={before.imageUrl} afterSrc={after.imageUrl} alt={before.note || 'Fixture'} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="grid content-start gap-2 rounded-lg bg-slate-50 p-3">
          <h4 className="text-sm font-semibold text-slate-900">Move-in · {formatUtc(before.capturedAtUtc)}</h4>
          <ProvenanceBadge item={before} />
          <ProofLines item={before} />
          {before.note && <p className="text-sm text-slate-700">Condition: {before.note}</p>}
        </div>
        <div className="grid content-start gap-2 rounded-lg bg-slate-50 p-3">
          <h4 className="text-sm font-semibold text-slate-900">Move-out · {formatUtc(after.capturedAtUtc)}</h4>
          <ProvenanceBadge item={after} />
          <ProofLines item={after} />
          <div className="grid gap-1.5">
            <Label htmlFor="pair-note">Condition note</Label>
            <Textarea id="pair-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            <Button type="button" size="sm" variant="outline" className="w-fit" disabled={busy || note === after.note} onClick={() => void mutate((r) => r.updateEvidence(after.id, { note }))}>Save note</Button>
          </div>
        </div>
      </div>
    </section>
  )
}
