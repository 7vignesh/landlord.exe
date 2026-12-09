/**
 * Exports a workspace as a portable evidence bundle, entirely in the browser. Nothing is stored on the server
 * except an audit-run record of what the figures were calculated from.
 *
 *  1. Download every included file through fresh signed links and re-hash it; any mismatch stops the export.
 *  2. Build the manifest, the calculation input and result, report.txt and verify.txt.
 *  3. Ask the configured time authority to timestamp the manifest (only its SHA-256 is sent). If none answers,
 *     the bundle is still produced, marked UNANCHORED in its name and on screen.
 */
import { tryAccessToken } from '../api'
import { canonicalize } from '../verify/canonical'
import { base64ToBytes } from '../bytes'
import { sha256Hex } from '../hash'
import type { WorkspaceRepository, WorkspaceView } from '../repo/types'
import { SAMPLE_BUNDLES } from '../trustAnchors'
import { requestTimestamp, timestampingAvailable } from '../tsa/client'
import { DEFAULT_ZIP_LIMITS } from '../verify/zip'
import { assembleWithInstructions } from './assemble'
import { bundleInputFrom, packetItems, type FetchedFile } from './fromWorkspace'
import { BUNDLE_GENERATOR_VERSION } from './version'
import { buildVerifyText } from './verifyText'

export interface ExportedBundle {
  blob: Blob
  fileName: string
  anchored: boolean
  /** The demo downloads the prebuilt sample, made from the original demo data. */
  sample: boolean
  /** True when leaving private items out changes the figures. */
  differsFromWorkspace: boolean
  itemCount: number
}

/** Evidence bytes a bundle may hold: the verifier's archive limit less 8 MB for the manifest, tokens, report and ZIP headers. */
export const MAX_EXPORT_EVIDENCE_BYTES = DEFAULT_ZIP_LIMITS.maxArchiveBytes - 8 * 1024 * 1024

export class ExportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExportError'
  }
}

export async function exportBundle(args: {
  ws: WorkspaceView
  repo: WorkspaceRepository
  money: (cents: number) => string
  onProgress?: (text: string) => void
}): Promise<ExportedBundle> {
  const { ws, repo } = args
  const progress = args.onProgress ?? (() => undefined)

  if (ws.isDemo) {
    const res = await fetch(SAMPLE_BUNDLES.valid.url)
    if (!res.ok) throw new ExportError('The sample bundle could not be downloaded.')
    return { blob: await res.blob(), fileName: SAMPLE_BUNDLES.valid.name, anchored: true, sample: true, differsFromWorkspace: false, itemCount: packetItems(ws).length }
  }

  const items = packetItems(ws)
  // Refuse before downloading anything if the archive would exceed what the verifier accepts (the sum is a lower bound).
  const evidenceBytes = items.reduce((n, e) => n + e.bytes, 0)
  if (evidenceBytes > MAX_EXPORT_EVIDENCE_BYTES) {
    throw new ExportError(`The selected files add up to ${Math.round(evidenceBytes / 1024 / 1024)} MB, more than the ${MAX_EXPORT_EVIDENCE_BYTES / 1024 / 1024} MB a bundle can hold and still be verified. Leave some documents or photos out of the packet and try again.`)
  }
  progress('Getting download links…')
  const urls = await repo.downloadUrls()
  const files = new Map<string, FetchedFile>()
  let done = 0
  for (const item of items) {
    const url = urls[item.id]
    if (!url) throw new ExportError(`"${item.note || item.id}" is not available from storage.`)
    const res = await fetch(url)
    if (!res.ok) throw new ExportError(`"${item.note || item.id}" could not be downloaded (HTTP ${res.status}).`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    // The file must be exactly the one that was fingerprinted when it was saved.
    if ((await sha256Hex(bytes)) !== item.sha256) throw new ExportError(`"${item.note || item.id}" in storage does not match its recorded fingerprint. Export stopped.`)
    files.set(item.id, { bytes, tsr: item.timestamp?.tsrBase64 ? base64ToBytes(item.timestamp.tsrBase64) : undefined })
    progress(`Checked ${++done} of ${items.length} files…`)
  }

  const chain = await repo.chainRows()
  const bundleId = crypto.randomUUID()
  const createdAtUtc = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const build = bundleInputFrom({ ws, files, chain, bundleId, createdAtUtc, generatorVersion: BUNDLE_GENERATOR_VERSION, money: args.money })

  progress('Timestamping the manifest…')
  const token = await tryAccessToken()
  const available = await timestampingAvailable()
  const stamp = async (manifest: Uint8Array) => {
    if (!available) return undefined
    const attempt = await requestTimestamp(await sha256Hex(manifest), { authToken: token })
    return attempt.ok ? base64ToBytes(attempt.receipt.tsrBase64) : undefined
  }
  const bundle = await assembleWithInstructions(build.input, stamp, (m) => buildVerifyText(m, { demonstration: false }))

  await repo.saveAuditRun({
    bundleId,
    rulesVersion: build.assessment.rulesVersion,
    engineVersion: build.assessment.engineVersion,
    input: JSON.parse(canonicalize(build.assessmentInput)),
    result: JSON.parse(canonicalize(build.assessment)),
    inputSha256: await sha256Hex(build.input.audit.input),
    resultSha256: await sha256Hex(build.input.audit.result),
  })

  return {
    blob: new Blob(bundle.parts as BlobPart[], { type: 'application/zip' }),
    fileName: bundle.fileName,
    anchored: bundle.anchored,
    sample: false,
    differsFromWorkspace: build.differsFromWorkspace,
    itemCount: items.length,
  }
}
