import { describe, expect, it } from 'vitest'
import { GENESIS_HASH, chainHash, nextChainRow, sha256Hex, verifyChain, type ChainRow } from './hash'

const A = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const B = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

describe('sha256Hex', () => {
  it('hashes bytes and array buffers identically', async () => {
    const bytes = new TextEncoder().encode('abc')
    expect(await sha256Hex(bytes)).toBe(A)
    expect(await sha256Hex(bytes.buffer)).toBe(A)
  })
})

describe('hash chain (Tier 1 fallback)', () => {
  async function build(): Promise<ChainRow[]> {
    const rows: ChainRow[] = []
    rows.push(await nextChainRow(undefined, A, '2023-09-01T10:00:00.000Z'))
    rows.push(await nextChainRow(rows[0], B, '2023-09-01T10:05:00.000Z'))
    rows.push(await nextChainRow(rows[1], A, '2023-09-01T10:09:00.000Z'))
    return rows
  }

  it('starts from the genesis hash and links each row to the previous one', async () => {
    const rows = await build()
    expect(rows[0].prevHash).toBe(GENESIS_HASH)
    expect(rows[1].prevHash).toBe(rows[0].chainHash)
    expect(rows.map((r) => r.seq)).toEqual([1, 2, 3])
    expect(await verifyChain(rows)).toEqual({ ok: true })
  })

  it('is deterministic and depends on every input', async () => {
    const base = await chainHash(GENESIS_HASH, A, '2023-09-01T10:00:00.000Z')
    expect(base).toBe(await chainHash(GENESIS_HASH, A, '2023-09-01T10:00:00.000Z'))
    expect(base).not.toBe(await chainHash(GENESIS_HASH, B, '2023-09-01T10:00:00.000Z'))
    expect(base).not.toBe(await chainHash(GENESIS_HASH, A, '2023-09-01T10:00:01.000Z'))
    expect(base).not.toBe(await chainHash(A, A, '2023-09-01T10:00:00.000Z'))
  })

  it('detects a changed item hash, a changed time, a removed row and a reorder', async () => {
    const rows = await build()
    expect(await verifyChain([rows[0], { ...rows[1], itemSha256: A }, rows[2]])).toMatchObject({ ok: false, brokenAtSeq: 2 })
    expect(await verifyChain([rows[0], { ...rows[1], capturedAtUtc: '2023-09-01T09:00:00.000Z' }, rows[2]])).toMatchObject({ ok: false, brokenAtSeq: 2 })
    expect(await verifyChain([rows[0], rows[2]])).toMatchObject({ ok: false, brokenAtSeq: 3 })
    expect(await verifyChain([rows[1], rows[0], rows[2]])).toMatchObject({ ok: false })
  })

  it('rejects malformed inputs', async () => {
    await expect(chainHash('xyz', A, '2023-09-01T10:00:00.000Z')).rejects.toThrow()
    await expect(chainHash(GENESIS_HASH, A, '2023-09-01 10:00')).rejects.toThrow(/UTC/)
    await expect(chainHash(GENESIS_HASH, A.toUpperCase(), '2023-09-01T10:00:00Z')).rejects.toThrow()
  })
})
