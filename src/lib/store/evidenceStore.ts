/**
 * Where photo bytes live. The database keeps only the hash and metadata.
 *
 * - Signed-in accounts: S3 (MinIO locally, Amazon S3 through the Amplify `s3` integration when deployed),
 *   SSE-S3 encrypted, uploaded and viewed only through presigned URLs from `/api/evidence/*`.
 *   See `src/lib/repo/backendRepo.ts`.
 * - The zero-login Unit 4B demo: this browser's IndexedDB (below). Nothing leaves the device.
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

export const BROWSER_STORE_LABEL = 'Demo photos you add stay in this browser (IndexedDB) and are cleared when you leave the demo.'
export const ACCOUNT_STORE_LABEL = 'Stored in private S3 storage with SSE-S3 encryption, shown only through signed links that expire in 5 minutes.'
export const STORAGE_DISCLOSURE =
  'Accounts store photos in S3 with SSE-S3 encryption and 5-minute signed URLs (MinIO locally, Amazon S3 when deployed). The Unit 4B demo keeps photos in this browser (IndexedDB).'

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
/** The IndexedDB store, or undefined where IndexedDB does not exist (some test environments). */
export function browserEvidenceStore(): EvidenceStore | undefined {
  if (typeof indexedDB === 'undefined') return undefined
  shared ??= new BrowserEvidenceStore()
  return shared
}
