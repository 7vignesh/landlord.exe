/**
 * Independent verification of a ClearDeposit evidence bundle.
 *
 * Input: the bytes of a ZIP. Output: a result with three separate axes and a list of every check.
 *   1. Bundle integrity        the archive, the manifest, every file hash, and the manifest anchor
 *   2. Timestamp evidence      per item: what kind of time evidence it has, and whether its token checks out
 *   3. Calculation reproducibility   re-running the named rules over the included input gives the included result
 *
 * It uses no network and no ClearDeposit service. Trust comes only from `options.anchors`. Missing, malformed or
 * unsupported timestamp material is never reported as a pass. What a pass does NOT show is stated in `limitations`.
 *
 * No DOM, Node or backend imports: this file is part of the portable verifier.
 */
import { bytesToHex } from '../bytes'
import { sha256Hex, verifyChain } from '../hash'
import { PROVENANCE_LABELS } from '../provenance'
import { auditInputMismatches } from './binding'
import { ANCHOR_PATH, MANIFEST_PATH, ManifestError, parseManifest, type BundleManifest, type ManifestEvidence } from './manifest'
import { verifyTimestampToken, type TokenResult, type TrustAnchor } from './tsr'
import { DEFAULT_ZIP_LIMITS, ZipError, readZip, type ZipLimits } from './zip'

export type CheckStatus = 'pass' | 'fail' | 'indeterminate' | 'unsupported' | 'not_applicable'
/**
 * 'verified_demonstration': contents match and the manifest carries a token from the public demonstration authority.
 * Anyone can produce that, so it is never presented as 'verified_anchored' (independent timestamp).
 */
export type Integrity = 'verified_anchored' | 'verified_demonstration' | 'verified_unanchored' | 'failed' | 'indeterminate'
export type TimeEvidence =
  | 'rfc3161_verified' // token checks out and leads to a configured production root
  | 'rfc3161_demonstration' // token checks out under the throwaway sample authority; not independent evidence
  | 'rfc3161_unverifiable' // a token is present but could not be verified (unknown root, missing certificate, unsupported)
  | 'rfc3161_invalid' // a token is present and wrong
  | 'hash_chain_only' // ordering inside the tenant's own records; no external time
  | 'self_reported' // the date is the tenant's or the file's metadata, never independently timestamped
  | 'none'
export type Reproducibility = 'reproduced' | 'mismatch' | 'not_reproducible'

export interface Check {
  id: string
  status: CheckStatus
  /** Stable machine-readable reason. */
  code: string
  message: string
  path?: string
}

export interface ItemResult {
  id: string
  path: string
  kind: ManifestEvidence['kind']
  acquisition: ManifestEvidence['acquisition']
  tier: 1 | 2
  /** Copied from the bundle after being checked against src/lib/provenance.ts. */
  tierLabel: string
  fileCheck: CheckStatus
  timeEvidence: TimeEvidence
  /** The token's own time, only when its token verified. "This exact file existed by then." */
  existedByUtc?: string
  authority?: string
  /** The date the tenant, device or file metadata reports. Never the same thing as `existedByUtc`. */
  reportedDate: ManifestEvidence['reportedDate']
  /** True when the manifest anchor verified: the item was part of a record that existed by the anchor time. */
  coveredByAnchor: boolean
  flags: string[]
}

export interface VerificationResult {
  schema: 'cleardeposit.verification/1'
  referenceTimeUtc: string
  trust: { name: string; kind: 'production' | 'demonstration'; fingerprintSha256: string }[]
  integrity: Integrity
  anchor: { status: CheckStatus; code: string; existedByUtc?: string; authority?: string; kind?: 'production' | 'demonstration' }
  items: ItemResult[]
  reproducibility: Reproducibility
  bundle?: { bundleId: string; createdAtUtc: string; label: string; mode: string; evidenceCount: number }
  checks: Check[]
  limitations: string[]
}

