import { concatBytes } from '../bytes'

/** Minimal ASN.1 DER writer and reader: just what RFC 3161 requests and responses need. */

export const TAG = {
  BOOLEAN: 0x01,
  INTEGER: 0x02,
  OCTET_STRING: 0x04,
  NULL: 0x05,
  OID: 0x06,
  GENERALIZED_TIME: 0x18,
  SEQUENCE: 0x30,
  SET: 0x31,
  CONTEXT_0: 0xa0,
} as const

// ---- writer --------------------------------------------------------------------------------

function encodeLength(length: number): Uint8Array {
  if (length < 0x80) return Uint8Array.of(length)
  const bytes: number[] = []
  for (let n = length; n > 0; n = Math.floor(n / 256)) bytes.unshift(n % 256)
  return Uint8Array.of(0x80 | bytes.length, ...bytes)
}

export function tlv(tag: number, content: Uint8Array): Uint8Array {
  return concatBytes(Uint8Array.of(tag), encodeLength(content.length), content)
}

export const encode = {
  sequence: (...children: Uint8Array[]) => tlv(TAG.SEQUENCE, concatBytes(...children)),
  set: (...children: Uint8Array[]) => tlv(TAG.SET, concatBytes(...children)),
  octetString: (bytes: Uint8Array) => tlv(TAG.OCTET_STRING, bytes),
  null: () => tlv(TAG.NULL, new Uint8Array(0)),
  boolean: (value: boolean) => tlv(TAG.BOOLEAN, Uint8Array.of(value ? 0xff : 0x00)),
  context0: (content: Uint8Array) => tlv(TAG.CONTEXT_0, content),
  generalizedTime: (value: string) => tlv(TAG.GENERALIZED_TIME, new TextEncoder().encode(value)),

  /** Non-negative INTEGER from big-endian bytes. Leading zeros are trimmed; 0x00 is added if the top bit is set. */
  integerFromBytes(bytes: Uint8Array): Uint8Array {
    let start = 0
    while (start < bytes.length - 1 && bytes[start] === 0) start++
    let body = bytes.slice(start)
    if (body.length === 0) body = Uint8Array.of(0)
    if (body[0] & 0x80) body = concatBytes(Uint8Array.of(0), body)
    return tlv(TAG.INTEGER, body)
  },

  integer(value: number): Uint8Array {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('Only non-negative safe integers are supported')
    const bytes: number[] = []
    for (let n = value; n > 0; n = Math.floor(n / 256)) bytes.unshift(n % 256)
    return encode.integerFromBytes(Uint8Array.from(bytes.length ? bytes : [0]))
  },

  oid(dotted: string): Uint8Array {
    const arcs = dotted.split('.').map((s) => Number(s))
    if (arcs.length < 2 || arcs.some((a) => !Number.isSafeInteger(a) || a < 0) || arcs[0] > 2 || (arcs[0] < 2 && arcs[1] >= 40)) {
      throw new Error(`Invalid OID "${dotted}"`)
    }
    const out: number[] = []
    const pushArc = (value: number) => {
      const groups = [value % 128]
      for (let n = Math.floor(value / 128); n > 0; n = Math.floor(n / 128)) groups.unshift((n % 128) | 0x80)
      out.push(...groups)
    }
    pushArc(arcs[0] * 40 + arcs[1])
    for (const arc of arcs.slice(2)) pushArc(arc)
    return tlv(TAG.OID, Uint8Array.from(out))
  },
}

// ---- reader --------------------------------------------------------------------------------

export class DerError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DerError'
  }
}

export interface Tlv {
  tag: number
  /** Content bytes (without tag and length). */
  value: Uint8Array
  /** Offset just past this element in the buffer it was read from. */
  end: number
}

export function readTlv(bytes: Uint8Array, offset = 0): Tlv {
  if (offset + 2 > bytes.length) throw new DerError('Truncated DER: no room for tag and length')
  const tag = bytes[offset]
  if ((tag & 0x1f) === 0x1f) throw new DerError('Multi-byte tags are not supported')
  let pos = offset + 1
  let length = bytes[pos++]
  if (length === 0x80) throw new DerError('Indefinite-length (BER) encoding is not supported')
  if (length & 0x80) {
    const count = length & 0x7f
    if (count > 4) throw new DerError('Length field too long')
    if (pos + count > bytes.length) throw new DerError('Truncated DER length')
    length = 0
    for (let i = 0; i < count; i++) length = length * 256 + bytes[pos++]
  }
  const end = pos + length
  if (end > bytes.length) throw new DerError('Truncated DER: content runs past the end')
  return { tag, value: bytes.subarray(pos, end), end }
}

/** Reads the direct children of a constructed element's content. */
export function readChildren(content: Uint8Array): Tlv[] {
  const children: Tlv[] = []
  let offset = 0
  while (offset < content.length) {
    const child = readTlv(content, offset)
    children.push(child)
    offset = child.end
  }
  return children
}

export function expectTag(element: Tlv | undefined, tag: number, what: string): Tlv {
  if (!element) throw new DerError(`Missing ${what}`)
  if (element.tag !== tag) throw new DerError(`Expected ${what} (tag 0x${tag.toString(16)}), got 0x${element.tag.toString(16)}`)
  return element
}

export function decodeOid(content: Uint8Array): string {
  if (content.length === 0) throw new DerError('Empty OID')
  const arcs: number[] = []
  let value = 0
  for (const byte of content) {
    value = value * 128 + (byte & 0x7f)
    if (!(byte & 0x80)) {
      arcs.push(value)
      value = 0
    }
  }
  const first = arcs[0]
  const head = first < 80 ? [Math.floor(first / 40), first % 40] : [2, first - 80]
  return [...head, ...arcs.slice(1)].join('.')
}
