/**
 * Where photo bytes live. The database keeps only the hash and metadata.
 *
 * This build keeps bytes in the browser (IndexedDB) because the Amplify Gen 3 CLI has no storage
 * service and the S3 approach is still an open design decision (tasks.md, T0). The interface matches
 * what an S3-backed store needs, so swapping it in changes this file only.
 */
export interface EvidenceStore {
  /** Human-readable description of where files are kept, shown in the UI so nobody assumes otherwise. */
  readonly label: string
  put(key: string, bytes: Uint8Array, mime: string): Promise<void>
  get(key: string): Promise<{ bytes: Uint8Array; mime: string } | undefined>
  delete(key: string): Promise<void>
  /** Deletes every key that starts with `prefix`. Returns how many were removed. */
  deletePrefix(prefix: string): Promise<number>
}

export const BROWSER_STORE_LABEL = 'Stored in this browser (IndexedDB). S3 storage is not connected in this build.'

interface Row {
  key: string
  bytes: ArrayBuffer
  mime: string
}

const DB_NAME = 'handoverproof-evidence'
const STORE = 'files'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Could not open local storage'))
  })
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Local storage request failed'))
  })
}

export class BrowserEvidenceStore implements EvidenceStore {
  readonly label = BROWSER_STORE_LABEL
  private dbPromise?: Promise<IDBDatabase>

  private db(): Promise<IDBDatabase> {
    this.dbPromise ??= openDb()
    return this.dbPromise
  }

  async put(key: string, bytes: Uint8Array, mime: string): Promise<void> {
    const db = await this.db()
    const row: Row = { key, bytes: bytes.slice().buffer, mime }
    await done(db.transaction(STORE, 'readwrite').objectStore(STORE).put(row))
  }

  async get(key: string) {
    const db = await this.db()
    const row = (await done(db.transaction(STORE, 'readonly').objectStore(STORE).get(key))) as Row | undefined
    return row ? { bytes: new Uint8Array(row.bytes), mime: row.mime } : undefined
  }

  async delete(key: string): Promise<void> {
    const db = await this.db()
    await done(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(key))
  }

  async deletePrefix(prefix: string): Promise<number> {
    const db = await this.db()
    const store = db.transaction(STORE, 'readwrite').objectStore(STORE)
    const keys = (await done(store.getAllKeys())) as string[]
    const matching = keys.filter((k) => k.startsWith(prefix))
    await Promise.all(matching.map((k) => done(store.delete(k))))
    return matching.length
  }
}

let shared: EvidenceStore | undefined
export function evidenceStore(): EvidenceStore {
  shared ??= new BrowserEvidenceStore()
  return shared
}
