import { describe, expect, it } from 'vitest'
import { decideExif } from './trust'

const at = '2020-01-01T09:00:00.000Z'
describe('decideExif (EXIF from the stored file only)', () => {
  it('retro_exif with no EXIF date in the file becomes a manually reported date', () => {
    expect(decideExif({ provenance: 'retro_exif', capturedAtUtc: at, claimedExif: { dateTimeOriginal: '2020-01-01T09:00:00' }, fileExif: {} })).toEqual({ provenance: 'retro_manual', capturedAtUtc: at, exif: {}, flags: ['no_exif_date'] })
  })
  it('uses the file EXIF, not the claim, and flags a difference', () => {
    const d = decideExif({ provenance: 'retro_exif', capturedAtUtc: at, claimedExif: { dateTimeOriginal: '2020-01-01T09:00:00' }, fileExif: { dateTimeOriginal: '2023-09-02T18:20:11', offset: '+05:30' } })
    expect(d).toEqual({ provenance: 'retro_exif', capturedAtUtc: '2023-09-02T12:50:11.000Z', exif: { dateTimeOriginal: '2023-09-02T18:20:11', offset: '+05:30' }, flags: ['exif_claim_differs_from_file'] })
  })
  it('a matching claim is not flagged; a missing offset is', () => {
    expect(decideExif({ provenance: 'retro_exif', capturedAtUtc: at, claimedExif: { dateTimeOriginal: '2023-09-02T18:20:11' }, fileExif: { dateTimeOriginal: '2023-09-02T18:20:11' } }).flags).toEqual(['offset_unknown'])
  })
  it('a manually dated photo is flagged no_exif_date only when the file really has none; documents never', () => {
    expect(decideExif({ provenance: 'retro_manual', capturedAtUtc: at, claimedExif: {}, fileExif: {} }).flags).toEqual(['no_exif_date'])
    expect(decideExif({ provenance: 'retro_manual', capturedAtUtc: at, claimedExif: {}, fileExif: { dateTimeOriginal: '2023-09-02T18:20:11' } }).flags).toEqual([])
    expect(decideExif({ provenance: 'retro_manual', capturedAtUtc: at, claimedExif: {}, fileExif: {}, isPhoto: false }).flags).toEqual([])
  })
  it('live captures are untouched', () => {
    expect(decideExif({ provenance: 'live_chain', capturedAtUtc: at, claimedExif: { dateTimeOriginal: 'x' }, fileExif: {} })).toEqual({ provenance: 'live_chain', capturedAtUtc: at, exif: {}, flags: [] })
  })
})
