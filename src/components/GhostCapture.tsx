import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Columns2, ImagePlus, Layers, RotateCcw, Video } from 'lucide-react'
import { AlignmentGuides, PhotoStage, StagePill } from '@/components/PhotoStage'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { useObjectUrl } from '@/hooks/useObjectUrl'

export const GHOST_MIN = 0
export const GHOST_MAX = 85
export const GHOST_DEFAULT = 40

/**
 * Ghost-overlay capture. The move-in photo floats over the live camera (or a chosen photo) at an
 * adjustable opacity, so the move-out shot can be lined up with the same angle. The caller decides
 * what to do with the photo (hash, timestamp, save).
 */
export function GhostCapture({
  baselineUrl,
  baselineAlt,
  onChange,
}: {
  baselineUrl: string
  baselineAlt: string
  /** Called whenever the tenant picks or takes a photo (and with null when they retake). */
  onChange: (photo: Blob | null) => void
}) {
  const [opacity, setOpacity] = useState(GHOST_DEFAULT)
  const [layout, setLayout] = useState<'overlay' | 'side'>('overlay')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [previewUrl, setPreviewBlob] = useObjectUrl()
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const stopCamera = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    setCameraOn(false)
  }, [])

  useEffect(() => stopCamera, [stopCamera])

  function choose(next: Blob | null) {
    setPhoto(next)
    setPreviewBlob(next)
    onChange(next)
  }

  async function startCamera() {
    setCameraError(null)
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('This browser cannot open the camera here. Upload a photo instead.')
      return
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      stream.current = s
      choose(null)
      setCameraOn(true)
      // The <video> mounts on the next render.
      requestAnimationFrame(() => {
        if (video.current) {
          video.current.srcObject = s
          void video.current.play().catch(() => undefined)
        }
      })
    } catch {
      setCameraError('Camera access was blocked or is unavailable. Upload a photo instead.')
    }
  }

  function takePhoto() {
    const v = video.current
    if (!v || !v.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    canvas.getContext('2d')?.drawImage(v, 0, 0)
    canvas.toBlob((blob) => {
      if (blob) {
        stopCamera()
        choose(blob)
      }
    }, 'image/jpeg', 0.92)
  }

  const showOverlay = layout === 'overlay'
  const live = cameraOn ? (
    <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover" aria-label="Live camera preview" />
  ) : previewUrl ? (
    <img src={previewUrl} alt="Your move-out photo" className="absolute inset-0 size-full object-cover" />
  ) : null

  return (
    <div className="grid grid-cols-1 gap-3" data-testid="ghost-capture">
      <PhotoStage
        header={
          showOverlay ? (
            <div className="flex flex-wrap justify-between gap-x-2"><span>Move-out view</span><span className="figure normal-case tracking-normal">Move-in ghost at {opacity}%</span></div>
          ) : (
            <div className="grid grid-cols-2 gap-1" aria-hidden><span>Move-in</span><span>Move-out</span></div>
          )
        }
        controls={
          <StagePill
            label="Capture layout"
            value={layout}
            onChange={setLayout}
            options={[
              { value: 'overlay', label: 'Overlay', icon: <Layers aria-hidden /> },
              { value: 'side', label: 'Side by side', icon: <Columns2 aria-hidden /> },
            ]}
          />
        }
        footer={
          <div className="grid gap-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-200">Ghost opacity</span>
              <output className="figure text-zinc-300">{opacity}%</output>
            </div>
            <Slider
              tone="dark"
              aria-label="Ghost overlay opacity"
              min={GHOST_MIN}
              max={GHOST_MAX}
              step={1}
              value={[opacity]}
              disabled={!showOverlay}
              onValueChange={(v) => setOpacity(Array.isArray(v) ? v[0] : (v as number))}
            />
            <p className="text-[11px] text-zinc-400">Raise it to see the old photo, lower it to judge the live view. Line up edges and corners on the guides.</p>
          </div>
        }
      >
        {showOverlay ? (
          <div className="relative aspect-[4/3] bg-zinc-800">
            {live ?? (
              <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-zinc-300">
                Open the camera or upload a photo. The move-in photo will float over it.
              </div>
            )}
            <img
              src={baselineUrl}
              alt={baselineAlt}
              aria-hidden
              data-testid="ghost-overlay"
              className="pointer-events-none absolute inset-0 size-full object-cover transition-opacity duration-150 motion-reduce:transition-none"
              style={{ opacity: opacity / 100 }}
            />
            <AlignmentGuides />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1 bg-obsidian">
            <figure className="relative aspect-[4/3] bg-zinc-800">
              <img src={baselineUrl} alt={baselineAlt} className="size-full object-cover" />
              <figcaption className="sr-only">Move-in</figcaption>
            </figure>
            <figure className="relative aspect-[4/3] bg-zinc-800">
              {live ?? <div className="grid size-full place-items-center p-2 text-center text-xs text-zinc-300">No move-out photo yet</div>}
              <figcaption className="sr-only">Move-out</figcaption>
            </figure>
          </div>
        )}
      </PhotoStage>

      <div className="flex flex-wrap gap-2">
        {cameraOn ? (
          <Button type="button" onClick={takePhoto}><Camera aria-hidden /> Take photo</Button>
        ) : (
          <Button type="button" variant="outline" onClick={() => void startCamera()}><Video aria-hidden /> Open camera</Button>
        )}
        <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}><ImagePlus aria-hidden /> Upload photo</Button>
        {photo && <Button type="button" variant="ghost" onClick={() => choose(null)}><RotateCcw aria-hidden /> Retake</Button>}
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic"
          capture="environment"
          className="sr-only"
          aria-label="Upload move-out photo"
          data-testid="ghost-file"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) {
              stopCamera()
              choose(f)
            }
            e.target.value = ''
          }}
        />
      </div>
      {cameraError && <p role="alert" className="text-sm text-amber-900">{cameraError}</p>}
    </div>
  )
}
