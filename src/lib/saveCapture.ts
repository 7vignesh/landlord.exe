import { tryAccessToken } from './api'
import { requestTimestamp } from './tsa/client'
import { prepareLiveCapture, prepareRetroImport, type LiveCaptureDeps, type LiveCaptureResult } from './capture'
import { readExif } from './exif'
import { isAcceptedImage, readFileBytes } from './files'
import type { WorkspaceRepository } from './repo/types'

export class UnsupportedImageError extends Error {
  constructor(type: string) {
    super(`"${type || 'unknown'}" is not supported. Use a JPEG, PNG, WebP or HEIC photo.`)
    this.name = 'UnsupportedImageError'
  }
}

export interface SaveLiveInput {
  repo: WorkspaceRepository
  file: Blob
  roomId: string
  phase: 'move_in' | 'move_out'
  baselineItemId?: string
  note: string
  tags: string[]
  deps?: LiveCaptureDeps
}

/** Tier 1: hash, timestamp (or hash-chain fallback), then save. Returns what happened for the UI to show. */
export async function saveLiveCapture(input: SaveLiveInput): Promise<LiveCaptureResult> {
  const mime = input.file.type
  if (!isAcceptedImage(mime)) throw new UnsupportedImageError(mime)
  const bytes = await readFileBytes(input.file)
  const chainTip = await input.repo.chainTip()
  // The demo makes no network requests, so it never asks a time authority. It falls back to the labelled hash chain.
  const requestTs: LiveCaptureDeps['requestTs'] =
    input.repo.kind === 'demo'
      ? async () => ({ ok: false, errors: ['demo mode makes no network requests'] })
      : async (hash) => requestTimestamp(hash, { authToken: await tryAccessToken() })
  const result = await prepareLiveCapture(bytes, { chainTip, requestTs, ...input.deps })
  await input.repo.addEvidence({
    roomId: input.roomId,
    phase: input.phase,
    baselineItemId: input.baselineItemId,
    bytes,
    mime,
    sha256: result.sha256,
    capturedAtUtc: result.capturedAtUtc,
    provenance: result.provenance,
    flags: [],
    tags: input.tags,
    note: input.note,
    timestamp: result.receipt,
    chain: result.chain,
  })
  return result
}

export interface RetroDraft {
  id: string
  file: File
  bytes: Uint8Array
  exif: Awaited<ReturnType<typeof readExif>>
  /** Typed by the tenant when the file has no EXIF date. */
  manualDate: string
  roomId: string
  note: string
  tags: string[]
}

export async function readRetroDraft(file: File, roomId: string, id: string): Promise<RetroDraft> {
  if (!isAcceptedImage(file.type)) throw new UnsupportedImageError(file.type)
  return { id, file, bytes: await readFileBytes(file), exif: await readExif(file), manualDate: '', roomId, note: '', tags: [] }
}

/** Tier 2: save one imported photo. Returns false if it still needs a date. */
export async function saveRetroImport(args: {
  repo: WorkspaceRepository
  draft: RetroDraft
  leaseStartISO: string
  nowISO: string
}): Promise<boolean> {
  const { draft } = args
  const out = await prepareRetroImport({
    bytes: draft.bytes,
    exif: draft.exif,
    manualDate: draft.manualDate || undefined,
    leaseStartISO: args.leaseStartISO,
    nowISO: args.nowISO,
  })
  if (!out.ok) return false
  await args.repo.addEvidence({
    roomId: draft.roomId,
    phase: 'move_in',
    bytes: draft.bytes,
    mime: draft.file.type,
    sha256: out.item.sha256,
    capturedAtUtc: out.item.capturedAtUtc,
    provenance: out.item.provenance,
    exifDateTimeOriginal: out.item.exifDateTimeOriginal,
    exifOffset: out.item.exifOffset,
    flags: out.item.flags,
    tags: draft.tags,
    note: draft.note,
  })
  return true
}

export function parseTags(input: string): string[] {
  return Array.from(
    new Set(
      input
        .split(',')
        .map((t) => t.trim().toLowerCase().replace(/\s+/g, '-'))
        .filter(Boolean),
    ),
  )
}
