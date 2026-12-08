import { createClient } from '@aws-amplifygen3/backend-client-js'
import { defaultProvider } from '@aws-sdk/credential-provider-node'
import type { ServerConfig } from './config'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Backend = ReturnType<typeof createClient<any>>

/**
 * A client that acts as the signed-in user: it sends their JWT, so every query is filtered by
 * PostgreSQL row level security. The server uses this for all tenant requests.
 */
export function userBackend(config: ServerConfig, jwt: string): Backend {
  return createClient(config.backendUrl, config.publishableKey, { webTokenProvider: async () => jwt })
}

/**
 * `service_role` (bypasses RLS). Used ONLY by the landlord share route, which first proves access
 * with the share token. Locally the SDK signs with placeholder credentials; deployed, with the
 * environment role (`amplifygen3:Connect`).
 */
let admin: Backend | undefined
export function adminBackend(config: ServerConfig): Backend {
  admin ??= createClient(config.backendUrl, { awsCredentialsProvider: defaultProvider() })
  return admin
}

export class HttpError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

type Result<T> = { data: T | null; error: { message: string; code?: string; status?: number } | null; status?: number }

/** Unwraps a Data API result; a rejected JWT becomes 401, anything else 502 with no internals leaked. */
export function must<T>(res: Result<T>, what: string): T {
  if (res.error) {
    const status = res.status ?? res.error.status
    if (status === 401 || res.error.code === 'PGRST301' || /jwt|token/i.test(res.error.message)) {
      throw new HttpError(401, 'unauthorized', 'Your session has expired. Sign in again.')
    }
    console.error(`[backend] ${what}:`, res.error.code, res.error.message)
    throw new HttpError(502, 'backend_error', `Could not ${what}.`)
  }
  return res.data as T
}
