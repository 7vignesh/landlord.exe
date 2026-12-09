import { bytesToHex } from './bytes'

/** SHA-256 of a file or buffer, lowercase hex. Uses Web Crypto (browser and Node 22). */
export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  // Copy typed arrays so Web Crypto always receives a plain ArrayBuffer-backed view.
  const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return bytesToHex(new Uint8Array(digest))
}

export async function sha256HexOfText(text: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(text))
}

/** `prev_hash` of the first row in a workspace's chain. */
export const GENESIS_HASH = '0'.repeat(64)

const HEX64 = /^[0-9a-f]{64}$/
/** UTC ISO-8601 with a `Z` suffix, for example 2023-09-01T10:15:30.000Z. */
const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/

/**
 * chain_hash = SHA-256( prev_hash || item_sha256 || captured_at_utc ), as UTF-8 text.
 * The two hashes are fixed-width hex, so plain concatenation is unambiguous.
 * This proves order within one workspace. It is not an external timestamp.
 */
export async function chainHash(prevHash: string, itemSha256: string, capturedAtUtc: string): Promise<string> {
  if (!HEX64.test(prevHash)) throw new Error('prevHash must be 64 lowercase hex characters')
  if (!HEX64.test(itemSha256)) throw new Error('itemSha256 must be 64 lowercase hex characters')
  if (!UTC_ISO.test(capturedAtUtc)) throw new Error('capturedAtUtc must be a UTC ISO-8601 string ending in Z')
  return sha256HexOfText(prevHash + itemSha256 + capturedAtUtc)
}

export interface ChainRow {
  seq: number
  itemSha256: string
  capturedAtUtc: string
  prevHash: string
  chainHash: string
  /** Set when the tenant later deleted the file this row covered. The row stays so the chain is continuous; the file is gone. */
  removed?: true
}

/** Builds the next row for a chain whose current tip is `previous` (or undefined for a new chain). */
export async function nextChainRow(
  previous: Pick<ChainRow, 'seq' | 'chainHash'> | undefined,
  itemSha256: string,
  capturedAtUtc: string,
): Promise<ChainRow> {
  const prevHash = previous?.chainHash ?? GENESIS_HASH
  return {
    seq: (previous?.seq ?? 0) + 1,
    itemSha256,
    capturedAtUtc,
    prevHash,
    chainHash: await chainHash(prevHash, itemSha256, capturedAtUtc),
  }
}

export interface ChainVerification {
  ok: boolean
  /** seq of the first row that fails, if any. */
  brokenAtSeq?: number
  reason?: string
}

/** Recomputes every link. Rows must be given in `seq` order starting at 1. */
export async function verifyChain(rows: readonly ChainRow[]): Promise<ChainVerification> {
  let prev = GENESIS_HASH
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (row.seq !== i + 1) return { ok: false, brokenAtSeq: row.seq, reason: 'sequence gap or reorder' }
    if (row.prevHash !== prev) return { ok: false, brokenAtSeq: row.seq, reason: 'prev_hash does not match the previous row' }
    const expected = await chainHash(row.prevHash, row.itemSha256, row.capturedAtUtc)
    if (row.chainHash !== expected) return { ok: false, brokenAtSeq: row.seq, reason: 'chain_hash does not match its inputs' }
    prev = row.chainHash
  }
  return { ok: true }
}
