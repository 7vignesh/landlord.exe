import { bytesToBase64 } from '../bytes'
import {
  TIMESTAMP_QUERY_CONTENT_TYPE,
  buildTimeStampReq,
  randomNonce,
} from './request'
import { parseTimeStampResp, verifyTimestampResponse } from './response'

export interface TsaEndpoint {
  name: string
  /** The authority's real URL, stored with the token. */
  tsaUrl: string
  /** Where the browser posts. In development this is the Vite proxy; a deployed build needs a server route. */
  proxyPath: string
}

export const DEFAULT_TSA_ENDPOINTS: readonly TsaEndpoint[] = [
  { name: 'DigiCert', tsaUrl: 'http://timestamp.digicert.com', proxyPath: '/api/tsa/digicert' },
  { name: 'Sectigo', tsaUrl: 'http://timestamp.sectigo.com', proxyPath: '/api/tsa/sectigo' },
]

export interface TimestampReceipt {
  tsaName: string
  tsaUrl: string
  /** The `.tsr` (DER TimeStampResp), base64. */
  tsrBase64: string
  genTimeUtc: string
  serialHex: string
}

export type TimestampAttempt =
  | { ok: true; receipt: TimestampReceipt }
  | { ok: false; errors: string[] }

export interface RequestTimestampOptions {
  fetchFn?: typeof fetch
  endpoints?: readonly TsaEndpoint[]
  timeoutMs?: number
  /** Fixed nonce for tests. */
  nonce?: Uint8Array
}

/**
 * Asks each authority in turn for an RFC 3161 token over `sha256Hex` (only the hash leaves the browser).
 * A token counts only if it is granted, covers this hash, and echoes our nonce. The TSA signature
 * and certificate chain are NOT validated here.
 */
export async function requestTimestamp(sha256Hex: string, options: RequestTimestampOptions = {}): Promise<TimestampAttempt> {
  const fetchFn = options.fetchFn ?? fetch
  const endpoints = options.endpoints ?? DEFAULT_TSA_ENDPOINTS
  const errors: string[] = []

  for (const endpoint of endpoints) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000)
    try {
      const req = buildTimeStampReq(sha256Hex, options.nonce ?? randomNonce())
      const res = await fetchFn(endpoint.proxyPath, {
        method: 'POST',
        headers: { 'content-type': TIMESTAMP_QUERY_CONTENT_TYPE },
        body: req.der as BodyInit,
        signal: controller.signal,
      })
      if (!res.ok) {
        errors.push(`${endpoint.name}: HTTP ${res.status}`)
        continue
      }
      const bytes = new Uint8Array(await res.arrayBuffer())
      const check = verifyTimestampResponse(bytes, { sha256Hex, nonceHex: req.nonceHex })
      if (!check.ok) {
        errors.push(`${endpoint.name}: ${check.checks.find((c) => !c.ok)?.detail ?? 'token rejected'}`)
        continue
      }
      const token = parseTimeStampResp(bytes).token
      if (!token) {
        errors.push(`${endpoint.name}: no token in response`)
        continue
      }
      return {
        ok: true,
        receipt: {
          tsaName: endpoint.name,
          tsaUrl: endpoint.tsaUrl,
          tsrBase64: bytesToBase64(bytes),
          genTimeUtc: token.genTimeISO,
          serialHex: token.serialNumberHex,
        },
      }
    } catch (error) {
      errors.push(`${endpoint.name}: ${error instanceof Error ? error.message : 'request failed'}`)
    } finally {
      clearTimeout(timer)
    }
  }
  return { ok: false, errors }
}
