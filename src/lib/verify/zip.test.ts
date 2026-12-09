import { describe, expect, it } from 'vitest'
import { DEFAULT_ZIP_LIMITS, ZipError, crc32, isSafeEntryName, readZip, writeZip } from './zip'

const enc = new TextEncoder()
const bytes = (s: string) => enc.encode(s)

/** A raw archive builder that can produce what the real writer refuses to: used to attack the reader. */
interface RawEntry {
  name: string
  data?: Uint8Array
  flags?: number
  method?: number
  centralExtra?: Uint8Array
  localName?: string
  crc?: number
  localSize?: number
  centralSize?: number
  madeBy?: number
  externalAttrs?: number
}
interface RawOptions {
  comment?: Uint8Array
  trailing?: Uint8Array
  gap?: Uint8Array
  cdOffsetDelta?: number
  entriesClaimed?: number
}
function raw(entries: RawEntry[], opt: RawOptions = {}): Uint8Array {
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  const push = (b: Uint8Array) => {
    chunks.push(b)
    offset += b.length
  }
  if (opt.gap) push(opt.gap)
  for (const e of entries) {
    const data = e.data ?? bytes('x')
    const name = bytes(e.localName ?? e.name)
    const cname = bytes(e.name)
    const crc = e.crc ?? crc32(data)
    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, e.flags ?? 0, true)
    lv.setUint16(8, e.method ?? 0, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, e.localSize ?? data.length, true)
    lv.setUint32(22, e.localSize ?? data.length, true)
    lv.setUint16(26, name.length, true)
    local.set(name, 30)
    const headerAt = offset
    push(local)
    push(data)
    const extra = e.centralExtra ?? new Uint8Array(0)
    const c = new Uint8Array(46 + cname.length + extra.length)
    const cv = new DataView(c.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, e.madeBy ?? 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, e.flags ?? 0, true)
    cv.setUint16(10, e.method ?? 0, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, e.centralSize ?? data.length, true)
    cv.setUint32(24, e.centralSize ?? data.length, true)
    cv.setUint16(28, cname.length, true)
    cv.setUint16(30, extra.length, true)
    cv.setUint32(38, e.externalAttrs ?? 0, true)
    cv.setUint32(42, headerAt, true)
    c.set(cname, 46)
    c.set(extra, 46 + cname.length)
    central.push(c)
  }
  const cdOffset = offset
  for (const c of central) push(c)
  const comment = opt.comment ?? new Uint8Array(0)
  const end = new Uint8Array(22 + comment.length)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, opt.entriesClaimed ?? entries.length, true)
  ev.setUint16(10, opt.entriesClaimed ?? entries.length, true)
  ev.setUint32(12, offset - cdOffset, true)
  ev.setUint32(16, cdOffset + (opt.cdOffsetDelta ?? 0), true)
  ev.setUint16(20, comment.length, true)
  end.set(comment, 22)
  push(end)
  if (opt.trailing) push(opt.trailing)
  const out = new Uint8Array(offset)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

const reason = (fn: () => unknown): string => {
  try {
    fn()
  } catch (e) {
    if (e instanceof ZipError) return e.code
    throw e
  }
  return 'accepted'
}

describe('zip writer and reader', () => {
  const files = [
    { name: 'manifest.json', data: bytes('{"a":1}') },
    { name: 'evidence/photo-1.jpg', data: new Uint8Array([1, 2, 3, 255, 0]) },
    { name: 'audit/result.json', data: bytes('{}') },
    { name: 'empty.txt', data: new Uint8Array(0) },
  ]

  it('round-trips, in directory order, with the original bytes', () => {
    const entries = readZip(writeZip(files))
    expect(entries.map((e) => e.name)).toEqual(['audit/result.json', 'empty.txt', 'evidence/photo-1.jpg', 'manifest.json'])
    expect([...entries.find((e) => e.name === 'evidence/photo-1.jpg')!.data]).toEqual([1, 2, 3, 255, 0])
  })

  it('is deterministic: input order does not change the bytes', () => {
    const a = writeZip(files)
    const b = writeZip([...files].reverse())
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
  })

  it('refuses to write unsafe or duplicate names', () => {
    expect(reason(() => writeZip([{ name: '../x', data: bytes('x') }]))).toBe('unsafe_name')
    expect(reason(() => writeZip([{ name: 'a.txt', data: bytes('x') }, { name: 'a.txt', data: bytes('y') }]))).toBe('duplicate_name')
  })

  it('reads an archive from an offset view (as a File slice would be)', () => {
    const inner = writeZip(files)
    const padded = new Uint8Array(inner.length + 10)
    padded.set(inner, 5)
    expect(readZip(padded.subarray(5, 5 + inner.length)).length).toBe(4)
  })
})

