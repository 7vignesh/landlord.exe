import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildTimeStampReq } from '../src/lib/tsa/request'
import { fakeTimeStampResponse } from '../src/lib/tsa/testing'
import { createApp } from './app'
import { timestampRoute } from './routes/timestamp'
import { HttpError } from './backend'
import { parseTsaUpstreams, type ServerConfig } from './config'
import { clientIp } from './http'
import type { EvidenceBucket } from './s3'

const HASH = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const config: ServerConfig = {
  port: 0,
  host: '127.0.0.1',
  backendUrl: 'http://localhost:3001',
  publishableKey: 'hpk_v1.local',
  bucket: 'test',
  region: 'us-east-1',
  tsaUpstreams: [],
  urlTtlSeconds: 300,
  local: true,
}

/** Runs one handler on a throwaway port. */
async function serve(handler: Parameters<typeof createServer>[1]): Promise<{ url: string; server: Server }> {
  const server = createServer(handler)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }
}

const asUser = async () => ({ userId: 'user-1' })
const UPSTREAMS = [
  { name: 'Alpha', url: 'http://tsa-alpha.test' },
  { name: 'Beta', url: 'http://tsa-beta.test' },
]
const authHeader = { authorization: 'Bearer test.jwt.value' }
const failOnError = (e: { status?: number }, res: import('node:http').ServerResponse) => {
  res.writeHead(e.status ?? 500)
  res.end()
}

