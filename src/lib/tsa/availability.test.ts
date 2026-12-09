import { afterEach, describe, expect, it } from 'vitest'
import { resetTimestampingAvailability, timestampingAvailable } from './client'

afterEach(resetTimestampingAvailability)

describe('timestampingAvailable', () => {
  it('asks the server once and remembers the answer', async () => {
    let calls = 0
    const f = (async () => (calls++, new Response(JSON.stringify({ ok: true, timestamping: true })))) as unknown as typeof fetch
    expect(await timestampingAvailable(f)).toBe(true)
    expect(await timestampingAvailable(f)).toBe(true)
    expect(calls).toBe(1)
  })

  it('treats no authority, an error or no answer as unavailable', async () => {
    expect(await timestampingAvailable((async () => new Response(JSON.stringify({ ok: true, timestamping: false }))) as unknown as typeof fetch)).toBe(false)
    resetTimestampingAvailability()
    expect(await timestampingAvailable((async () => new Response('', { status: 500 })) as unknown as typeof fetch)).toBe(false)
    resetTimestampingAvailability()
    expect(await timestampingAvailable((async () => { throw new Error('offline') }) as unknown as typeof fetch)).toBe(false)
  })
})
