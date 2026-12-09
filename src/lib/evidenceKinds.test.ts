import { describe, expect, it } from 'vitest'
import { sniffMime } from './evidenceKinds'

const b = (...v: number[]) => Uint8Array.from(v)
const s = (text: string) => new TextEncoder().encode(text)

describe('sniffMime', () => {
  it('recognises the accepted types from their content', () => {
    expect(sniffMime(s('%PDF-1.7\n...'))).toBe('application/pdf')
    expect(sniffMime(b(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg')
    expect(sniffMime(b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png')
    expect(sniffMime(s('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
    expect(sniffMime(s('\0\0\0\x18ftypheic'))).toBe('image/heic')
  })

  it('refuses everything else, whatever the file is called', () => {
    expect(sniffMime(s('MZ\x90\0'))).toBeUndefined() // a Windows program renamed .pdf
    expect(sniffMime(s('PK\x03\x04'))).toBeUndefined() // a ZIP or Office file
    expect(sniffMime(s('<html><script>'))).toBeUndefined()
    expect(sniffMime(new Uint8Array(0))).toBeUndefined()
  })
})
