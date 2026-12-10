/**
 * The bundle manifest: types, canonical serialization and strict validation.
 *
 * `manifest.json` is stored in canonical form (see canonical.ts), so the bytes that are hashed and time-stamped
 * are exactly the bytes in the file. Validation throws `ManifestError` with a stable code; nothing is coerced.
 * Provenance labels are NOT retyped here: they come from src/lib/provenance.ts and are checked against it.
 *
 * No DOM, Node or backend imports: this file is part of the portable verifier.
 */
import { PROVENANCE_LABELS, PROVENANCE_TIER, PROVENANCE_VALUES, type Provenance } from '../provenance'
import { canonicalize, parseStrictJson, CanonicalError } from './canonical'

export const MANIFEST_SCHEMA = 'cleardeposit.bundle/1'
export const MANIFEST_PATH = 'manifest.json'
export const ANCHOR_PATH = 'manifest.tsr'

export class ManifestError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ManifestError'
    this.code = code
  }
}

export type EvidenceKind =
  | 'photo' | 'agreement' | 'receipt' | 'invoice' | 'deduction_statement' | 'correspondence' | 'inspection_report' | 'other_document'
export const EVIDENCE_KINDS: readonly EvidenceKind[] = [
  'photo', 'agreement', 'receipt', 'invoice', 'deduction_statement', 'correspondence', 'inspection_report', 'other_document',
]

export type Acquisition = 'in_app_capture' | 'imported_file' | 'uploaded_document'
export type ReportedDateSource = 'device_clock' | 'exif' | 'manual' | 'document_date'
export type TimestampAt = 'capture' | 'import' | 'retry'
export type FileRole = 'audit_input' | 'audit_result' | 'report' | 'instructions' | 'timestamp_token'

export const MIME_EXTENSION: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
  // Hashed and listed, never rendered by the verifier. Used by the demo's illustrations.
  'image/svg+xml': 'svg',
}

export type ManifestTimestamp =
  | { status: 'rfc3161'; tokenPath: string; claimedGenTimeUtc: string; authority: string; at: TimestampAt }
  | { status: 'hash_chain'; seq: number }
  | { status: 'none' }

export interface ManifestEvidence {
  id: string
  path: string
  kind: EvidenceKind
  mime: string
  sha256: string
  bytes: number
  acquisition: Acquisition
  provenance: Provenance
  tier: 1 | 2
  tierLabel: string
  timestamp: ManifestTimestamp
  reportedDate: { value: string; source: ReportedDateSource; flags: string[] }
  roomId: string | null
  phase: 'move_in' | 'move_out' | 'other'
  linkedBaselineId: string | null
  tags: string[]
  note: string
}

export interface ManifestFile {
  path: string
  role: FileRole
  sha256: string
  bytes: number
}

export interface ManifestChainRow {
  seq: number
  itemSha256: string
  capturedAtUtc: string
  prevHash: string
  chainHash: string
  /** The tenant deleted this entry's file. Only its hash and time remain, so that the chain stays continuous. */
  removed?: true
}

export interface BundleManifest {
  schema: typeof MANIFEST_SCHEMA
  bundleId: string
  createdAtUtc: string
  generator: { name: string; version: string }
  workspace: { mode: 'protect' | 'dispute'; label: string; depositCents: number; leaseStart: string | null; moveOut: string }
  files: ManifestFile[]
  evidence: ManifestEvidence[]
  hashChain: { rows: ManifestChainRow[]; tipHash: string | null }
  audit: { rulesVersion: string; engineVersion: string; inputPath: string; resultPath: string }
  sharing: { events: { kind: string; atUtc: string; snapshotSha256?: string }[]; note: string }
  limitations: string[]
}

/** The canonical bytes of a manifest: what is written to `manifest.json` and what the anchor token covers. */
export function manifestBytes(manifest: BundleManifest): Uint8Array {
  return new TextEncoder().encode(canonicalize(manifest))
}

// ---- Validation ---------------------------------------------------------------------------------------

/** Item and room ids: UUIDs in accounts, short slugs in the demo. Always safe as a file-name segment. */
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const HEX64 = /^[0-9a-f]{64}$/
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const VERSION = /^[A-Za-z0-9._-]{1,40}$/
const TOKEN_PATH = /^timestamps\/[a-z0-9][a-z0-9-]{0,63}\.tsr$/
const FIXED_PATHS = new Set(['audit/input.json', 'audit/result.json', 'report.txt', 'verify.txt'])

