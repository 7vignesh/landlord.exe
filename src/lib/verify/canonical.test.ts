import { describe, expect, it } from 'vitest'
import { CanonicalError, canonicalize, parseStrictJson } from './canonical'

const code = (fn: () => unknown): string => {
  try {
    fn()
  } catch (e) {
    if (e instanceof CanonicalError) return e.code
    throw e
  }
  return 'accepted'
}

describe('canonicalize', () => {
  it('sorts keys, drops whitespace and keeps array order', () => {
    expect(canonicalize({ b: 1, a: [3, 2, 1], c: { z: null, y: true } })).toBe('{"a":[3,2,1],"b":1,"c":{"y":true,"z":null}}')
  })

  it('sorts keys by UTF-16 code unit, like RFC 8785', () => {
    expect(canonicalize({ '\u00e9': 1, e: 2, Z: 3, a: 4 })).toBe('{"Z":3,"a":4,"e":2,"\u00e9":1}')
  })

  it('escapes strings the way JSON.stringify does', () => {
    expect(canonicalize({ s: 'a"b\\c\n\u0001' })).toBe('{"s":"a\\"b\\\\c\\n\\u0001"}')
  })

  it('is independent of input key order', () => {
    expect(canonicalize({ x: 1, y: { b: 2, a: 1 } })).toBe(canonicalize({ y: { a: 1, b: 2 }, x: 1 }))
  })

  it('omits undefined properties and writes undefined array items as null', () => {
    expect(canonicalize({ a: undefined, b: [undefined, 1] })).toBe('{"b":[null,1]}')
  })

  it('refuses floats, NaN, infinity and unsafe integers', () => {
    expect(code(() => canonicalize({ a: 1.5 }))).toBe('non_integer')
    expect(code(() => canonicalize({ a: Number.NaN }))).toBe('non_integer')
    expect(code(() => canonicalize({ a: Infinity }))).toBe('non_integer')
    expect(code(() => canonicalize({ a: 2 ** 53 }))).toBe('non_integer')
  })

  it('refuses keys that could pollute a prototype', () => {
    expect(code(() => canonicalize(JSON.parse('{"__proto__":{"x":1}}')))).toBe('forbidden_key')
    expect(code(() => canonicalize({ constructor: 1 }))).toBe('forbidden_key')
  })

  it('refuses unsupported types and excessive depth', () => {
    expect(code(() => canonicalize({ f: () => 1 }))).toBe('unsupported_type')
    let deep: unknown = 1
    for (let i = 0; i < 50; i++) deep = [deep]
    expect(code(() => canonicalize(deep))).toBe('too_deep')
  })
})

describe('parseStrictJson', () => {
  it('parses what canonicalize writes, and the result re-canonicalizes to the same text', () => {
    const text = canonicalize({ a: [1, { b: 'x' }], c: null, d: false, e: -5 })
    expect(canonicalize(parseStrictJson(text))).toBe(text)
  })

  it('rejects duplicate keys, forbidden keys, floats, exponents and big integers', () => {
    expect(code(() => parseStrictJson('{"a":1,"a":2}'))).toBe('duplicate_key')
    expect(code(() => parseStrictJson('{"__proto__":1}'))).toBe('forbidden_key')
    expect(code(() => parseStrictJson('{"a":1.0}'))).toBe('non_integer')
    expect(code(() => parseStrictJson('{"a":1e3}'))).toBe('non_integer')
    expect(code(() => parseStrictJson('{"a":9007199254740993}'))).toBe('non_integer')
  })

  it('rejects trailing content, bad syntax, control characters and deep nesting', () => {
    expect(code(() => parseStrictJson('{"a":1} x'))).toBe('trailing_content')
    expect(code(() => parseStrictJson('{"a":}'))).toBe('syntax')
    expect(code(() => parseStrictJson('{"a":"\u0001"}'))).toBe('syntax')
    expect(code(() => parseStrictJson('['.repeat(60) + ']'.repeat(60)))).toBe('too_deep')
    expect(code(() => parseStrictJson(''))).toBe('syntax')
  })

  it('returns objects without a prototype', () => {
    const value = parseStrictJson('{"a":1}') as object
    expect(Object.getPrototypeOf(value)).toBeNull()
  })

  it('accepts whitespace around values', () => {
    expect(parseStrictJson(' { "a" : [ 1 , 2 ] } ')).toEqual({ a: [1, 2] })
  })
})
