/**
 * Canonical JSON for manifests, audit inputs and share snapshots.
 *
 * This is the integer-only subset of RFC 8785 (JCS): UTF-8, no whitespace, object keys sorted by
 * UTF-16 code unit, strings escaped as `JSON.stringify` does. Floats are rejected, so there is no number
 * formatting to disagree about. The output equals a JCS implementation's for every value it accepts.
 *
 * No DOM, Node or backend imports: this file is part of the portable verifier.
 */

export class CanonicalError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'CanonicalError'
    this.code = code
  }
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
export const MAX_JSON_DEPTH = 32

export function canonicalize(value: unknown): string {
  return write(value, 0)
}

function write(value: unknown, depth: number): string {
  if (depth > MAX_JSON_DEPTH) throw new CanonicalError('too_deep', 'JSON is nested too deeply.')
  if (value === null) return 'null'
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value)
    case 'boolean':
      return value ? 'true' : 'false'
    case 'number':
      if (!Number.isSafeInteger(value)) throw new CanonicalError('non_integer', `Only safe integers are allowed, got ${value}.`)
      return Object.is(value, -0) ? '0' : String(value)
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => write(v === undefined ? null : v, depth + 1)).join(',')}]`
      const record = value as Record<string, unknown>
      const keys = Object.keys(record)
        .filter((k) => record[k] !== undefined)
        .sort()
      for (const k of keys) if (FORBIDDEN_KEYS.has(k)) throw new CanonicalError('forbidden_key', `Key "${k}" is not allowed.`)
      return `{${keys.map((k) => `${JSON.stringify(k)}:${write(record[k], depth + 1)}`).join(',')}}`
    }
    default:
      throw new CanonicalError('unsupported_type', `Cannot serialize a ${typeof value}.`)
  }
}

/**
 * Strict JSON parser for untrusted input: rejects duplicate keys, forbidden keys, floats, exponents,
 * numbers outside the safe-integer range, trailing content and excessive depth. Objects have no prototype.
 */
export function parseStrictJson(text: string): unknown {
  const p = new Parser(text)
  p.skipWs()
  const value = p.value(0)
  p.skipWs()
  if (p.i !== text.length) throw new CanonicalError('trailing_content', 'Unexpected content after the JSON value.')
  return value
}

class Parser {
  i = 0
  private readonly s: string
  constructor(s: string) {
    this.s = s
  }

  skipWs() {
    while (this.i < this.s.length && ' \t\n\r'.includes(this.s[this.i])) this.i++
  }

  value(depth: number): unknown {
    if (depth > MAX_JSON_DEPTH) throw new CanonicalError('too_deep', 'JSON is nested too deeply.')
    const c = this.s[this.i]
    if (c === '{') return this.object(depth)
    if (c === '[') return this.array(depth)
    if (c === '"') return this.string()
    if (this.s.startsWith('true', this.i)) return (this.i += 4, true)
    if (this.s.startsWith('false', this.i)) return (this.i += 5, false)
    if (this.s.startsWith('null', this.i)) return (this.i += 4, null)
    return this.number()
  }

  object(depth: number) {
    const out: Record<string, unknown> = Object.create(null)
    this.i++
    this.skipWs()
    if (this.s[this.i] === '}') return (this.i++, out)
    for (;;) {
      this.skipWs()
      if (this.s[this.i] !== '"') throw new CanonicalError('syntax', 'Expected an object key.')
      const key = this.string()
      if (FORBIDDEN_KEYS.has(key)) throw new CanonicalError('forbidden_key', `Key "${key}" is not allowed.`)
      if (key in out) throw new CanonicalError('duplicate_key', `Duplicate key "${key}".`)
      this.skipWs()
      if (this.s[this.i++] !== ':') throw new CanonicalError('syntax', 'Expected ":".')
      this.skipWs()
      out[key] = this.value(depth + 1)
      this.skipWs()
      const next = this.s[this.i++]
      if (next === '}') return out
      if (next !== ',') throw new CanonicalError('syntax', 'Expected "," or "}".')
    }
  }

  array(depth: number) {
    const out: unknown[] = []
    this.i++
    this.skipWs()
    if (this.s[this.i] === ']') return (this.i++, out)
    for (;;) {
      this.skipWs()
      out.push(this.value(depth + 1))
      this.skipWs()
      const next = this.s[this.i++]
      if (next === ']') return out
      if (next !== ',') throw new CanonicalError('syntax', 'Expected "," or "]".')
    }
  }

  string(): string {
    const start = this.i
    this.i++
    for (;;) {
      const c = this.s[this.i]
      if (c === undefined) throw new CanonicalError('syntax', 'Unterminated string.')
      if (c === '\\') this.i += 2
      else if (c === '"') break
      else if (c < ' ') throw new CanonicalError('syntax', 'Control character in string.')
      else this.i++
    }
    this.i++
    try {
      return JSON.parse(this.s.slice(start, this.i)) as string
    } catch {
      throw new CanonicalError('syntax', 'Invalid string escape.')
    }
  }

  number(): number {
    const m = /^-?(0|[1-9][0-9]*)/.exec(this.s.slice(this.i, this.i + 24))
    if (!m) throw new CanonicalError('syntax', 'Unexpected character.')
    const after = this.s[this.i + m[0].length]
    if (after === '.' || after === 'e' || after === 'E') throw new CanonicalError('non_integer', 'Only integers are allowed.')
    this.i += m[0].length
    const n = Number(m[0])
    if (!Number.isSafeInteger(n)) throw new CanonicalError('non_integer', 'Number is outside the safe integer range.')
    return n
  }
}
