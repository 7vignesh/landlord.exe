import { tryAccessToken } from './api'
import { requestTimestamp, timestampingAvailable, type TimestampReceipt } from './tsa/client'
import { sha256Hex } from './hash'
import { DOCUMENT_KINDS, MAX_EVIDENCE_BYTES, sniffMime, type DocumentKind } from './evidenceKinds'
import { prepareLiveCapture, prepareRetroImport, type LiveCaptureDeps, type LiveCaptureResult } from './capture'
import { readExif } from './exif'
import { isAcceptedImage, readFileBytes } from './files'
import type { WorkspaceRepository } from './repo/types'

/** The demo makes no network requests, so it never asks a time authority. Nor does anyone when none is configured. */
function timestamperFor(repo: WorkspaceRepository): NonNullable<LiveCaptureDeps['requestTs']> {
  return repo.kind === 'demo'
    ? async () => ({ ok: false, errors: ['demo mode makes no network requests'] })
    : async (hash) =>
        (await timestampingAvailable())
          ? requestTimestamp(hash, { authToken: await tryAccessToken() })
          : { ok: false, errors: ['no time authority is configured'] }
}

/**
 * D2: a file imported after the fact is timestamped when it is imported, if a time authority is available.
 * The token shows the file existed by the import time. It never changes the item's Tier 2 label, and the
 * reported date (EXIF or entered) stays a separate attribute. Failure is silent: the import still succeeds.
 */
async function stampAtImport(repo: WorkspaceRepository, sha256: string, requestTs?: LiveCaptureDeps['requestTs']) {
  const attempt = await (requestTs ?? timestamperFor(repo))(sha256)
  return attempt.ok ? { ...(attempt.receipt as TimestampReceipt), stampedFor: 'import' as const } : undefined
}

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
  const requestTs = timestamperFor(input.repo)
  const result = await prepareLiveCapture(bytes, { chainTip, requestTs, ...input.deps })
  const saved = await input.repo.addEvidence({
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
  // The server decides what is recorded (an unverified token, or a clock that disagrees with the server's, is not
  // recorded as a live capture). Show the person what was actually saved.
  if (saved && saved.provenance !== result.provenance) {
    const live = saved.provenance === 'live_chain' || saved.provenance === 'live_tsa'
    return {
      ...result,
      provenance: saved.provenance,
      capturedAtUtc: saved.capturedAtUtc,
      receipt: saved.timestamped ? result.receipt : undefined,
      fallbackReason: live ? (result.fallbackReason ?? 'the timestamp could not be verified') : 'this device\'s clock differs from the server\'s by more than 10 minutes, so it was saved as a self-reported import',
    }
  }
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
  leaseStartISO: string | null
  nowISO: string
  requestTs?: LiveCaptureDeps['requestTs']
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
    timestamp: await stampAtImport(args.repo, out.item.sha256, args.requestTs),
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

export class UnsupportedDocumentError extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = 'UnsupportedDocumentError'
  }
}

export interface SaveDocumentInput {
  repo: WorkspaceRepository
  file: Blob
  kind: DocumentKind
  /** The date printed on the document, `YYYY-MM-DD`, if the tenant gives one. */
  documentDate?: string
  note: string
  nowISO: string
  requestTs?: LiveCaptureDeps['requestTs']
  /** Already read and checked with readDocument. */
  prepared?: Awaited<ReturnType<typeof readDocument>>
}

/**
 * Saves a rental agreement, receipt, invoice, deduction statement or message. The type is read from the file's
 * bytes, not its name. Documents are private by default: they are not shared or exported until the tenant
 * includes them. Their date is the one the tenant gives, labelled self-reported.
 */
/** Reads and checks a document before anything is saved. Throws UnsupportedDocumentError with a message for the user. */
export async function readDocument(file: Blob, kind: DocumentKind): Promise<{ bytes: Uint8Array; mime: NonNullable<ReturnType<typeof sniffMime>> }> {
  if (!DOCUMENT_KINDS.includes(kind)) throw new UnsupportedDocumentError('Choose what kind of document this is.')
  if (file.size === 0) throw new UnsupportedDocumentError('This file is empty.')
  if (file.size > MAX_EVIDENCE_BYTES) throw new UnsupportedDocumentError('Documents must be under 15 MB.')
  const bytes = await readFileBytes(file)
  const mime = sniffMime(bytes)
  if (!mime) throw new UnsupportedDocumentError('Use a PDF, or a photo or screenshot of the document (JPEG, PNG, WebP or HEIC).')
  return { bytes, mime }
}

export async function saveDocument(input: SaveDocumentInput): Promise<{ timestamped: boolean }> {
  const { bytes, mime } = input.prepared ?? (await readDocument(input.file, input.kind))
  const dated = input.documentDate && /^\d{4}-\d{2}-\d{2}$/.test(input.documentDate)
  const sha256 = await sha256Hex(bytes)
  const timestamp = await stampAtImport(input.repo, sha256, input.requestTs)
  await input.repo.addEvidence({
    kind: input.kind,
    roomId: '',
    phase: 'other',
    inPacket: false,
    bytes,
    mime,
    sha256,
    capturedAtUtc: dated ? `${input.documentDate}T12:00:00.000Z` : input.nowISO,
    provenance: 'retro_manual',
    flags: dated ? [] : ['no_document_date'],
    tags: [],
    note: input.note,
    timestamp,
  })
  return { timestamped: Boolean(timestamp) }
}