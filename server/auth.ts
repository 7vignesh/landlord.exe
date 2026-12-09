import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { must, userBackend } from './backend'
import type { ServerConfig } from './config'
import { bearer } from './http'

/** The `sub` claim of a JWT, WITHOUT checking its signature. Only call it after the backend has accepted the token. */
export function jwtSubject(jwt: string): string | undefined {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as { sub?: unknown }
    return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : undefined
  } catch {
    return undefined
  }
}

const CACHE_MS = 60_000
const cache = new Map<string, { userId: string; until: number }>()

/**
 * Identifies the signed-in caller. The backend is the authority: a query made with the caller's JWT fails
 * (401) unless the JWT is valid, so a forged token never gets a user id. Accepted tokens are remembered for
 * a minute (keyed by their hash, never stored) so one photo does not cost one extra database call.
 */
export async function authenticate(req: IncomingMessage, config: ServerConfig): Promise<{ jwt: string; userId: string }> {
  const jwt = bearer(req)
  const key = createHash('sha256').update(jwt).digest('hex')
  const now = Date.now()
  const hit = cache.get(key)
  if (hit && hit.until > now) return { jwt, userId: hit.userId }

  must(await userBackend(config, jwt).from('workspaces').select('id').limit(1), 'check the session')
  const userId = jwtSubject(jwt) ?? key
  if (cache.size > 5_000) for (const [k, v] of cache) if (v.until <= now) cache.delete(k)
  cache.set(key, { userId, until: now + CACHE_MS })
  return { jwt, userId }
}
