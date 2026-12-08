import { beforeEach, describe, expect, it } from 'vitest'
import { verifyChain } from '@/lib/hash'
import { demoRepository, resetDemo } from '@/lib/repo/demoRepo'
import { requestTimestamp } from '@/lib/tsa/client'
import { fakeTimeStampResponse } from '@/lib/tsa/testing'
import { prepareRetroImport } from '@/lib/capture'
import { UnsupportedImageError, parseTags, readRetroDraft, saveLiveCapture, saveRetroImport } from '@/lib/saveCapture'

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4)
const file = (name = 'a.png', type = 'image/png', bytes: Uint8Array = PNG) => new File([bytes as BlobPart], name, { type })
const NONCE = Uint8Array.of(9, 8, 7, 6, 5, 4, 3, 2)

const goodTsa: typeof fetch = async (_u, init) => {
  const body = init?.body as Uint8Array
  const hashHex = Array.from(body.slice(24, 56), (b) => b.toString(16).padStart(2, '0')).join('')
  return new Response(fakeTimeStampResponse({ hash: hashHex, nonce: body.slice(body.length - 11, body.length - 3) }) as BodyInit, { headers: { 'x-tsa-name': 'DigiCert', 'x-tsa-url': 'http://timestamp.digicert.com' } })
}
const down: typeof fetch = async () => {
  throw new Error('Failed to fetch')
}

beforeEach(() => resetDemo())

describe('saving a Tier 1 capture into the demo workspace', () => {
  it('stores a live_tsa item with a real hash and a receipt when a time authority answers', async () => {
    const result = await saveLiveCapture({
      repo: demoRepository, file: file(), roomId: 'kitchen', phase: 'move_in', note: 'Fridge', tags: ['dent'],
      deps: { requestTs: (h) => requestTimestamp(h, { fetchFn: goodTsa, nonce: NONCE }) },
    })
    expect(result.provenance).toBe('live_tsa')
    const ws = await demoRepository.load()
    const saved = ws.evidence.find((e) => e.note === 'Fridge')!
    expect(saved.provenance).toBe('live_tsa')
    expect(saved.sha256).toBe(result.sha256)
    expect(saved.timestamp?.simulated).toBe(false)
    expect(saved.timestamp?.tsaName).toBe('DigiCert')
    expect(saved.tags).toEqual(['dent'])
    expect(saved.chain).toBeUndefined()
  })

  it('falls back to a verifiable hash chain, labelled live_chain, when no authority answers', async () => {
    const before = await demoRepository.chainTip()
    expect(before?.seq).toBe(1) // the seeded living-room photo is already in the chain
    const result = await saveLiveCapture({
      repo: demoRepository, file: file('b.png'), roomId: 'kitchen', phase: 'move_in', note: 'Oven', tags: [],
      deps: { requestTs: (h) => requestTimestamp(h, { fetchFn: down }) },
    })
    expect(result.provenance).toBe('live_chain')
    expect(result.chain?.seq).toBe(2)
    expect(result.chain?.prevHash).toBe(before!.chainHash)
    const ws = await demoRepository.load()
    const saved = ws.evidence.find((e) => e.note === 'Oven')!
    expect(saved.provenance).toBe('live_chain')
    expect(saved.timestamp).toBeUndefined()
    expect((await demoRepository.chainTip())?.seq).toBe(2)
    const rows = ws.evidence.filter((e) => e.chain).sort((a, b) => a.chain!.seq - b.chain!.seq)
    expect(rows.map((r) => r.chain!.seq)).toEqual([1, 2])
    expect(await verifyChain([
      { seq: 1, itemSha256: rows[0].sha256, capturedAtUtc: rows[0].capturedAtUtc, prevHash: '0'.repeat(64), chainHash: rows[0].chain!.chainHash },
      { seq: 2, itemSha256: rows[1].sha256, capturedAtUtc: rows[1].capturedAtUtc, prevHash: rows[0].chain!.chainHash, chainHash: rows[1].chain!.chainHash },
    ])).toEqual({ ok: true })
  })

  it('links a move-out photo to its move-in baseline', async () => {
    await saveLiveCapture({
      repo: demoRepository, file: file('c.png'), roomId: 'kitchen', phase: 'move_out', baselineItemId: 'mi-kitchen-1', note: 'Retake', tags: [],
      deps: { requestTs: (h) => requestTimestamp(h, { fetchFn: down }) },
    })
    const ws = await demoRepository.load()
    expect(ws.evidence.filter((e) => e.phase === 'move_out' && e.baselineItemId === 'mi-kitchen-1')).toHaveLength(2)
  })

  it('refuses a file type the evidence table does not accept', async () => {
    await expect(saveLiveCapture({ repo: demoRepository, file: file('x.gif', 'image/gif'), roomId: 'kitchen', phase: 'move_in', note: '', tags: [] })).rejects.toBeInstanceOf(UnsupportedImageError)
  })
})

describe('saving a Tier 2 retroactive import', () => {
  const lease = { leaseStartISO: '2023-09-01', nowISO: '2026-01-01T00:00:00.000Z' }

  it('keeps the file hash but never attaches a timestamp, and labels it retro_manual without EXIF', async () => {
    const draft = await readRetroDraft(file('whatsapp.png'), 'bedroom', 'd1')
    expect(draft.exif.dateTimeOriginal).toBeUndefined()
    expect(await saveRetroImport({ repo: demoRepository, draft, ...lease })).toBe(false) // needs a date first
    draft.manualDate = '2023-08-30'
    draft.note = 'Wardrobe'
    expect(await saveRetroImport({ repo: demoRepository, draft, ...lease })).toBe(true)
    const saved = (await demoRepository.load()).evidence.find((e) => e.note === 'Wardrobe')!
    expect(saved.provenance).toBe('retro_manual')
    expect(saved.timestamp).toBeUndefined()
    expect(saved.chain).toBeUndefined()
    expect(saved.flags).toEqual(['no_exif_date'])
    expect(saved.phase).toBe('move_in')
  })

  it('treats an EXIF-dated import as retro_exif and flags a date after the lease started', async () => {
    const out = await prepareRetroImport({ bytes: PNG, exif: { dateTimeOriginal: '2023-12-01T10:00:00', offset: '+05:30' }, ...lease })
    expect(out.ok && out.item.provenance).toBe('retro_exif')
    expect(out.ok && out.item.flags).toEqual(['date_after_lease_start'])
  })
})

describe('demo repository', () => {
  it('discards every edit on reset', async () => {
    await demoRepository.saveClaim({ id: 'x', description: 'Extra', category: 'repair', amountCents: 100 })
    expect((await demoRepository.load()).claims).toHaveLength(7)
    resetDemo()
    expect((await demoRepository.load()).claims).toHaveLength(6)
  })

  it('purges evidence and share events but keeps the claims', async () => {
    const receipt = await demoRepository.purge()
    expect(receipt.objectsDeleted).toBe(8)
    expect(receipt.rowsDeleted).toBe(8 + 1 + 2) // photos + one seeded chain row + two share events
    const ws = await demoRepository.load()
    expect(ws.evidence).toHaveLength(0)
    expect(ws.share.events).toHaveLength(0)
    expect(ws.claims).toHaveLength(6)
    expect(ws.claims.every((c) => !c.baselineItemId && !c.moveOutItemId)).toBe(true)
  })

  it('parses defect tags into clean slugs', () => {
    expect(parseTags(' Wall Scuff, nail-holes ,, wall-scuff')).toEqual(['wall-scuff', 'nail-holes'])
  })
})
