import { useState } from 'react'
import { Camera, History, ImagePlus } from 'lucide-react'
import { ToneBadge } from '@/components/badges'
import { EvidenceCard } from '@/components/EvidenceCard'
import { LiveCaptureDialog } from '@/components/LiveCaptureDialog'
import { RetroImportDialog } from '@/components/RetroImportDialog'
import { ShareStatusBar } from '@/components/ShareStatusBar'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { useWorkspace } from '@/hooks/useWorkspace'
import { PROVENANCE_LABELS } from '@/lib/provenance'

export default function Baseline() {
  const { ws } = useWorkspace()
  const [roomId, setRoomId] = useState(ws.rooms[0]?.id ?? '')
  const [live, setLive] = useState(false)
  const [retro, setRetro] = useState(false)
  const baseline = ws.evidence.filter((e) => e.phase === 'move_in')
  const room = ws.rooms.find((r) => r.id === roomId) ?? ws.rooms[0]

  return (
    <div className="grid grid-cols-1 gap-4">
      <ShareStatusBar />

      <section aria-labelledby="baseline-heading" className="grid grid-cols-1 gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="baseline-heading" className="text-lg font-semibold text-slate-900">Move-in baseline</h2>
            <p className="text-sm text-slate-600">{baseline.length} photo{baseline.length === 1 ? '' : 's'} across {ws.rooms.length} rooms. Add what you find, room by room.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => setLive(true)} disabled={!room}><Camera aria-hidden /> Live capture (Tier 1)</Button>
            <Button type="button" variant="outline" onClick={() => setRetro(true)} disabled={!room}><History aria-hidden /> I already moved in (Tier 2)</Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-xs" aria-label="Evidence labels">
          <ToneBadge tone="emerald">{PROVENANCE_LABELS.live_tsa}</ToneBadge>
          <ToneBadge tone="slate">{PROVENANCE_LABELS.live_chain}</ToneBadge>
          <ToneBadge tone="amber">{PROVENANCE_LABELS.retro_exif}</ToneBadge>
        </div>

        <Tabs className="min-w-0" value={room?.id} onValueChange={(v) => setRoomId(String(v))}>
          <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto p-1">
            {ws.rooms.map((r) => {
              const count = baseline.filter((e) => e.roomId === r.id).length
              return (
                <TabsTrigger key={r.id} value={r.id} className="h-9 min-w-fit flex-none px-3">
                  {r.name} <span className="ml-1 rounded-full bg-slate-200 px-1.5 text-xs text-slate-800">{count}</span>
                </TabsTrigger>
              )
            })}
          </TabsList>

          {ws.rooms.map((r) => {
            const items = baseline.filter((e) => e.roomId === r.id)
            return (
              <TabsContent key={r.id} value={r.id} className="mt-3 min-w-0">
                <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => (
                    <li key={item.id} className="min-w-0"><EvidenceCard item={item} /></li>
                  ))}
                  <li>
                    <button
                      type="button"
                      onClick={() => setLive(true)}
                      className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white p-4 text-sm font-medium text-slate-700 hover:border-emerald-400"
                    >
                      <ImagePlus className="size-6" aria-hidden /> Add a fixture photo to {r.name}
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