/** Shown with every result, pass or fail. */
export const LIMITATIONS: readonly string[] = [
  'A timestamp shows that an exact file existed by that time. It does not show when or where a photograph was taken, who took it, or that it is unedited.',
  'Dates marked "reported" come from the device clock, the photo metadata, or the tenant. They are not independently verified.',
  'Certificate revocation was not checked: this verifier works offline. A certificate revoked after signing would not be noticed.',
  'Trust comes only from the time-stamping roots configured in this verifier. A token from any other authority is reported as unverifiable, not as invalid.',
  'Sharing and acknowledgement events were recorded by the landlord.exe service. They are not independently verifiable and do not identify anyone.',
  'The settlement figures are arithmetic over the evidence and assumptions listed in the bundle. They are not legal advice and not a prediction of any outcome.',
]

export type RulesRegistry = Readonly<Record<string, (inputBytes: Uint8Array) => Uint8Array | Promise<Uint8Array>>>

export interface VerifyOptions {
  /** The moment this check runs, supplied by the caller. The library never reads a clock. */
  referenceTimeUtc: string
  anchors: readonly TrustAnchor[]
  /** Maps `rulesVersion` to a function that re-runs that frozen rule set and returns the canonical result bytes. */
  rules?: RulesRegistry
  limits?: ZipLimits
}

const HARD_ZIP_FAILURES = new Set(['unsafe_name', 'duplicate_name', 'crc_mismatch', 'bad_local_header', 'overlap_or_gap', 'trailing_data', 'bad_directory', 'symlink', 'unsupported_flags'])
const REPORTED_SKEW_MS = 5 * 60_000

async function fingerprint(der: Uint8Array): Promise<string> {
  return sha256Hex(der)
}

