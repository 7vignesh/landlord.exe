import type { IncomingMessage, ServerResponse } from 'node:http'
import { HttpError } from '../backend'
import { clientIp, rateLimiter, readBody } from '../http'
import { TAG, expectTag, readChildren, readTlv } from '../../src/lib/tsa/der'

/** Public RFC 3161 time-stamping authorities, tried in order. Only the hash ever reaches them. */
export const TSA_UPSTREAMS = [
  { name: 'DigiCert', url: 'http://timestamp.digicert.com' },
  { name: 'Sectigo', url: 'http://timestamp.sectigo.com' },
] as const

const limitByIp = rateLimiter(120, 60_000)
const limitByUser = rateLimiter(40, 60_000)

export interface TimestampDeps {
  fetchFn?: typeof fetch
  /** Resolves the signed-in user's id, or throws 401. */
  authenticate: (req: IncomingMessage) => Promise<{ userId: string }>
}

/** Accept only a small, well-formed TimeStampReq (version, SHA-256 imprint, optional nonce/certReq). */
function assertTimeStampReq(body: Buffer): void {
  try {
    const top = expectTag(readTlv(body), TAG.SEQUENCE, 'TimeStampReq')
    if (top.end !== body.length) throw new Error('trailing bytes')
    const parts = readChildren(top.value)
    expectTag(parts[0], TAG.INTEGER, 'version')
    const imprint = readChildren(expectTag(parts[1], TAG.SEQUENCE, 'messageImprint').value)
    const hash = expectTag(imprint[1], TAG.OCTET_STRING, 'hashedMessage')
    if (hash.value.length !== 32) throw new Error('only SHA-256 imprints are accepted')
  } catch (e) {
    throw new HttpError(400, 'bad_request', `Not a valid RFC 3161 request: ${e instanceof Error ? e.message : 'unreadable'}`)
  }
}

/**
 * POST /api/timestamp, body `application/timestamp-query` (DER TimeStampReq). Relays to the first
 * authority that answers and returns its `.tsr` unchanged; the browser verifies imprint and nonce itself.
 */
export async function timestampRoute(req: IncomingMessage, res: ServerResponse, deps: TimestampDeps): Promise<void> {
  const fetchFn = deps.fetchFn ?? fetch
  // Cheap checks first, so an unauthenticated flood never reaches the database.
  limitByIp(clientIp(req))
  if (!req.headers.authorization) throw new HttpError(401, 'unauthorized', 'Sign in to timestamp evidence.')
  const { userId } = await deps.authenticate(req)
  limitByUser(userId)
  if (req.headers['content-type'] !== 'application/timestamp-query') throw new HttpError(415, 'unsupported_media_type', 'Send application/timestamp-query.')
  const body = await readBody(req, 512)
  assertTimeStampReq(body)

  const failures: string[] = []
  for (const tsa of TSA_UPSTREAMS) {
    try {
      const upstream = await fetchFn(tsa.url, {
        method: 'POST',
        headers: { 'content-type': 'application/timestamp-query' },
        body: new Uint8Array(body),
        signal: AbortSignal.timeout(8000),
      })
      if (!upstream.ok) {
        failures.push(`${tsa.name}: HTTP ${upstream.status}`)
        continue
      }
      const tsr = Buffer.from(await upstream.arrayBuffer())
      if (tsr.length === 0 || tsr.length > 64 * 1024) {
        failures.push(`${tsa.name}: unexpected response size`)
        continue
      }
      res.writeHead(200, {
        'content-type': 'application/timestamp-reply',
        'content-length': tsr.length,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'x-tsa-name': tsa.name,
        'x-tsa-url': tsa.url,
      })
      res.end(tsr)
      return
    } catch (e) {
      failures.push(`${tsa.name}: ${e instanceof Error ? e.message : 'unreachable'}`)
    }
  }
  throw new HttpError(502, 'tsa_unavailable', `No time authority answered (${failures.join('; ')}).`)
}