type Rec = Record<string, unknown>
const fail = (code: string, message: string): never => {
  throw new ManifestError(code, message)
}
function rec(v: unknown, what: string, keys: readonly string[]): Rec {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail('bad_shape', `${what} must be an object.`)
  const r = v as Rec
  const extra = Object.keys(r).filter((k) => !keys.includes(k))
  if (extra.length) fail('unknown_field', `${what} has an unexpected field "${extra[0]}".`)
  const missing = keys.filter((k) => !(k in r))
  if (missing.length) fail('missing_field', `${what} is missing "${missing[0]}".`)
  return r
}
const str = (v: unknown, what: string, max = 500): string => (typeof v === 'string' && v.length <= max ? v : fail('bad_value', `${what} must be text of at most ${max} characters.`))
const int = (v: unknown, what: string, min = 0): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= min ? v : fail('bad_value', `${what} must be an integer of at least ${min}.`))
const match = (v: unknown, what: string, re: RegExp): string => {
  const s = str(v, what, 100)
  return re.test(s) ? s : fail('bad_value', `${what} has an unexpected format.`)
}
const oneOf = <T extends string>(v: unknown, what: string, allowed: readonly T[]): T => (allowed.includes(v as T) ? (v as T) : fail('bad_value', `${what} is not an accepted value.`))
const arr = (v: unknown, what: string, max: number): unknown[] => (Array.isArray(v) && v.length <= max ? v : fail('bad_value', `${what} must be a list of at most ${max} items.`))
const nullable = <T>(v: unknown, f: (x: unknown) => T): T | null => (v === null ? null : f(v))

function evidence(v: unknown, i: number): ManifestEvidence {
  const w = `evidence[${i}]`
  const e = rec(v, w, ['id', 'path', 'kind', 'mime', 'sha256', 'bytes', 'acquisition', 'provenance', 'tier', 'tierLabel', 'timestamp', 'reportedDate', 'roomId', 'phase', 'linkedBaselineId', 'tags', 'note'])
  const id = match(e.id, `${w}.id`, ID)
  const mime = oneOf(e.mime, `${w}.mime`, Object.keys(MIME_EXTENSION))
  const path = str(e.path, `${w}.path`, 100)
  if (path !== `evidence/${id}.${MIME_EXTENSION[mime]}`) fail('bad_value', `${w}.path does not match its id and type.`)
  const provenance = oneOf(e.provenance, `${w}.provenance`, PROVENANCE_VALUES)
  const tier = oneOf(String(e.tier), `${w}.tier`, ['1', '2'])
  // Rule: tier labels come from provenance.ts and are never retyped. A bundle that disagrees is refused.
  if (Number(tier) !== PROVENANCE_TIER[provenance]) fail('tier_mismatch', `${w} claims a tier that does not match its provenance.`)
  if (e.tierLabel !== PROVENANCE_LABELS[provenance]) fail('tier_label_mismatch', `${w} carries a provenance label that is not the official one.`)
  const ts = e.timestamp as Rec
  let timestamp: ManifestTimestamp
  if (ts && ts.status === 'rfc3161') {
    const t = rec(ts, `${w}.timestamp`, ['status', 'tokenPath', 'claimedGenTimeUtc', 'authority', 'at'])
    timestamp = {
      status: 'rfc3161',
      tokenPath: match(t.tokenPath, `${w}.timestamp.tokenPath`, TOKEN_PATH),
      claimedGenTimeUtc: match(t.claimedGenTimeUtc, `${w}.timestamp.claimedGenTimeUtc`, UTC),
      authority: str(t.authority, `${w}.timestamp.authority`, 100),
      at: oneOf(t.at, `${w}.timestamp.at`, ['capture', 'import', 'retry'] as const),
    }
  } else if (ts && ts.status === 'hash_chain') {
    const t = rec(ts, `${w}.timestamp`, ['status', 'seq'])
    timestamp = { status: 'hash_chain', seq: int(t.seq, `${w}.timestamp.seq`, 1) }
  } else if (ts && ts.status === 'none') {
    rec(ts, `${w}.timestamp`, ['status'])
    timestamp = { status: 'none' }
  } else return fail('bad_value', `${w}.timestamp has an unknown status.`)
  // Tier 1 live captures are timestamped by definition; a retroactive item can never be presented as one.
  if (provenance === 'live_tsa' && timestamp.status !== 'rfc3161') fail('provenance_mismatch', `${w} is labelled as externally timestamped but has no token.`)
  if (provenance === 'live_chain' && timestamp.status === 'none') fail('provenance_mismatch', `${w} is labelled as a hash-chain capture but has no chain entry.`)
  const rd = rec(e.reportedDate, `${w}.reportedDate`, ['value', 'source', 'flags'])
  return {
    id,
    path,
    kind: oneOf(e.kind, `${w}.kind`, EVIDENCE_KINDS),
    mime,
    sha256: match(e.sha256, `${w}.sha256`, HEX64),
    bytes: int(e.bytes, `${w}.bytes`, 1),
    acquisition: oneOf(e.acquisition, `${w}.acquisition`, ['in_app_capture', 'imported_file', 'uploaded_document'] as const),
    provenance,
    tier: Number(tier) as 1 | 2,
    tierLabel: e.tierLabel as string,
    timestamp,
    reportedDate: {
      value: match(rd.value, `${w}.reportedDate.value`, UTC),
      source: oneOf(rd.source, `${w}.reportedDate.source`, ['device_clock', 'exif', 'manual', 'document_date'] as const),
      flags: arr(rd.flags, `${w}.reportedDate.flags`, 20).map((f, j) => str(f, `${w}.reportedDate.flags[${j}]`, 60)),
    },
    roomId: nullable(e.roomId, (x) => match(x, `${w}.roomId`, ID)),
    phase: oneOf(e.phase, `${w}.phase`, ['move_in', 'move_out', 'other'] as const),
    linkedBaselineId: nullable(e.linkedBaselineId, (x) => match(x, `${w}.linkedBaselineId`, ID)),
    tags: arr(e.tags, `${w}.tags`, 30).map((t, j) => str(t, `${w}.tags[${j}]`, 100)),
    note: str(e.note, `${w}.note`, 2000),
  }
}

