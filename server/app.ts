import { createReadStream, existsSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, normalize, relative, resolve, isAbsolute } from 'node:path'
import { authenticate } from './auth'
import { HttpError } from './backend'
import type { ServerConfig } from './config'
import { APP_HEADERS, sendError, sendJson } from './http'
import { EvidenceBucket } from './s3'
import { deleteEvidenceRoute, downloadUrlsRoute, finalizeRoute, purgeRoute, uploadUrlRoute } from './routes/evidence'
import { acknowledgeRoute, shareRoute } from './routes/share'
import { timestampRoute } from './routes/timestamp'

/**
 * ClearDeposit API server (`/api/*`). Deployed with the Amplify Gen 3 Node.js adapter
 * (`--route /api --static-dir dist`); locally `npm run dev` starts it next to Vite.
 *
 * This module has no side effects so tests and tools can import it. `server/index.ts` is the
 * entrypoint that listens; the adapter imports that file and expects it to start listening.
 */
export function createApp(config: ServerConfig, bucket = new EvidenceBucket(config)) {
  return async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://local')
    const path = url.pathname
    const method = req.method ?? 'GET'
    try {
      if (path === '/api/health' && method === 'GET') return sendJson(res, 200, { ok: true, timestamping: config.tsaUpstreams.length > 0 })
      if (path === '/api/timestamp' && method === 'POST') return await timestampRoute(req, res, { upstreams: config.tsaUpstreams, authenticate: (r) => authenticate(r, config) })
      if (path === '/api/evidence/upload-url' && method === 'POST') return await uploadUrlRoute(req, res, config, bucket)
      if (path === '/api/evidence/finalize' && method === 'POST') return await finalizeRoute(req, res, config, bucket)
      if (path === '/api/evidence/urls' && method === 'POST') return await downloadUrlsRoute(req, res, config, bucket)
      let m = /^\/api\/evidence\/([^/]+)$/.exec(path)
      if (m && method === 'DELETE') return await deleteEvidenceRoute(req, res, config, bucket, m[1])
      m = /^\/api\/workspaces\/([^/]+)\/purge$/.exec(path)
      if (m && method === 'POST') return await purgeRoute(req, res, config, bucket, m[1])
      m = /^\/api\/share\/([^/]+)$/.exec(path)
      if (m && method === 'GET') return await shareRoute(req, res, config, bucket, m[1])
      m = /^\/api\/share\/([^/]+)\/acknowledge$/.exec(path)
      if (m && method === 'POST') return await acknowledgeRoute(req, res, config, m[1])
      if (path.startsWith('/api/')) throw new HttpError(404, 'not_found', 'No such API route.')
      if (config.staticDir && (method === 'GET' || method === 'HEAD')) return serveStatic(config.staticDir, path, res)
      throw new HttpError(404, 'not_found', 'Not found.')
    } catch (error) {
      if (!res.headersSent) sendError(res, error)
      else res.destroy()
    }
  }
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
}

/** Local production mode only: serve the built SPA, falling back to index.html for client routes. */
function serveStatic(dir: string, path: string, res: ServerResponse) {
  const root = resolve(dir)
  let decoded: string
  try {
    decoded = decodeURIComponent(path)
  } catch {
    throw new HttpError(400, 'bad_request', 'Bad path.')
  }
  let file = normalize(join(root, decoded))
  // Containment by path segments, not by string prefix: dist-server must not count as inside dist.
  const rel = relative(root, file)
  if (decoded.includes('\0') || rel.startsWith('..') || isAbsolute(rel)) throw new HttpError(404, 'not_found', 'Not found.')
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html')
  res.writeHead(200, {
    ...APP_HEADERS,
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': file.includes(`${join(root, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  createReadStream(file).pipe(res)
}
