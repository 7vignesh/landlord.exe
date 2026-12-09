/**
 * Turns a workspace and the bytes fetched for it into bundle input. Pure (no network): the browser export, the
 * sample-bundle script and the tests share it.
 */
import { assessmentInputBytes, assessmentResultBytes, assessmentInputFrom, runAssessment, type AssessmentInput, type AssessmentResult } from '../audit/v2'
import type { ChainRow } from '../hash'
import { isRetroactive } from '../provenance'
import type { EvidenceView, WorkspaceView } from '../repo/types'
import type { BundleEvidenceInput, BundleInput } from './assemble'
import { buildReportText } from './reportText'

export interface FetchedFile {
  bytes: Uint8Array
  /** The DER `.tsr`, when the item has a real (not simulated) token. */
  tsr?: Uint8Array
}

/** What goes into a bundle: every photo unless excluded, and only the documents the tenant included. */
export function packetItems(ws: Pick<WorkspaceView, 'evidence'>): EvidenceView[] {
  return ws.evidence.filter((e) => ((e.kind ?? 'photo') === 'photo' ? e.inPacket !== false : e.inPacket === true))
}

function acquisition(e: EvidenceView): BundleEvidenceInput['acquisition'] {
  if ((e.kind ?? 'photo') !== 'photo') return 'uploaded_document'
  return isRetroactive(e.provenance) ? 'imported_file' : 'in_app_capture'
}

function reportedSource(e: EvidenceView): BundleEvidenceInput['reportedDate']['source'] {
  if ((e.kind ?? 'photo') !== 'photo') return e.flags.includes('no_document_date') ? 'manual' : 'document_date'
  if (e.provenance === 'retro_exif') return 'exif'
  if (e.provenance === 'retro_manual') return 'manual'
  return 'device_clock'
}

export interface BundleBuild {
  input: BundleInput
  /** The assessment over exactly what is in the bundle. */
  assessmentInput: AssessmentInput
  assessment: AssessmentResult
  /** True when leaving items out changes the figures compared with the full workspace. */
  differsFromWorkspace: boolean
}

export function bundleInputFrom(args: {
  ws: WorkspaceView
  files: ReadonlyMap<string, FetchedFile>
  chain: readonly ChainRow[]
  bundleId: string
  createdAtUtc: string
  generatorVersion: string
  money: (cents: number) => string
}): BundleBuild {
  const { ws } = args
  const included = packetItems(ws)
  const assessmentInput = assessmentInputFrom({
    lease: ws.lease,
    config: ws.config,
    claims: ws.claims.map((c) => ({ ...c, invoiceItemId: c.invoiceItemId && included.some((e) => e.id === c.invoiceItemId) ? c.invoiceItemId : undefined })),
    evidence: included.map((e) => ({ id: e.id, kind: e.kind, roomId: e.roomId || null, phase: e.phase, tags: e.tags, provenance: e.provenance })),
  })
  const assessment = runAssessment(assessmentInput)
  const full = runAssessment(
    assessmentInputFrom({ lease: ws.lease, config: ws.config, claims: ws.claims, evidence: ws.evidence.map((e) => ({ id: e.id, kind: e.kind, roomId: e.roomId || null, phase: e.phase, tags: e.tags, provenance: e.provenance })) }),
  )

  const evidence: BundleEvidenceInput[] = included.map((e) => {
    const file = args.files.get(e.id)
    if (!file) throw new Error(`The file for "${e.note || e.id}" could not be read.`)
    let timestamp: BundleEvidenceInput['timestamp'] = { status: 'none' }
    if (file.tsr && e.timestamp && !e.timestamp.simulated) {
      timestamp = { status: 'rfc3161', tsr: file.tsr, genTimeUtc: e.timestamp.genTimeUtc, authority: e.timestamp.tsaName, at: e.timestamp.stampedFor ?? 'capture' }
    } else if (file.tsr && e.timestamp?.simulated) {
      // Demo items: the simulated token was replaced by a demonstration-authority token when the sample was built.
      timestamp = { status: 'rfc3161', tsr: file.tsr, genTimeUtc: e.timestamp.genTimeUtc, authority: e.timestamp.tsaName, at: 'capture' }
    } else if (e.chain) {
      timestamp = { status: 'hash_chain', seq: e.chain.seq }
    }
    return {
      id: e.id,
      data: file.bytes,
      kind: e.kind ?? 'photo',
      mime: e.mime,
      acquisition: acquisition(e),
      provenance: e.provenance,
      timestamp,
      reportedDate: { value: e.capturedAtUtc, source: reportedSource(e), flags: [...e.flags].sort() },
      roomId: e.roomId || null,
      phase: e.phase,
      linkedBaselineId: e.baselineItemId && included.some((x) => x.id === e.baselineItemId) ? e.baselineItemId : null,
      tags: [...e.tags].sort(),
      note: e.note,
    }
  })

  const input: BundleInput = {
    bundleId: args.bundleId,
    createdAtUtc: args.createdAtUtc,
    generatorVersion: args.generatorVersion,
    workspace: { mode: ws.mode, label: ws.name, depositCents: ws.lease.depositCents, leaseStart: ws.lease.startISO, moveOut: ws.lease.endISO },
    evidence,
    // The whole chain is included so it can be re-checked; rows for items left out reveal only their hashes.
    hashChain: args.chain.map((r) => ({ ...r })),
    audit: { rulesVersion: assessment.rulesVersion, engineVersion: assessment.engineVersion, input: assessmentInputBytes(assessmentInput), result: assessmentResultBytes(assessment) },
    reportText: buildReportText({ result: assessment, propertyLabel: ws.name, leaseStartISO: ws.lease.startISO, leaseEndISO: ws.lease.endISO, money: args.money, generatedAtUtc: args.createdAtUtc }),
    sharingEvents: ws.share.events.map((e) => ({ kind: shareKind(e.kind), atUtc: e.atUtc.replace(/\.\d{3}Z$/, 'Z'), ...(e.snapshotSha256 ? { snapshotSha256: e.snapshotSha256 } : {}) })),
  }
  return {
    input,
    assessmentInput,
    assessment,
    differsFromWorkspace: JSON.stringify(full.totals) !== JSON.stringify(assessment.totals),
  }
}

/** Plain names for the record; the database names stay as they are. */
function shareKind(kind: string): string {
  return ({ created: 'link_created', notice_sent: 'link_shared_by_tenant_self_logged', opened: 'link_opened_visitor_not_identified', acknowledged: 'acknowledged_identity_not_verified', revoked: 'link_revoked' } as Record<string, string>)[kind] ?? kind
}
