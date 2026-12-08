import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { BROWSER_STORE_LABEL, BrowserEvidenceStore } from './evidenceStore'

describe('BrowserEvidenceStore', () => {
  it('stores, reads back and deletes a file', async () => {
    const store = new BrowserEvidenceStore()
    await store.put('ws1/a', Uint8Array.of(1, 2, 3), 'image/png')
    const got = await store.get('ws1/a')
    expect(got?.mime).toBe('image/png')
    expect(Array.from(got!.bytes)).toEqual([1, 2, 3])
    await store.delete('ws1/a')
    expect(await store.get('ws1/a')).toBeUndefined()
  })

  it('deletes only the keys under a prefix', async () => {
    const store = new BrowserEvidenceStore()
    await store.put('ws1/a', Uint8Array.of(1), 'image/png')
    await store.put('ws1/b', Uint8Array.of(2), 'image/png')
    await store.put('ws2/a', Uint8Array.of(3), 'image/png')
    expect(await store.deletePrefix('ws1/')).toBe(2)
    expect(await store.get('ws1/a')).toBeUndefined()
    expect(await store.get('ws2/a')).toBeDefined()
  })

  it('says plainly where files are kept', () => {
    expect(new BrowserEvidenceStore().label).toBe(BROWSER_STORE_LABEL)
    expect(BROWSER_STORE_LABEL).toContain('this browser')
  })
})
