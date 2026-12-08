import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildTimeStampReq } from '../src/lib/tsa/request'
import { fakeTimeStampResponse } from '../src/lib/tsa/testing'
import { createApp } from './index'
import { timestampRoute, TSA_UPSTREAMS } from './routes/timestamp'
import type { ServerConfig } from './config'
import type { EvidenceBucket } from './s3'

const HASH = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const config: ServerConfig = {
  port: 0,
  host: '127.0.0.1',
  backendUrl: 'http://localhost:3001',
  publishableKey: 'hpk_v1.local',
  bucket: 'test',
  region: 'us-east-1',
  urlTtlSeconds: 300,
  local: true,
}

/** Runs one handler on a throwaway port. */
async function serve(handler: Parameters<typeof createServer>[1]): Promise<{ url: string; server: Server }> {
  const server = createServer(handler)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }
}

describe('POST /api/timestamp relay', () => {
  it('fails over to the next authority and labels the one that answered', async () => {
    const calls: string[] = []
    const upstream: typeof fetch = async (url) => {
      calls.push(String(url))
      if (String(url).includes('digicert')) return new Response('down', { status: 503 })
      return new Response(fakeTimeStampResponse({ hash: HASH }) as BodyInit)
    }
    const { url, server } = await serve((req, res) => void timestampRoute(req, res, upstream).catch((e) => { res.writeHead(e.status ?? 500); res.end() }))
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/timestamp-query' }, body: buildTimeStampReq(HASH, Uint8Array.of(1, 2)).der as BodyInit })
    server.close()
    expect(res.status).toBe(200)
    expect(res.headers.get('x-tsa-name')).toBe('Sectigo')
    expect(calls).toEqual(TSA_UPSTREAMS.map((t) => t.url))
  })

  it('is not an open relay: it refuses anything but a small SHA-256 TimeStampReq', async () => {
    const app = createApp(config, {} as EvidenceBucket)
    const { url, server } = await serve(app)
    const post = (body: BodyInit, type = 'application/timestamp-query') => fetch(`${url}/api/timestamp`, { method: 'POST', headers: { 'content-type': type }, body })
    const results = [
      (await post('hello')).status,
      (await post(new Uint8Array(2000) as BodyInit)).status,
      (await post(buildTimeStampReq(HASH, Uint8Array.of(1)).der as BodyInit, 'text/plain')).status,
    ]
    server.close()
    expect(results).toEqual([400, 413, 415])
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
