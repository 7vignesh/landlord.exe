import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { HttpError } from './backend'
import { loadConfig, type ServerConfig } from './config'
import { sendError, sendJson } from './http'
import { EvidenceBucket } from './s3'
import { deleteEvidenceRoute, downloadUrlsRoute, purgeRoute, uploadUrlRoute } from './routes/evidence'
import { acknowledgeRoute, shareRoute } from './routes/share'
import { timestampRoute } from './routes/timestamp'

/**
 * ClearDeposit API server (`/api/*`). Deployed with the Amplify Gen 3 Node.js adapter
 * (`--route /api --static-dir dist`); locally `npm run dev` starts it next to Vite.
 */
export function createApp(config: ServerConfig, bucket = new EvidenceBucket(config)) {
  return async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://local')
    const path = url.pathname
    const method = req.method ?? 'GET'
    try {
      if (path === '/api/health' && method === 'GET') return sendJson(res, 200, { ok: true })
      if (path === '/api/timestamp' && method === 'POST') return await timestampRoute(req, res)
      if (path === '/api/evidence/upload-url' && method === 'POST') return await uploadUrlRoute(req, res, config, bucket)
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
  let file = normalize(join(root, decodeURIComponent(path)))
  if (!file.startsWith(root)) throw new HttpError(404, 'not_found', 'Not found.')
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html')
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'cache-control': file.includes(`${join(root, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  createReadStream(file).pipe(res)
}

async function main() {
  const config = loadConfig()
  const bucket = new EvidenceBucket(config)
  if (config.local) await bucket.ensureLocalBucket()
  const server = createServer(createApp(config, bucket))
  server.listen(config.port, config.host, () => {
    console.log(`[api] listening on http://${config.host}:${config.port} (backend ${config.backendUrl}, bucket ${config.bucket}${config.s3Endpoint ? ` at ${config.s3Endpoint}` : ''})`)
  })
}

const isEntry = process.argv[1] && /server[\\/]index\.(ts|js|mjs)$|dist-server[\\/]index\.(js|mjs)$/.test(process.argv[1])
if (isEntry) {
  main().catch((e) => {
    console.error('[api] failed to start:', e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