describe('POST /api/timestamp relay', () => {
  it('fails over to the next authority and labels the one that answered', async () => {
    const calls: string[] = []
    const upstream: typeof fetch = async (url) => {
      calls.push(String(url))
      if (String(url).includes('alpha')) return new Response('down', { status: 503 })
      return new Response(fakeTimeStampResponse({ hash: HASH }) as BodyInit)
    }
    const { url, server } = await serve((req, res) => void timestampRoute(req, res, { upstreams: UPSTREAMS, fetchFn: upstream, authenticate: asUser }).catch((e) => failOnError(e, res)))
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/timestamp-query', ...authHeader }, body: buildTimeStampReq(HASH, Uint8Array.of(1, 2)).der as BodyInit })
    server.close()
    expect(res.status).toBe(200)
    expect(res.headers.get('x-tsa-name')).toBe('Beta')
    expect(calls).toEqual(UPSTREAMS.map((t) => t.url))
  })

  it('is not an open relay: it refuses anything but a small SHA-256 TimeStampReq', async () => {
    const { url, server } = await serve((req, res) => void timestampRoute(req, res, { upstreams: UPSTREAMS, authenticate: asUser }).catch((e) => failOnError(e, res)))
    const post = (body: BodyInit, type = 'application/timestamp-query') => fetch(url, { method: 'POST', headers: { 'content-type': type, ...authHeader }, body })
    const results = [
      (await post('hello')).status,
      (await post(new Uint8Array(2000) as BodyInit)).status,
      (await post(buildTimeStampReq(HASH, Uint8Array.of(1)).der as BodyInit, 'text/plain')).status,
    ]
    server.close()
    expect(results).toEqual([400, 413, 415])
  })

  it('requires a signed-in user, and never contacts an authority for anyone else', async () => {
    let upstreamCalls = 0
    const upstream: typeof fetch = async () => (upstreamCalls++, new Response(fakeTimeStampResponse({ hash: HASH }) as BodyInit))
    const reject = async () => {
      throw new HttpError(401, 'unauthorized', 'Your session has expired. Sign in again.')
    }
    const { url, server } = await serve((req, res) => void timestampRoute(req, res, { upstreams: UPSTREAMS, fetchFn: upstream, authenticate: reject }).catch((e) => failOnError(e, res)))
    const body = buildTimeStampReq(HASH, Uint8Array.of(1)).der as BodyInit
    const headers = { 'content-type': 'application/timestamp-query' }
    const noToken = await fetch(url, { method: 'POST', headers, body })
    const badToken = await fetch(url, { method: 'POST', headers: { ...headers, ...authHeader }, body })
    server.close()
    expect([noToken.status, badToken.status]).toEqual([401, 401])
    expect(upstreamCalls).toBe(0)
  })

  it('limits each user separately from the address, so one account cannot exhaust the relay', async () => {
    const upstream: typeof fetch = async () => new Response(fakeTimeStampResponse({ hash: HASH }) as BodyInit)
    const { url, server } = await serve((req, res) => void timestampRoute(req, res, { upstreams: UPSTREAMS, fetchFn: upstream, authenticate: async () => ({ userId: 'busy-user' }) }).catch((e) => failOnError(e, res)))
    const body = buildTimeStampReq(HASH, Uint8Array.of(1)).der as BodyInit
    const statuses: number[] = []
    for (let i = 0; i < 45; i++) {
      statuses.push((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/timestamp-query', ...authHeader }, body })).status)
    }
    server.close()
    expect(statuses.slice(0, 40).every((s) => s === 200)).toBe(true)
    expect(statuses.slice(40)).toEqual([429, 429, 429, 429, 429])
  })
})

describe('time authority configuration', () => {
  it('has no built-in authority: with none configured nothing is called and the caller falls back', async () => {
    let called = 0
    const upstream: typeof fetch = async () => (called++, new Response('x'))
    const { url, server } = await serve((req, res) => void timestampRoute(req, res, { upstreams: [], fetchFn: upstream, authenticate: asUser }).catch((e) => failOnError(e, res)))
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/timestamp-query', ...authHeader }, body: buildTimeStampReq(HASH, Uint8Array.of(1)).der as BodyInit })
    server.close()
    expect(res.status).toBe(503)
    expect(called).toBe(0)
  })

  it('skips an authority that asked clients to wait between requests', async () => {
    const calls: string[] = []
    const upstream: typeof fetch = async (u) => (calls.push(String(u)), new Response(fakeTimeStampResponse({ hash: HASH }) as BodyInit))
    const slow = [{ name: 'Slow', url: 'http://tsa-slow.test', minIntervalMs: 60_000 }, { name: 'Beta', url: 'http://tsa-beta.test' }]
    const { url, server } = await serve((req, res) => void timestampRoute(req, res, { upstreams: slow, fetchFn: upstream, authenticate: asUser }).catch((e) => failOnError(e, res)))
    const post = () => fetch(url, { method: 'POST', headers: { 'content-type': 'application/timestamp-query', ...authHeader }, body: buildTimeStampReq(HASH, Uint8Array.of(1)).der as BodyInit })
    const first = await post()
    const second = await post()
    server.close()
    expect([first.headers.get('x-tsa-name'), second.headers.get('x-tsa-name')]).toEqual(['Slow', 'Beta'])
  })

  it('parses TSA_UPSTREAMS and rejects malformed values', () => {
    expect(parseTsaUpstreams(undefined)).toEqual([])
    expect(parseTsaUpstreams('[{"name":"A","url":"https://tsa.example/ts","minIntervalMs":15000}]')).toEqual([{ name: 'A', url: 'https://tsa.example/ts', minIntervalMs: 15000 }])
    expect(() => parseTsaUpstreams('nope')).toThrow()
    expect(() => parseTsaUpstreams('[{"name":"A","url":"ftp://x"}]')).toThrow()
  })
})

describe('clientIp', () => {
  const req = (xff: string | undefined, remote = '10.0.0.9') =>
    ({ headers: xff === undefined ? {} : { 'x-forwarded-for': xff }, socket: { remoteAddress: remote } }) as unknown as import('node:http').IncomingMessage

  it('ignores addresses a client wrote to the left of the proxy-added entry', () => {
    expect(clientIp(req('6.6.6.6, 7.7.7.7, 203.0.113.5'), 1)).toBe('203.0.113.5')
    expect(clientIp(req('203.0.113.5'), 1)).toBe('203.0.113.5')
  })
  it('counts proxy hops from the right', () => {
    expect(clientIp(req('6.6.6.6, 203.0.113.5, 198.51.100.1'), 2)).toBe('203.0.113.5')
  })
  it('falls back to the socket when there is no usable header', () => {
    expect(clientIp(req(undefined), 1)).toBe('10.0.0.9')
    expect(clientIp(req('203.0.113.5'), 0)).toBe('10.0.0.9')
    expect(clientIp(req('203.0.113.5'), 3)).toBe('10.0.0.9')
  })
})
describe('API router', () => {
  let url = ''
  let server: Server
  beforeAll(async () => ({ url, server } = await serve(createApp(config, {} as EvidenceBucket))))
  afterAll(() => server.close())

  it('answers health and 404s unknown routes as JSON', async () => {
    expect((await fetch(`${url}/api/health`)).status).toBe(200)
    const res = await fetch(`${url}/api/nope`)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: 'No such API route.' } })
  })

  it('requires a bearer token on every tenant route', async () => {
    const statuses = await Promise.all([
      fetch(`${url}/api/evidence/upload-url`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
      fetch(`${url}/api/evidence/urls`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
      fetch(`${url}/api/evidence/00000000-0000-0000-0000-000000000000`, { method: 'DELETE' }),
      fetch(`${url}/api/workspaces/00000000-0000-0000-0000-000000000000/purge`, { method: 'POST' }),
    ]).then((r) => r.map((x) => x.status))
    expect(statuses).toEqual([401, 401, 401, 401])
  })

  it('requires a bearer token to timestamp', async () => {
    const res = await fetch(`${url}/api/timestamp`, { method: 'POST', headers: { 'content-type': 'application/timestamp-query' }, body: buildTimeStampReq(HASH, Uint8Array.of(1)).der as BodyInit })
    expect(res.status).toBe(401)
  })

  it('rejects malformed share tokens without touching the database', async () => {
    expect((await fetch(`${url}/api/share/not-a-token`)).status).toBe(404)
    expect((await fetch(`${url}/api/share/${'x'.repeat(10)}/acknowledge`, { method: 'POST' })).status).toBe(404)
  })

  it('sends no-store and nosniff on API responses', async () => {
    const res = await fetch(`${url}/api/health`)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })
})

describe('audit findings: static serving, headers, proxy hops', () => {
  it('does not serve files outside the static folder, including sibling folders with the same prefix', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const base = mkdtempSync(join(tmpdir(), 'cd-static-'))
    mkdirSync(join(base, 'dist'))
    mkdirSync(join(base, 'dist-server'))
    writeFileSync(join(base, 'dist', 'index.html'), '<!doctype html><p>app</p>')
    writeFileSync(join(base, 'dist-server', 'index.js'), 'SERVER SOURCE')
    const { url, server } = await serve(createApp({ ...config, staticDir: join(base, 'dist') }, {} as EvidenceBucket))
    try {
      const http = await import('node:http')
      const raw = (path: string) =>
        new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((resolve) => {
          http.get(`${url}${path}`, (res) => {
            let body = ''
            res.on('data', (c) => (body += c))
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }))
          })
        })
      for (const p of ['/..%2fdist-server%2findex.js', '/%2e%2e/dist-server/index.js', '/..%5cdist-server%5cindex.js']) {
        const r = await raw(p)
        expect(r.body).not.toContain('SERVER SOURCE')
      }
      const ok = await raw('/')
      expect(ok.status).toBe(200)
      expect(ok.headers['x-frame-options']).toBe('DENY')
      expect(String(ok.headers['content-security-policy'])).toContain("frame-ancestors 'none'")
      expect(ok.headers['referrer-policy']).toBe('no-referrer')
    } finally {
      server.close()
    }
  })

  it('API responses forbid framing', async () => {
    const { url, server } = await serve(createApp(config, {} as EvidenceBucket))
    try {
      const res = await fetch(`${url}/api/health`)
      expect(res.headers.get('x-frame-options')).toBe('DENY')
      expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    } finally {
      server.close()
    }
  })

  it('trusts no forwarded-for header locally, one proxy hop when deployed, and caps a bad setting at zero', async () => {
    const { defaultProxyHops } = await import('./http')
    expect(defaultProxyHops({ AMPLIFY_BACKEND_URL: 'http://localhost:3001' } as NodeJS.ProcessEnv)).toBe(0)
    expect(defaultProxyHops({ AMPLIFY_BACKEND_URL: 'https://x.example' } as NodeJS.ProcessEnv)).toBe(1)
    expect(defaultProxyHops({ TRUSTED_PROXY_HOPS: '2' } as NodeJS.ProcessEnv)).toBe(2)
    expect(defaultProxyHops({ TRUSTED_PROXY_HOPS: 'lots' } as NodeJS.ProcessEnv)).toBe(0)
  })
})
