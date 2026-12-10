import { backend, backendConfigured } from './backend'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

/** The signed-in user's JWT, sent to our own API so it can query the database as that user (RLS applies). */
async function accessToken(): Promise<string> {
  if (!backendConfigured()) throw new ApiError(401, 'unauthorized', 'Sign in to do that.')
  const { data } = await backend().auth.getSession()
  const token = data?.session?.access_token
  if (!token) throw new ApiError(401, 'unauthorized', 'Your session has expired. Sign in again.')
  return token
}

/** The access token if there is a session, otherwise undefined. Never throws. */
export async function tryAccessToken(): Promise<string | undefined> {
  try {
    return await accessToken()
  } catch {
    return undefined
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T
  let code = 'http_error'
  let message = `Request failed (HTTP ${res.status}).`
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string } }
    code = body.error?.code ?? code
    message = body.error?.message ?? message
  } catch {
    // not JSON
  }
  throw new ApiError(res.status, code, message)
}

/** Calls `/api/*` as the signed-in user. */
export async function apiAsUser<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await accessToken()
  const res = await fetch(path, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: { authorization: `Bearer ${token}`, ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  return parse<T>(res)
}

/** Calls a public `/api/*` route (the landlord share view). `signal` lets the caller stop waiting (a timeout). */
export async function apiPublic<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  return parse<T>(
    await fetch(path, {
      method: init.method ?? 'GET',
      signal: init.signal,
      ...(init.body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) } : {}),
    }),
  )
}

/** Uploads bytes straight to storage with a presigned PUT; storage checks SSE and the SHA-256 header. */
export async function putToStorage(url: string, headers: Record<string, string>, bytes: Uint8Array): Promise<void> {
  const res = await fetch(url, { method: 'PUT', headers, body: bytes as BodyInit })
  if (!res.ok) throw new ApiError(res.status, 'upload_failed', `The photo could not be stored (HTTP ${res.status}).`)
}
