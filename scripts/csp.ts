/**
 * Content Security Policy for the built app, delivered as a <meta http-equiv> tag in index.html.
 *
 * Why a meta tag: the app's HTML is served by the Amplify CDN, and the Node.js adapter's deployment manifest has no
 * field for static response headers (docs/ops/security-headers.md). A meta CSP works in every current browser, with
 * two limits: it cannot carry frame-ancestors, report-uri or sandbox, and it only covers what loads after it.
 * Framing is still handled by the anti-frame script in index.html.
 *
 * The policy has no 'unsafe-inline', no 'unsafe-eval' and no wildcard hosts. The inline theme script, the anti-frame
 * script and the anti-frame style are allowed by their SHA-256 hashes, computed from the final HTML at build time.
 * Origins come from the build environment, so no deployment-specific host is written into the repository:
 *   - AMPLIFY_BACKEND_URL: the backend (sign-in and database API), for connect-src;
 *   - BUCKET_NAME + BUCKET_REGION (the s3 integration): the evidence bucket, for presigned uploads (connect-src) and
 *     presigned photo URLs (img-src), as https://<bucket>.s3.<region>.amazonaws.com;
 *   - local builds instead use S3_ENDPOINT (default http://127.0.0.1:9000, MinIO).
 */
import { createHash } from 'node:crypto'

export interface CspInput {
  backendUrl: string
  bucket?: string
  bucketRegion?: string
  s3Endpoint?: string
  inlineScripts: string[]
  inlineStyles: string[]
}

const sha256 = (s: string) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`
const origin = (url: string) => new URL(url).origin
const isLocal = (url: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)

/** The evidence bucket's origin, or throws when a non-local build has no bucket (the app would fail at runtime). */
export function storageOrigin(input: Pick<CspInput, 'backendUrl' | 'bucket' | 'bucketRegion' | 's3Endpoint'>): string {
  if (input.s3Endpoint) return origin(input.s3Endpoint)
  if (input.bucket) {
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(input.bucket)) throw new Error('BUCKET_NAME is not a valid S3 bucket name.')
    const region = input.bucketRegion || 'us-east-1'
    if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(region)) throw new Error('BUCKET_REGION is not a valid AWS region.')
    return `https://${input.bucket}.s3.${region}.amazonaws.com`
  }
  if (isLocal(input.backendUrl)) return 'http://127.0.0.1:9000'
  throw new Error('Refusing to build: BUCKET_NAME is not set, so the Content Security Policy cannot allow evidence uploads and photos.')
}

export function buildCsp(input: CspInput): string {
  const backend = origin(input.backendUrl)
  const storage = storageOrigin(input)
  const scripts = [...new Set(input.inlineScripts.map(sha256))]
  const styles = [...new Set(input.inlineStyles.map(sha256))]
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scripts].join(' '),
    ["style-src 'self'", ...styles].join(' '),
    `img-src 'self' blob: data: ${storage}`,
    "font-src 'self'",
    `connect-src 'self' ${backend} ${storage}`,
    "media-src 'self' blob:",
    "worker-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "manifest-src 'self'",
  ].join('; ')
}

/** Inline <script> bodies (no src) and <style> bodies in an HTML document, exactly as the browser hashes them. */
export function inlineBlocks(html: string): { scripts: string[]; styles: string[] } {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).filter((s) => s.trim())
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1])
  return { scripts, styles }
}

/** Inserts the CSP meta tag right after <meta charset>, before any script, so it covers everything that loads. */
export function injectCsp(html: string, policy: string): string {
  if (/http-equiv=["']Content-Security-Policy["']/i.test(html)) throw new Error('index.html already has a CSP meta tag.')
  const tag = `<meta http-equiv="Content-Security-Policy" content="${policy.replace(/"/g, '&quot;')}" />`
  const at = html.search(/<meta charset=[^>]*>/i)
  if (at < 0) throw new Error('index.html has no <meta charset>; cannot place the CSP first.')
  const end = html.indexOf('>', at) + 1
  return `${html.slice(0, end)}\n    ${tag}${html.slice(end)}`
}
