import { bytesToBase64 } from '../bytes'
import { TIMESTAMP_QUERY_CONTENT_TYPE, buildTimeStampReq, randomNonce } from './request'
import { parseTimeStampResp, verifyTimestampResponse } from './response'

/** Our own server route. It relays to the configured time authority (see server/routes/timestamp.ts). */
export const TIMESTAMP_ENDPOINT = '/api/timestamp'

let availability: Promise<boolean> | undefined

/**
 * Whether the server has a time authority configured, from `/api/health`, asked once per page load. When it has
 * none, no timestamp request is made at all: capture goes straight to the labelled hash chain.
 */
export function timestampingAvailable(fetchFn: typeof fetch = fetch): Promise<boolean> {
  availability ??= fetchFn('/api/health')
    .then(async (r) => (r.ok ? Boolean(((await r.json()) as { timestamping?: boolean }).timestamping) : false))
    .catch(() => false)
  return availability
}

/** Tests only. */
export function resetTimestampingAvailability(): void {
  availability = undefined
}

export interface TimestampReceipt {
  tsaName: string
  tsaUrl: string
  /** The `.tsr` (DER TimeStampResp), base64. */
  tsrBase64: string
  genTimeUtc: string
  serialHex: string
}

export type TimestampAttempt = { ok: true; receipt: TimestampReceipt } | { ok: false; errors: string[] }

export interface RequestTimestampOptions {
  fetchFn?: typeof fetch
  endpoint?: string
  timeoutMs?: number
  /** The signed-in user's access token. The relay requires it. */
  authToken?: string
  /** Fixed nonce for tests. */
  nonce?: Uint8Array
}

/**
 * Requests an RFC 3161 token over `sha256Hex`; only the hash leaves the browser. The token counts only
 * if it is granted, covers this hash and echoes our nonce, which the browser checks itself, so the relay
 * cannot substitute a token. The TSA signature and certificate chain are NOT validated in-app.
 */
export async function requestTimestamp(sha256Hex: string, options: RequestTimestampOptions = {}): Promise<TimestampAttempt> {
  const fetchFn = options.fetchFn ?? fetch
  try {
    const req = buildTimeStampReq(sha256Hex, options.nonce ?? randomNonce())
    const res = await fetchFn(options.endpoint ?? TIMESTAMP_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': TIMESTAMP_QUERY_CONTENT_TYPE, ...(options.authToken ? { authorization: `Bearer ${options.authToken}` } : {}) },
      body: req.der as BodyInit,
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    })
    if (!res.ok) {
      let detail = `HTTP ${res.status}`
      try {
        detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? detail
      } catch {
        // not JSON
      }
      return { ok: false, errors: [`time authority relay: ${detail}`] }
    }
    const bytes = new Uint8Array(await res.arrayBuffer())
    const check = verifyTimestampResponse(bytes, { sha256Hex, nonceHex: req.nonceHex })
    if (!check.ok) return { ok: false, errors: [check.checks.find((c) => !c.ok)?.detail ?? 'token rejected'] }
    const token = parseTimeStampResp(bytes).token
    if (!token) return { ok: false, errors: ['no token in response'] }
    return {
      ok: true,
      receipt: {
        tsaName: res.headers.get('x-tsa-name') ?? 'Unknown authority',
        tsaUrl: res.headers.get('x-tsa-url') ?? '',
        tsrBase64: bytesToBase64(bytes),
        genTimeUtc: token.genTimeISO,
        serialHex: token.serialNumberHex,
      },
    }
  } catch (error) {
    return { ok: false, errors: [error instanceof Error ? error.message : 'request failed'] }
  }
}
