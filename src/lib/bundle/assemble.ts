/**
 * Builds a bundle from bytes that are already in memory. Pure apart from the injected `stamp` call:
 * the browser export (buildBundle.ts), the sample-bundle script and the tests all use this one function,
 * so they cannot drift apart.
 */
import { sha256Hex } from '../hash'
import { PROVENANCE_LABELS, PROVENANCE_TIER } from '../provenance'
import {
  ANCHOR_PATH,
  MANIFEST_PATH,
  MANIFEST_SCHEMA,
  MIME_EXTENSION,
  manifestBytes,
  validateManifest,
  type BundleManifest,
  type ManifestChainRow,
  type ManifestEvidence,
  type ManifestFile,
} from '../verify/manifest'
import { LIMITATIONS } from '../verify/verifyBundle'
import { zipParts } from '../verify/zip'

export interface BundleEvidenceInput extends Omit<ManifestEvidence, 'path' | 'sha256' | 'bytes' | 'tier' | 'tierLabel' | 'timestamp'> {
  data: Uint8Array
  timestamp:
    | { status: 'rfc3161'; tsr: Uint8Array; genTimeUtc: string; authority: string; at: 'capture' | 'import' | 'retry' }
    | { status: 'hash_chain'; seq: number }
    | { status: 'none' }
}

export interface BundleInput {
  bundleId: string
  createdAtUtc: string
  generatorVersion: string
  workspace: BundleManifest['workspace']
  evidence: BundleEvidenceInput[]
  hashChain: ManifestChainRow[]
  audit: { rulesVersion: string; engineVersion: string; input: Uint8Array; result: Uint8Array }
  reportText: string
  sharingEvents: BundleManifest['sharing']['events']
}

/**
 * Requests an RFC 3161 token over `data` (the manifest bytes). Returns undefined when no authority is
 * available; the bundle is then produced unanchored and says so.
 */
export type Stamper = (data: Uint8Array) => Promise<Uint8Array | undefined>

export interface AssembledBundle {
  manifest: BundleManifest
  manifestBytes: Uint8Array
  anchored: boolean
  /** The ZIP, as parts (avoids one large copy in the browser). */
  parts: Uint8Array[]
  fileName: string
}

const enc = new TextEncoder()
const SHARING_NOTE = 'These events were recorded by the ClearDeposit service. They are not independently verifiable and do not identify anyone.'

export async function assembleBundle(input: BundleInput, stamp: Stamper, verifyText: string): Promise<AssembledBundle> {
  const files = new Map<string, Uint8Array>()
  const listed: ManifestFile[] = []
  const add = async (path: string, role: ManifestFile['role'], data: Uint8Array) => {
    files.set(path, data)
    listed.push({ path, role, sha256: await sha256Hex(data), bytes: data.length })
  }

  const evidence: ManifestEvidence[] = []
  for (const e of [...input.evidence].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const ext = MIME_EXTENSION[e.mime]
    if (!ext) throw new Error(`Unsupported file type ${e.mime}.`)
    const path = `evidence/${e.id}.${ext}`
    files.set(path, e.data)
    let timestamp: ManifestEvidence['timestamp']
    if (e.timestamp.status === 'rfc3161') {
      const tokenPath = `timestamps/${e.id}.tsr`
      await add(tokenPath, 'timestamp_token', e.timestamp.tsr)
      timestamp = { status: 'rfc3161', tokenPath, claimedGenTimeUtc: e.timestamp.genTimeUtc, authority: e.timestamp.authority, at: e.timestamp.at }
    } else timestamp = e.timestamp
    const { data, ...rest } = e
    evidence.push({
      ...rest,
      path,
      sha256: await sha256Hex(data),
      bytes: data.length,
      tier: PROVENANCE_TIER[e.provenance],
      tierLabel: PROVENANCE_LABELS[e.provenance],
      timestamp,
    })
  }
  await add('audit/input.json', 'audit_input', input.audit.input)
  await add('audit/result.json', 'audit_result', input.audit.result)
  await add('report.txt', 'report', enc.encode(input.reportText))
  await add('verify.txt', 'instructions', enc.encode(verifyText))

  const rows = [...input.hashChain].sort((a, b) => a.seq - b.seq)
  const manifest = validateManifest({
    schema: MANIFEST_SCHEMA,
    bundleId: input.bundleId,
    createdAtUtc: input.createdAtUtc,
    generator: { name: 'ClearDeposit', version: input.generatorVersion },
    workspace: input.workspace,
    files: listed.sort((a, b) => (a.path < b.path ? -1 : 1)),
    evidence,
    hashChain: { rows, tipHash: rows.length ? rows[rows.length - 1].chainHash : null },
    audit: { rulesVersion: input.audit.rulesVersion, engineVersion: input.audit.engineVersion, inputPath: 'audit/input.json', resultPath: 'audit/result.json' },
    sharing: { events: input.sharingEvents, note: SHARING_NOTE },
    limitations: [...LIMITATIONS],
  })
  const bytes = manifestBytes(manifest)
  files.set(MANIFEST_PATH, bytes)
  const token = await stamp(bytes)
  if (token) files.set(ANCHOR_PATH, token)

  const day = input.createdAtUtc.slice(0, 10).replace(/-/g, '')
  const fileName = `cleardeposit-bundle-${day}-${input.bundleId.slice(0, 8)}${token ? '' : '-UNANCHORED'}.zip`
  return { manifest, manifestBytes: bytes, anchored: Boolean(token), parts: zipParts(files), fileName }
}

/**
 * verify.txt lists the token paths, which are only known once the manifest is built, so assembly runs twice:
 * once to learn the manifest, once with the instructions included (and listed in the manifest).
 */
export async function assembleWithInstructions(
  input: BundleInput,
  stamp: Stamper,
  buildText: (manifest: BundleManifest) => string,
): Promise<AssembledBundle> {
  const draft = await assembleBundle(input, async () => undefined, '')
  return assembleBundle(input, stamp, buildText(draft.manifest))
}