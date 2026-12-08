import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Columns2, ImagePlus, Layers, RotateCcw, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { cn } from '@/lib/utils'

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
  const [previewUrl, setPreviewUrl] = useState('')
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

  useEffect(() => {
    if (!photo) return setPreviewUrl('')
    const url = URL.createObjectURL(photo)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])

  function choose(next: Blob | null) {
    setPhoto(next)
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
  return (
    <div className="grid gap-3" data-testid="ghost-capture">
      <div className={cn('relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900', showOverlay ? 'aspect-[4/3]' : '')}>
        {showOverlay ? (
          <>
            {cameraOn ? (
              <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover" aria-label="Live camera preview" />
            ) : previewUrl ? (
              <img src={previewUrl} alt="Your move-out photo" className="absolute inset-0 size-full object-cover" />
            ) : (
              <div className="absolute inset-0 grid place-items-center bg-slate-200 p-4 text-center text-sm text-slate-700">
                Open the camera or choose a photo. The move-in photo will float over it.
              </div>
            )}
            <img
              src={baselineUrl}
              alt={baselineAlt}
              aria-hidden
              data-testid="ghost-overlay"
              className="pointer-events-none absolute inset-0 size-full object-cover"
              style={{ opacity: opacity / 100 }}
            />
            <span className="pointer-events-none absolute top-2 left-2 rounded bg-slate-900/80 px-2 py-0.5 text-xs font-medium text-white">Ghost: move-in at {opacity}%</span>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-px bg-slate-900">
            <figure className="relative aspect-[4/3]">
              <img src={baselineUrl} alt={baselineAlt} className="size-full object-cover" />
              <figcaption className="absolute top-2 left-2 rounded bg-slate-900/80 px-2 py-0.5 text-xs text-white">Move-in</figcaption>
            </figure>
            <figure className="relative aspect-[4/3] bg-slate-200">
              {cameraOn ? (
                <video ref={video} playsInline muted className="size-full object-cover" aria-label="Live camera preview" />
              ) : previewUrl ? (
                <img src={previewUrl} alt="Your move-out photo" className="size-full object-cover" />
              ) : (
                <div className="grid size-full place-items-center p-2 text-center text-xs text-slate-700">No move-out photo yet</div>
              )}
              <figcaption className="absolute top-2 left-2 rounded bg-slate-900/80 px-2 py-0.5 text-xs text-white">Move-out</figcaption>
            </figure>
          </div>
        )}
      </div>

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="grid gap-2">
          <div className="flex items-center justify-between text-sm">
            <label className="font-medium text-slate-900" id="ghost-opacity-label">Ghost opacity</label>
            <output className="tabular text-slate-700" aria-live="off">{opacity}%</output>
          </div>
          <Slider
            aria-label="Ghost overlay opacity"
            min={GHOST_MIN}
            max={GHOST_MAX}
            step={1}
            value={[opacity]}
            disabled={!showOverlay}
            onValueChange={(v) => setOpacity(Array.isArray(v) ? v[0] : (v as number))}
          />
          <p className="text-xs text-slate-600">Raise it to see the old photo clearly, lower it to judge your live view. Line up edges and corners.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant={showOverlay ? 'default' : 'outline'} onClick={() => setLayout('overlay')} aria-pressed={showOverlay}><Layers aria-hidden /> Overlay</Button>
          <Button type="button" size="sm" variant={!showOverlay ? 'default' : 'outline'} onClick={() => setLayout('side')} aria-pressed={!showOverlay}><Columns2 aria-hidden /> Side by side</Button>
        </div>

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
    </div>
  )
}
