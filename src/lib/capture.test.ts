import { describe, expect, it } from 'vitest'
import { bytesToBase64 } from './bytes'
import { prepareLiveCapture, prepareRetroImport, verifyFileHash } from './capture'
import { sha256Hex, verifyChain } from './hash'
import { requestTimestamp } from './tsa/client'
import { fakeTimeStampResponse } from './tsa/testing'

const BYTES = new TextEncoder().encode('abc')
const ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const NOW = () => new Date('2025-09-01T09:05:30.000Z')
const NONCE = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8)

/** A fetch that answers like a TSA that echoes our nonce. */
const goodTsa: typeof fetch = async (_url, init) => {
  const body = init?.body as Uint8Array
  const hashHex = Array.from(body.slice(24, 56), (b) => b.toString(16).padStart(2, '0')).join('')
  const resp = fakeTimeStampResponse({ hash: hashHex, nonce: body.slice(body.length - 3 - 8, body.length - 3) })
  return new Response(resp as BodyInit, { status: 200, headers: { 'x-tsa-name': 'DigiCert', 'x-tsa-url': 'http://timestamp.digicert.com' } })
}

describe('requestTimestamp', () => {
  it('returns a receipt for a granted token that covers the hash and nonce', async () => {
    const result = await requestTimestamp(ABC, { fetchFn: goodTsa, nonce: NONCE })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.receipt.tsaName).toBe('DigiCert')
      expect(result.receipt.tsaUrl).toBe('http://timestamp.digicert.com')
      expect(result.receipt.genTimeUtc).toBe('2025-09-01T10:15:30Z')
      expect(result.receipt.tsrBase64.length).toBeGreaterThan(40)
    }
  })

  it('posts the DER request to the server relay, not to an authority directly', async () => {
    const seen: string[] = []
    const spy: typeof fetch = async (url, init) => {
      seen.push(String(url))
      expect(new Headers(init?.headers).get('content-type')).toBe('application/timestamp-query')
      return goodTsa(url, init)
    }
    const result = await requestTimestamp(ABC, { fetchFn: spy, nonce: NONCE })
    expect(seen).toEqual(['/api/timestamp'])
    expect(result.ok).toBe(true)
  })

  it('reports the relay error message when no authority answered', async () => {
    const relayDown: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'No time authority answered (DigiCert: HTTP 502; Sectigo: timeout).' } }), { status: 502, headers: { 'content-type': 'application/json' } })
    const result = await requestTimestamp(ABC, { fetchFn: relayDown, nonce: NONCE })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors[0]).toContain('DigiCert: HTTP 502')
  })
  it('rejects a token that covers a different hash', async () => {
    const wrong: typeof fetch = async () => new Response(fakeTimeStampResponse({ hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', nonce: NONCE }) as BodyInit)
    const result = await requestTimestamp(ABC, { fetchFn: wrong, nonce: NONCE })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.join(' ')).toContain('different hash')
  })

  it('reports network errors from every authority', async () => {
    const down: typeof fetch = async () => {
      throw new Error('Failed to fetch')
    }
    const result = await requestTimestamp(ABC, { fetchFn: down })
    expect(result).toMatchObject({ ok: false })
    if (!result.ok) expect(result.errors).toEqual(['Failed to fetch'])
  })
})

describe('prepareLiveCapture (Tier 1)', () => {
  it('hashes the file and keeps the RFC 3161 receipt as live_tsa', async () => {
    const result = await prepareLiveCapture(BYTES, {
      now: NOW,
      requestTs: (hash) => requestTimestamp(hash, { fetchFn: goodTsa, nonce: NONCE }),
    })
    expect(result.sha256).toBe(ABC)
    expect(result.provenance).toBe('live_tsa')
    expect(result.capturedAtUtc).toBe('2025-09-01T09:05:30.000Z')
    expect(result.receipt?.tsrBase64).toBeTruthy()
    expect(result.chain).toBeUndefined()
  })

  it('falls back to a hash chain, labelled live_chain, when no authority answers', async () => {
    const result = await prepareLiveCapture(BYTES, {
      now: NOW,
      requestTs: async () => ({ ok: false, errors: ['DigiCert: HTTP 502', 'Sectigo: Failed to fetch'] }),
    })
    expect(result.provenance).toBe('live_chain')
    expect(result.receipt).toBeUndefined()
    expect(result.chain?.seq).toBe(1)
    expect(result.fallbackReason).toContain('DigiCert')
    expect(await verifyChain([result.chain!])).toEqual({ ok: true })
  })

  it('extends an existing chain', async () => {
    const first = await prepareLiveCapture(BYTES, { now: NOW, requestTs: async () => ({ ok: false, errors: [] }) })
    const second = await prepareLiveCapture(new TextEncoder().encode('second'), {
      now: () => new Date('2025-09-01T09:06:00.000Z'),
      chainTip: { seq: first.chain!.seq, chainHash: first.chain!.chainHash },
      requestTs: async () => ({ ok: false, errors: [] }),
    })
    expect(second.chain?.seq).toBe(2)
    expect(await verifyChain([first.chain!, second.chain!])).toEqual({ ok: true })
  })
})

describe('prepareRetroImport (Tier 2)', () => {
  const ctx = { leaseStartISO: '2023-09-01', nowISO: '2026-01-01T00:00:00.000Z' }

  it('labels an EXIF-dated photo retro_exif and never attaches a timestamp token', async () => {
    const out = await prepareRetroImport({ bytes: BYTES, exif: { dateTimeOriginal: '2023-08-31T18:20:11', offset: '+05:30' }, ...ctx })
    expect(out.ok).toBe(true)
    if (out.ok) {
      expect(out.item.provenance).toBe('retro_exif')
      expect(out.item.capturedAtUtc).toBe('2023-08-31T12:50:11.000Z')
      expect(out.item.exifDateTimeOriginal).toBe('2023-08-31T18:20:11')
      expect(out.item.flags).toEqual([])
      expect('receipt' in out.item).toBe(false)
    }
  })

  it('asks for a manual date when the file has none, then labels it retro_manual', async () => {
    const needs = await prepareRetroImport({ bytes: BYTES, exif: {}, ...ctx })
    expect(needs).toEqual({ ok: false, needsManualDate: true, sha256: ABC })
    const done = await prepareRetroImport({ bytes: BYTES, exif: {}, manualDate: '2023-09-01', ...ctx })
    expect(done.ok && done.item.provenance).toBe('retro_manual')
    expect(done.ok && done.item.flags).toEqual(['no_exif_date'])
  })

  it('flags a photo dated after the lease started', async () => {
    const out = await prepareRetroImport({ bytes: BYTES, exif: { dateTimeOriginal: '2023-10-05T10:00:00', offset: '+00:00' }, ...ctx })
    expect(out.ok && out.item.flags).toContain('date_after_lease_start')
  })
})

describe('verifyFileHash', () => {
  it('detects a changed file', async () => {
    expect(await verifyFileHash(BYTES, ABC)).toBe(true)
    expect(await verifyFileHash(new TextEncoder().encode('abd'), ABC)).toBe(false)
    expect(await sha256Hex(BYTES)).toBe(ABC)
    expect(bytesToBase64(BYTES)).toBe('YWJj')
  })
})
