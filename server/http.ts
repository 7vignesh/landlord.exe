import type { IncomingMessage, ServerResponse } from 'node:http'
import { HttpError } from './backend'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const SHA256_HEX = /^[0-9a-f]{64}$/
export const SHARE_TOKEN = /^[A-Za-z0-9_-]{43}$/

/** API responses are JSON and never framed or cached. */
const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'x-frame-options': 'DENY',
}

/**
 * Headers for the built app when this server serves it (local production mode). connect-src allows https and the
 * local S3 for presigned uploads. Deployed, the platform's CDN serves the app; see docs/ops/security-headers.md.
 */
export const APP_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http://127.0.0.1:9000",
    "font-src 'self' data:",
    "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body)
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(json) })
  res.end(json)
}

export function sendError(res: ServerResponse, error: unknown): void {
  if (error instanceof HttpError) return sendJson(res, error.status, { error: { code: error.code, message: error.message } })
  console.error('[server] unexpected error:', error)
  sendJson(res, 500, { error: { code: 'internal', message: 'Something went wrong on the server.' } })
}

export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > limit) throw new HttpError(413, 'too_large', 'Request body is too large.')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

export async function readJson<T>(req: IncomingMessage, limit = 16 * 1024): Promise<T> {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'unsupported_media_type', 'Send JSON.')
  try {
    return JSON.parse((await readBody(req, limit)).toString('utf8')) as T
  } catch (e) {
    if (e instanceof HttpError) throw e
    throw new HttpError(400, 'bad_json', 'The request body is not valid JSON.')
  }
}

/** The caller's JWT from `Authorization: Bearer`. Its validity is checked by the backend on first use. */
export function bearer(req: IncomingMessage): string {
  const header = req.headers.authorization ?? ''
  const match = /^Bearer ([A-Za-z0-9_\-.]+)$/.exec(header)
  if (!match) throw new HttpError(401, 'unauthorized', 'Sign in to do that.')
  return match[1]
}

/**
 * The caller's address for rate limiting. X-Forwarded-For is a list that every proxy appends to, so only
 * the entries added by OUR proxies can be trusted; anything to the left may have been written by the client.
 * TRUSTED_PROXY_HOPS (default 1) is how many proxies sit in front of this server: the address that the
 * outermost one saw is the entry that many places from the right.
 */
/**
 * No proxy sits in front of a local server, so a forwarded-for header there is just client input and must not be
 * believed. Deployed, one proxy (the platform's) is assumed unless TRUSTED_PROXY_HOPS says otherwise; confirm it with
 * the production smoke plan.
 */
export function defaultProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  if (env.TRUSTED_PROXY_HOPS !== undefined && env.TRUSTED_PROXY_HOPS !== '') {
    const n = Number(env.TRUSTED_PROXY_HOPS)
    return Number.isInteger(n) && n >= 0 && n <= 5 ? n : 0
  }
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(env.AMPLIFY_BACKEND_URL ?? '') ? 0 : 1
}

export function clientIp(req: IncomingMessage, hops = defaultProxyHops()): string {
  const entries = String(req.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const trusted = hops > 0 && entries.length >= hops ? entries[entries.length - hops] : undefined
  return trusted || req.socket.remoteAddress || 'unknown'
}

/** A small fixed-window rate limiter per key (IP). Enough to stop the public routes being used as an open relay. */
export function rateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; reset: number }>()
  return (key: string) => {
    const now = Date.now()
    const entry = hits.get(key)
    if (!entry || entry.reset <= now) {
      hits.set(key, { count: 1, reset: now + windowMs })
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k)
      return
    }
    entry.count += 1
    if (entry.count > limit) throw new HttpError(429, 'rate_limited', 'Too many requests. Try again in a minute.')
  }
}