export function validateManifest(value: unknown): BundleManifest {
  const m = rec(value, 'The manifest', ['schema', 'bundleId', 'createdAtUtc', 'generator', 'workspace', 'files', 'evidence', 'hashChain', 'audit', 'sharing', 'limitations'])
  if (m.schema !== MANIFEST_SCHEMA) fail('unsupported_schema', `This bundle uses "${String(m.schema)}", which this verifier does not understand.`)
  const gen = rec(m.generator, 'generator', ['name', 'version'])
  const ws = rec(m.workspace, 'workspace', ['mode', 'label', 'depositCents', 'leaseStart', 'moveOut'])
  const chain = rec(m.hashChain, 'hashChain', ['rows', 'tipHash'])
  const audit = rec(m.audit, 'audit', ['rulesVersion', 'engineVersion', 'inputPath', 'resultPath'])
  const sharing = rec(m.sharing, 'sharing', ['events', 'note'])

  const files = arr(m.files, 'files', 1000).map((f, i): ManifestFile => {
    const r = rec(f, `files[${i}]`, ['path', 'role', 'sha256', 'bytes'])
    const path = str(r.path, `files[${i}].path`, 120)
    const role = oneOf(r.role, `files[${i}].role`, ['audit_input', 'audit_result', 'report', 'instructions', 'timestamp_token'] as const)
    if (role === 'timestamp_token' ? !TOKEN_PATH.test(path) : !FIXED_PATHS.has(path)) fail('bad_value', `files[${i}].path is not an allowed bundle file.`)
    return { path, role, sha256: match(r.sha256, `files[${i}].sha256`, HEX64), bytes: int(r.bytes, `files[${i}].bytes`, 0) }
  })
  const items = arr(m.evidence, 'evidence', 1000).map(evidence)
  const paths = new Set<string>()
  for (const p of [...files.map((f) => f.path), ...items.map((e) => e.path)]) {
    if (paths.has(p)) fail('duplicate_path', `The manifest lists "${p}" more than once.`)
    paths.add(p)
  }
  const ids = new Set(items.map((e) => e.id))
  if (ids.size !== items.length) fail('duplicate_path', 'The manifest lists an evidence id more than once.')
  for (const e of items) {
    if (e.timestamp.status === 'rfc3161') {
      const tp = e.timestamp.tokenPath
      const entry = files.find((f) => f.path === tp)
      if (!entry || entry.role !== 'timestamp_token') fail('bad_value', `The token for evidence ${e.id} is not listed among the files.`)
    }
    if (e.linkedBaselineId && !ids.has(e.linkedBaselineId)) fail('bad_value', `Evidence ${e.id} links to a baseline photo that is not in the bundle.`)
  }

  const rows = arr(chain.rows, 'hashChain.rows', 5000).map((r, i): ManifestChainRow => {
    const base = ['seq', 'itemSha256', 'capturedAtUtc', 'prevHash', 'chainHash']
    const x = rec(r, `hashChain.rows[${i}]`, typeof r === 'object' && r !== null && 'removed' in r ? [...base, 'removed'] : base)
    if ('removed' in x && x.removed !== true) fail('bad_value', `hashChain.rows[${i}].removed must be true when present.`)
    return {
      seq: int(x.seq, 'seq', 1),
      itemSha256: match(x.itemSha256, 'itemSha256', HEX64),
      capturedAtUtc: match(x.capturedAtUtc, 'capturedAtUtc', UTC),
      prevHash: match(x.prevHash, 'prevHash', HEX64),
      chainHash: match(x.chainHash, 'chainHash', HEX64),
      ...(x.removed === true ? { removed: true as const } : {}),
    }
  })

  const manifest: BundleManifest = {
    schema: MANIFEST_SCHEMA,
    bundleId: match(m.bundleId, 'bundleId', UUID),
    createdAtUtc: match(m.createdAtUtc, 'createdAtUtc', UTC),
    generator: { name: str(gen.name, 'generator.name', 60), version: match(gen.version, 'generator.version', VERSION) },
    workspace: {
      mode: oneOf(ws.mode, 'workspace.mode', ['protect', 'dispute'] as const),
      label: str(ws.label, 'workspace.label', 200),
      depositCents: int(ws.depositCents, 'workspace.depositCents'),
      leaseStart: nullable(ws.leaseStart, (x) => match(x, 'workspace.leaseStart', DATE)),
      moveOut: match(ws.moveOut, 'workspace.moveOut', DATE),
    },
    files,
    evidence: items,
    hashChain: { rows, tipHash: nullable(chain.tipHash, (x) => match(x, 'hashChain.tipHash', HEX64)) },
    audit: {
      rulesVersion: match(audit.rulesVersion, 'audit.rulesVersion', VERSION),
      engineVersion: match(audit.engineVersion, 'audit.engineVersion', VERSION),
      inputPath: oneOf(audit.inputPath, 'audit.inputPath', ['audit/input.json'] as const),
      resultPath: oneOf(audit.resultPath, 'audit.resultPath', ['audit/result.json'] as const),
    },
    sharing: {
      events: arr(sharing.events, 'sharing.events', 200).map((ev, i) => {
        const x = (typeof ev === 'object' && ev !== null ? ev : {}) as Rec
        const known = rec(ev, `sharing.events[${i}]`, 'snapshotSha256' in x ? ['kind', 'atUtc', 'snapshotSha256'] : ['kind', 'atUtc'])
        return {
          kind: str(known.kind, 'kind', 40),
          atUtc: match(known.atUtc, 'atUtc', UTC),
          ...('snapshotSha256' in known ? { snapshotSha256: match(known.snapshotSha256, 'snapshotSha256', HEX64) } : {}),
        }
      }),
      note: str(sharing.note, 'sharing.note', 500),
    },
    limitations: arr(m.limitations, 'limitations', 20).map((l, i) => str(l, `limitations[${i}]`, 500)),
  }
  if (!files.some((f) => f.path === manifest.audit.inputPath && f.role === 'audit_input') || !files.some((f) => f.path === manifest.audit.resultPath && f.role === 'audit_result')) {
    fail('bad_value', 'The audit input and result files must be listed among the files.')
  }
  return manifest
}

/** Parses manifest bytes: strict UTF-8 and JSON, canonical form required, then schema validation. */
export function parseManifest(bytes: Uint8Array): BundleManifest {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return fail('not_utf8', 'The manifest is not valid UTF-8 text.')
  }
  let value: unknown
  try {
    value = parseStrictJson(text)
  } catch (e) {
    if (e instanceof CanonicalError) return fail('bad_json', `The manifest is not acceptable JSON (${e.message}).`)
    throw e
  }
  if (canonicalize(value) !== text) fail('not_canonical', 'The manifest is not in canonical form, so it is not the file landlord.exe would have written.')
  return validateManifest(value)
}