describe('hostile archives are rejected with a reason, never accepted', () => {
  const ok = [{ name: 'manifest.json' }]

  it.each([
    ['parent traversal', '../evil.txt'],
    ['nested traversal', 'a/../../evil.txt'],
    ['absolute path', '/etc/passwd'],
    ['drive letter', 'c:/windows/x.txt'],
    ['backslash', 'a\\b.txt'],
    ['uppercase', 'Manifest.json'],
    ['dot segment', './a.txt'],
    ['leading dot', '.hidden'],
    ['too deep', 'a/b/c/d.txt'],
    ['empty segment', 'a//b.txt'],
    ['trailing slash (directory entry)', 'dir/'],
    ['non-ASCII', 'caf\u00e9.txt'],
    ['control character', 'a\u0007b.txt'],
    ['right-to-left override', 'a\u202etxt.exe'],
  ])('rejects an unsafe name: %s', (_label, name) => {
    expect(isSafeEntryName(name)).toBe(false)
    expect(reason(() => readZip(raw([{ name }])))).toBe('unsafe_name')
  })

  it('rejects duplicate names', () => {
    expect(reason(() => readZip(raw([{ name: 'a.txt' }, { name: 'a.txt' }])))).toBe('duplicate_name')
  })

  it('rejects compressed entries (no decompression, so no zip bombs)', () => {
    expect(reason(() => readZip(raw([{ name: 'a.txt', method: 8 }])))).toBe('compressed')
  })

  it('rejects encrypted entries and data descriptors', () => {
    expect(reason(() => readZip(raw([{ name: 'a.txt', flags: 1 }])))).toBe('unsupported_flags')
    expect(reason(() => readZip(raw([{ name: 'a.txt', flags: 8 }])))).toBe('unsupported_flags')
  })

  it('rejects extra fields and archive comments', () => {
    expect(reason(() => readZip(raw([{ name: 'a.txt', centralExtra: bytes('xx') }])))).toBe('unsupported_flags')
    expect(reason(() => readZip(raw(ok, { comment: bytes('hello') })))).toBe('trailing_data')
  })

  it('rejects bytes after the end record, and bytes hidden between entries', () => {
    expect(reason(() => readZip(raw(ok, { trailing: bytes('PK-hidden') })))).toBe('trailing_data')
    expect(reason(() => readZip(raw(ok, { gap: bytes('hidden payload') })))).toBe('overlap_or_gap')
  })

  it('rejects a local header that disagrees with the directory', () => {
    expect(reason(() => readZip(raw([{ name: 'a.txt', localName: 'b.txt' }])))).toBe('bad_local_header')
    expect(reason(() => readZip(raw([{ name: 'a.txt', localSize: 99 }])))).toBe('bad_local_header')
  })

  it('rejects a wrong checksum', () => {
    expect(reason(() => readZip(raw([{ name: 'a.txt', crc: 12345 }])))).toBe('crc_mismatch')
    const good = writeZip([{ name: 'a.txt', data: bytes('hello') }])
    good[good.indexOf(104)] ^= 1 // flip a bit in the stored data ('h')
    expect(reason(() => readZip(good))).toBe('crc_mismatch')
  })

  it('rejects an entry size that claims more than the archive holds', () => {
    expect(reason(() => readZip(raw([{ name: 'a.txt', centralSize: 0xfffffffe, localSize: 0xfffffffe }])))).toBe('entry_too_large')
  })

  it('rejects a directory offset that points elsewhere, and a wrong entry count', () => {
    expect(reason(() => readZip(raw(ok, { cdOffsetDelta: 3 })))).toBe('bad_directory')
    expect(reason(() => readZip(raw(ok, { entriesClaimed: 5 })))).toBe('bad_directory')
  })

  it('rejects ZIP64 markers', () => {
    const a = raw(ok)
    new DataView(a.buffer).setUint32(a.length - 6, 0xffffffff, true) // directory size
    expect(reason(() => readZip(a))).toBe('zip64')
  })

  it('rejects symbolic links', () => {
    expect(reason(() => readZip(raw([{ name: 'link.txt', madeBy: (3 << 8) | 20, externalAttrs: (0o120777 << 16) >>> 0 }])))).toBe('symlink')
  })

  it('enforces size and count limits before reading entries', () => {
    expect(reason(() => readZip(new Uint8Array(100), { ...DEFAULT_ZIP_LIMITS, maxArchiveBytes: 50 }))).toBe('archive_too_large')
    expect(reason(() => readZip(raw([{ name: 'a.txt' }, { name: 'b.txt' }]), { ...DEFAULT_ZIP_LIMITS, maxEntries: 1 }))).toBe('too_many_entries')
    expect(reason(() => readZip(raw([{ name: 'a.txt', data: new Uint8Array(100) }]), { ...DEFAULT_ZIP_LIMITS, maxEntryBytes: 10 }))).toBe('entry_too_large')
  })

  it('rejects things that are not archives', () => {
    expect(reason(() => readZip(new Uint8Array(0)))).toBe('not_a_zip')
    expect(reason(() => readZip(bytes('this is plainly not a zip file, it is just text')))).toBe('trailing_data')
    expect(reason(() => readZip(new Uint8Array(1000)))).toBe('trailing_data')
  })

  it('never throws anything but ZipError on random damage to a valid archive', () => {
    const base = writeZip([
      { name: 'manifest.json', data: bytes('{"x":1}') },
      { name: 'evidence/a.jpg', data: bytes('photo bytes') },
    ])
    let seed = 7
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff)
    for (let i = 0; i < 400; i++) {
      const damaged = Uint8Array.from(base)
      for (let k = 0; k < 1 + (next() % 4); k++) damaged[next() % damaged.length] = next() & 0xff
      const cut = next() % 3 === 0 ? damaged.subarray(0, next() % damaged.length) : damaged
      try {
        readZip(cut)
      } catch (e) {
        expect(e).toBeInstanceOf(ZipError)
      }
    }
  })
})
