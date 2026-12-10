import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildCsp, injectCsp, inlineBlocks, storageOrigin } from './csp'

const html = readFileSync(join(import.meta.dirname, '..', 'index.html'), 'utf8')
const prod = { backendUrl: 'https://example.backend.amplify.app', bucket: 'example-evidence-bucket', bucketRegion: 'us-east-1' }

describe('Content Security Policy for the built app', () => {
  it('is restrictive: no unsafe directives, no wildcards, nothing beyond self, the backend and the bucket', () => {
    const { scripts, styles } = inlineBlocks(html)
    const csp = buildCsp({ ...prod, inlineScripts: scripts, inlineStyles: styles })
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|unsafe-hashes|\*/)
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(csp).toContain('connect-src \'self\' https://example.backend.amplify.app https://example-evidence-bucket.s3.us-east-1.amazonaws.com')
    expect(csp).toContain("img-src 'self' blob: data: https://example-evidence-bucket.s3.us-east-1.amazonaws.com")
    // frame-ancestors is ignored (with a console error) in a meta CSP, so it must not be there.
    expect(csp).not.toContain('frame-ancestors')
  })

  it('allows exactly the inline theme and anti-frame scripts and style of index.html, by hash', () => {
    const { scripts, styles } = inlineBlocks(html)
    expect(scripts).toHaveLength(2)
    expect(styles).toHaveLength(1)
    const csp = buildCsp({ ...prod, inlineScripts: scripts, inlineStyles: styles })
    for (const s of [...scripts, ...styles]) expect(csp).toContain(`'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`)
    // An edited inline script no longer matches.
    expect(csp).not.toContain(`'sha256-${createHash('sha256').update(scripts[0] + ' ', 'utf8').digest('base64')}'`)
  })

  it('places the meta tag first, before every script', () => {
    const out = injectCsp(html, "default-src 'self'")
    expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf('<script'))
    expect(() => injectCsp(out, "default-src 'self'")).toThrow(/already/)
  })

  it('refuses a deployed build without a bucket, and validates bucket and region', () => {
    expect(() => storageOrigin({ backendUrl: 'https://example.backend.amplify.app' })).toThrow(/BUCKET_NAME/)
    expect(() => storageOrigin({ ...prod, bucket: 'Bad_Bucket' })).toThrow(/bucket name/)
    expect(() => storageOrigin({ ...prod, bucketRegion: 'nowhere' })).toThrow(/region/)
    expect(storageOrigin({ backendUrl: 'http://localhost:3001' })).toBe('http://127.0.0.1:9000')
    expect(storageOrigin({ backendUrl: 'http://localhost:3001', s3Endpoint: 'http://127.0.0.1:9100/' })).toBe('http://127.0.0.1:9100')
  })
})
