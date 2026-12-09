/**
 * Binds the calculation input to the sealed manifest.
 *
 * Re-running the rules over `audit/input.json` only shows the result follows from that input. This checks that the
 * input describes the same lease and the same evidence as the manifest, so a bundle cannot carry one story in the
 * manifest and another in the calculation. A match shows the two records agree. It does not show that either is true.
 *
 * No DOM, Node or backend imports: this file is part of the portable verifier.
 */
import { parseStrictJson } from './canonical'
import type { BundleManifest } from './manifest'

const INPUT_SCHEMA = 'cleardeposit.audit-input/2'
type Rec = Record<string, unknown>
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Returns a human-readable list of disagreements. Empty means the input and the manifest agree. */
export function auditInputMismatches(manifest: BundleManifest, inputBytes: Uint8Array): string[] {
  let input: unknown
  try {
    input = parseStrictJson(new TextDecoder('utf-8', { fatal: true }).decode(inputBytes))
  } catch {
    return ['The calculation input is not readable JSON.']
  }
  if (!isRec(input) || input.schema !== INPUT_SCHEMA) return ['The calculation input is not in the format this verifier can compare with the manifest.']
  const out: string[] = []
  if (input.rulesVersion !== manifest.audit.rulesVersion) out.push('The input names different calculation rules than the manifest.')

  const lease = input.lease
  if (!isRec(lease)) return [...out, 'The input has no lease section.']
  if (lease.depositCents !== manifest.workspace.depositCents) out.push(`The deposit in the input (${String(lease.depositCents)} cents) differs from the manifest (${manifest.workspace.depositCents} cents).`)
  if (lease.startISO !== manifest.workspace.leaseStart) out.push('The move-in date in the input differs from the manifest.')
  if (lease.endISO !== manifest.workspace.moveOut) out.push('The move-out date in the input differs from the manifest.')

  const listed = Array.isArray(input.evidence) ? input.evidence : null
  if (!listed) return [...out, 'The input has no evidence list.']
  const byId = new Map<string, Rec>()
  for (const e of listed) {
    if (!isRec(e) || typeof e.id !== 'string' || byId.has(e.id)) return [...out, 'The input evidence list is malformed.']
    byId.set(e.id, e)
  }
  const ids = new Set(manifest.evidence.map((e) => e.id))
  for (const id of byId.keys()) if (!ids.has(id)) out.push(`The input counts evidence "${id}", which is not in the manifest.`)
  for (const m of manifest.evidence) {
    const e = byId.get(m.id)
    if (!e) {
      out.push(`Evidence "${m.id}" is in the manifest but not in the calculation input.`)
      continue
    }
    if (e.kind !== m.kind) out.push(`Evidence "${m.id}": the kind differs between input and manifest.`)
    if (e.phase !== m.phase) out.push(`Evidence "${m.id}": the phase differs between input and manifest.`)
    if ((e.roomId ?? null) !== m.roomId) out.push(`Evidence "${m.id}": the room differs between input and manifest.`)
    if (e.tier !== m.tier) out.push(`Evidence "${m.id}": the tier differs between input (${String(e.tier)}) and manifest (${m.tier}).`)
    const tags = Array.isArray(e.tags) ? e.tags.map(String).sort() : null
    if (!tags || tags.join('\u0000') !== [...m.tags].sort().join('\u0000')) out.push(`Evidence "${m.id}": the tags differ between input and manifest.`)
  }
  if (Array.isArray(input.claims)) {
    for (const c of input.claims) {
      if (isRec(c) && typeof c.invoiceItemId === 'string' && !ids.has(c.invoiceItemId)) out.push(`A claim cites invoice document "${c.invoiceItemId}", which is not in the manifest.`)
    }
  }
  return out
}
