/** Types for scripts/storage.mjs (local MinIO helper). */
export declare const ENV_FILE: string
export declare const STORAGE_ENDPOINT: string
export declare function ensureEnvFile(): void
export declare function readEnvFile(): Record<string, string>
export declare function storageUp(): Promise<void>