export async function verifyBundle(archive: Uint8Array, options: VerifyOptions): Promise<VerificationResult> {
  const checks: Check[] = []
  const add = (id: string, status: CheckStatus, code: string, message: string, path?: string) => checks.push({ id, status, code, message, ...(path ? { path } : {}) })
  const trust = await Promise.all(options.anchors.map(async (a) => ({ name: a.name, kind: a.kind ?? ('production' as const), fingerprintSha256: await fingerprint(a.der) })))
  const finish = (partial: Pick<VerificationResult, 'integrity' | 'anchor' | 'items' | 'reproducibility'> & { bundle?: VerificationResult['bundle'] }): VerificationResult => ({
    schema: 'cleardeposit.verification/1',
    referenceTimeUtc: options.referenceTimeUtc,
    trust,
    ...partial,
    checks,
    limitations: [...LIMITATIONS],
  })
  const noAnchor = { status: 'not_applicable' as CheckStatus, code: 'not_reached' }

  // 1. Archive structure ----------------------------------------------------------------------------
  let entries
  try {
    entries = readZip(archive, options.limits ?? DEFAULT_ZIP_LIMITS)
  } catch (e) {
    if (!(e instanceof ZipError)) throw e
    const hard = HARD_ZIP_FAILURES.has(e.code)
    add('archive', hard ? 'fail' : 'unsupported', e.code, e.message)
    return finish({ integrity: hard ? 'failed' : 'indeterminate', anchor: noAnchor, items: [], reproducibility: 'not_reproducible' })
  }
  add('archive', 'pass', 'ok', `The archive is well formed (${entries.length} files, stored without compression).`)
  const files = new Map(entries.map((e) => [e.name, e.data]))

  // 2. Manifest --------------------------------------------------------------------------------------
  const manifestData = files.get(MANIFEST_PATH)
  if (!manifestData) {
    add('manifest', 'fail', 'manifest_missing', 'The archive has no manifest.json.')
    return finish({ integrity: 'failed', anchor: noAnchor, items: [], reproducibility: 'not_reproducible' })
  }
  let manifest: BundleManifest
  try {
    manifest = parseManifest(manifestData)
  } catch (e) {
    // Anything unexpected is reported as an unreadable manifest, never as a crash.
    if (!(e instanceof ManifestError)) {
      add('manifest', 'indeterminate', 'manifest_unreadable', 'The manifest could not be read by this verifier.', MANIFEST_PATH)
      return finish({ integrity: 'indeterminate', anchor: noAnchor, items: [], reproducibility: 'not_reproducible' })
    }
    add('manifest', e.code === 'unsupported_schema' ? 'unsupported' : 'fail', e.code, e.message, MANIFEST_PATH)
    return finish({ integrity: e.code === 'unsupported_schema' ? 'indeterminate' : 'failed', anchor: noAnchor, items: [], reproducibility: 'not_reproducible' })
  }
  add('manifest', 'pass', 'ok', 'The manifest is in canonical form and has the expected structure.', MANIFEST_PATH)

  // 3. Every file: present, listed, and exactly as hashed -------------------------------------------
  const expected = new Map<string, { sha256: string; bytes: number }>()
  for (const f of manifest.files) expected.set(f.path, f)
  for (const ev of manifest.evidence) expected.set(ev.path, ev)
  const fileStatus = new Map<string, CheckStatus>()
  for (const name of files.keys()) {
    if (name !== MANIFEST_PATH && name !== ANCHOR_PATH && !expected.has(name)) add('files', 'fail', 'unlisted_file', `The archive contains "${name}", which the manifest does not list.`, name)
  }
  for (const [path, want] of expected) {
    const data = files.get(path)
    if (!data) {
      fileStatus.set(path, 'fail')
      add('files', 'fail', 'missing_file', `"${path}" is listed in the manifest but is missing from the archive.`, path)
      continue
    }
    const actual = await sha256Hex(data)
    if (data.length !== want.bytes || actual !== want.sha256) {
      fileStatus.set(path, 'fail')
      add('files', 'fail', 'hash_mismatch', `"${path}" does not match the hash recorded in the manifest. It has been changed.`, path)
    } else fileStatus.set(path, 'pass')
  }
  if (![...fileStatus.values()].includes('fail') && !checks.some((c) => c.id === 'files' && c.status === 'fail')) {
    add('files', 'pass', 'ok', `All ${expected.size} listed files are present and match their recorded hashes.`)
  }

  // 4. The anchor: a time-stamp over the exact manifest bytes ---------------------------------------
  let anchor: VerificationResult['anchor']
  const anchorData = files.get(ANCHOR_PATH)
  if (!anchorData) {
    anchor = { status: 'indeterminate', code: 'anchor_missing' }
    add('anchor', 'indeterminate', 'anchor_missing', 'The bundle has no manifest anchor, so nothing prevents the files and the manifest from having been replaced together.', ANCHOR_PATH)
  } else {
    const r = await verifyTimestampToken(anchorData, manifestData, options.anchors, { referenceTimeUtc: options.referenceTimeUtc })
    anchor = { status: r.status, code: r.code, ...(r.status === 'pass' ? { existedByUtc: r.genTimeUtc, authority: r.anchor, kind: r.anchorKind } : {}) }
    add('anchor', r.status, r.code, r.status === 'pass' ? `The manifest existed by ${r.genTimeUtc}.` : `Manifest anchor: ${r.message}`, ANCHOR_PATH)
    for (const w of r.warnings) add('anchor', 'indeterminate', 'warning', w, ANCHOR_PATH)
  }

  // 5. Evidence items --------------------------------------------------------------------------------
  const anchorOk = anchor.status === 'pass'
  const items: ItemResult[] = []
  for (const ev of manifest.evidence) {
    const flags = [...ev.reportedDate.flags]
    const data = files.get(ev.path)
    let timeEvidence: TimeEvidence
    let existedByUtc: string | undefined
    let authority: string | undefined

    const tierOk = ev.tier === 1 ? ev.timestamp.status !== 'rfc3161' || ev.timestamp.at !== 'import' : ev.timestamp.status !== 'hash_chain' && (ev.timestamp.status !== 'rfc3161' || ev.timestamp.at === 'import')
    if (!tierOk) add('tier', 'fail', 'tier_timestamp_mismatch', `${ev.path}: the timestamp does not fit its provenance label "${PROVENANCE_LABELS[ev.provenance]}".`, ev.path)

    if (ev.timestamp.status === 'rfc3161') {
      const tokenBytes = files.get(ev.timestamp.tokenPath)
      let token: TokenResult
      if (!tokenBytes || !data) {
        token = { status: 'indeterminate', code: 'token_unavailable', message: 'The token or the file it covers is missing.', warnings: [] }
      } else {
        token = await verifyTimestampToken(tokenBytes, data, options.anchors, { referenceTimeUtc: options.referenceTimeUtc })
      }
      if (token.status === 'pass') {
        if (token.genTimeUtc !== ev.timestamp.claimedGenTimeUtc.replace(/\.\d+Z$/, 'Z')) {
          timeEvidence = 'rfc3161_invalid'
          add('timestamp', 'fail', 'gen_time_claim_mismatch', `${ev.path}: the manifest claims a different time than the token holds.`, ev.path)
        } else {
          timeEvidence = token.anchorKind === 'demonstration' ? 'rfc3161_demonstration' : 'rfc3161_verified'
          existedByUtc = token.genTimeUtc
          authority = token.anchor
          add('timestamp', 'pass', 'ok', `${ev.path}: this exact file existed by ${token.genTimeUtc}${token.anchorKind === 'demonstration' ? ' (demonstration authority)' : ''}.`, ev.path)
          if (existedByUtc && Date.parse(ev.reportedDate.value) > Date.parse(existedByUtc) + REPORTED_SKEW_MS) flags.push('reported_after_timestamp')
        }
      } else {
        timeEvidence = token.status === 'fail' ? 'rfc3161_invalid' : 'rfc3161_unverifiable'
        add('timestamp', token.status, token.code, `${ev.path}: ${token.message}`, ev.path)
      }
    } else if (ev.timestamp.status === 'hash_chain') {
      timeEvidence = 'hash_chain_only'
    } else {
      timeEvidence = ev.tier === 2 ? 'self_reported' : 'none'
    }
    items.push({
      id: ev.id,
      path: ev.path,
      kind: ev.kind,
      acquisition: ev.acquisition,
      tier: ev.tier,
      tierLabel: ev.tierLabel,
      fileCheck: fileStatus.get(ev.path) ?? 'fail',
      timeEvidence,
      ...(existedByUtc ? { existedByUtc, authority } : {}),
      reportedDate: ev.reportedDate,
      coveredByAnchor: anchorOk,
      flags,
    })
  }
  if (!checks.some((c) => c.id === 'tier' && c.status === 'fail')) add('tier', 'pass', 'ok', 'Every item carries its official provenance label and a timestamp that fits it.')

  // 6. Hash chain -------------------------------------------------------------------------------------
  const rows = manifest.hashChain.rows
  if (rows.length === 0 && manifest.evidence.every((e) => e.timestamp.status !== 'hash_chain')) {
    add('chain', 'not_applicable', 'no_chain', 'No item relies on the hash chain.')
  } else {
    const verdict = await verifyChain(rows.map((r) => ({ seq: r.seq, itemSha256: r.itemSha256, capturedAtUtc: r.capturedAtUtc, prevHash: r.prevHash, chainHash: r.chainHash })))
    const tipOk = rows.length === 0 ? manifest.hashChain.tipHash === null : manifest.hashChain.tipHash === rows[rows.length - 1].chainHash
    const membersOk = manifest.evidence.every((e) => e.timestamp.status !== 'hash_chain' || (rows.find((r) => r.seq === (e.timestamp as { seq: number }).seq)?.itemSha256 === e.sha256))
    if (!verdict.ok) add('chain', 'fail', 'chain_broken', `The hash chain breaks at entry ${verdict.brokenAtSeq}: ${verdict.reason}.`)
    else if (!tipOk) add('chain', 'fail', 'chain_tip_mismatch', 'The hash chain tip does not match its last entry.')
    else if (!membersOk) add('chain', 'fail', 'chain_member_mismatch', 'An item refers to a hash chain entry for a different file.')
    else {
      const removed = rows.filter((r) => r.removed).length
      add('chain', 'pass', 'ok', `The hash chain is intact. It shows order within the tenant's own records, not an outside time.${removed ? ` ${removed} ${removed === 1 ? 'entry belongs' : 'entries belong'} to files the tenant deleted; only their hashes remain, and the files are not included.` : ''}`)
    }
  }

  // 7. Reproducing the calculation --------------------------------------------------------------------
  let reproducibility: Reproducibility
  let mismatches: string[]
  const inputBytes = files.get(manifest.audit.inputPath)
  const resultBytes = files.get(manifest.audit.resultPath)
  const rule = options.rules?.[manifest.audit.rulesVersion]
  if (!inputBytes || !resultBytes || [...fileStatus.entries()].some(([p, s]) => (p === manifest.audit.inputPath || p === manifest.audit.resultPath) && s !== 'pass')) {
    reproducibility = 'not_reproducible'
    add('reproduce', 'indeterminate', 'audit_files_unavailable', 'The calculation input or result is missing or does not match its hash.')
  } else if (!rule) {
    reproducibility = 'not_reproducible'
    add('reproduce', 'unsupported', 'unknown_rules_version', `This verifier does not include the calculation rules "${manifest.audit.rulesVersion}", so the result could not be recomputed.`)
  } else if ((mismatches = auditInputMismatches(manifest, inputBytes)).length > 0) {
    // The figures may follow from the input, but the input is not the one the sealed manifest describes.
    reproducibility = 'mismatch'
    for (const m of mismatches) add('reproduce', 'fail', 'input_manifest_mismatch', m, manifest.audit.inputPath)
  } else {
    let recomputed: Uint8Array | undefined
    try {
      recomputed = await rule(inputBytes)
    } catch (e) {
      add('reproduce', 'fail', 'recompute_error', `The included input could not be processed by rules ${manifest.audit.rulesVersion}: ${e instanceof Error ? e.message : 'error'}.`)
    }
    if (recomputed) {
      const same = recomputed.length === resultBytes.length && bytesToHex(recomputed) === bytesToHex(resultBytes)
      reproducibility = same ? 'reproduced' : 'mismatch'
      add('reproduce', same ? 'pass' : 'fail', same ? 'ok' : 'result_mismatch', same ? `Re-running rules ${manifest.audit.rulesVersion} over the included input gives exactly the included result, and that input agrees with the manifest.` : 'Re-running the rules over the included input gives a different result than the one in the bundle.')
    } else reproducibility = 'mismatch'
  }

  // Integrity combines the checks that concern the bundle itself --------------------------------------
  const anyFail = checks.some((c) => c.status === 'fail' && c.id !== 'reproduce')
  const scoped = checks.filter((c) => ['archive', 'manifest', 'files'].includes(c.id))
  const anyDoubt = scoped.some((c) => c.status === 'indeterminate' || c.status === 'unsupported')
  const integrity: Integrity = anyFail ? 'failed' : anyDoubt ? 'indeterminate' : anchorOk ? (anchor.kind === 'demonstration' ? 'verified_demonstration' : 'verified_anchored') : 'verified_unanchored'

  return finish({
    integrity,
    anchor,
    items,
    reproducibility,
    bundle: { bundleId: manifest.bundleId, createdAtUtc: manifest.createdAtUtc, label: manifest.workspace.label, mode: manifest.workspace.mode, evidenceCount: manifest.evidence.length },
  })
}
