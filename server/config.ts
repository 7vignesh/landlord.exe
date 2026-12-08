import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Server configuration.
 *
 * Deployed (Amplify Gen 3, Node.js adapter): `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` come
 * from the deployment, `BUCKET_NAME` and `BUCKET_REGION` from the `s3` integration, and S3 credentials
 * from the environment's role (default credential chain). Nothing secret is configured by hand.
 *
 * Local: the same variables from `aws amplifygen3 local run`, plus MinIO (S3-compatible) details read
 * from `.secrets/minio.env`, which `npm run storage:up` creates.
 */
export interface ServerConfig {
  port: number
  host: string
  backendUrl: string
  publishableKey: string
  bucket: string
  region: string
  /** Set only locally: the S3-compatible endpoint (MinIO). */
  s3Endpoint?: string
  s3Credentials?: { accessKeyId: string; secretAccessKey: string }
  /** Serve the built SPA from this folder (local production mode). The Amplify adapter serves it when deployed. */
  staticDir?: string
  /** Lifetime of presigned URLs. */
  urlTtlSeconds: number
  local: boolean
}

function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {}
  return Object.fromEntries(
    readFileSync(path, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith('#') && l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  )
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): ServerConfig {
  const backendUrl = env.AMPLIFY_BACKEND_URL ?? ''
  const publishableKey = env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ''
  if (!backendUrl || !publishableKey) {
    throw new Error('AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY must be set (start the app with `aws amplifygen3 local run`).')
  }
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(backendUrl)
  const minio = local ? readEnvFile(join(cwd, '.secrets', 'minio.env')) : {}
  const s3Endpoint = env.S3_ENDPOINT ?? (local ? 'http://127.0.0.1:9000' : undefined)
  const bucket = env.BUCKET_NAME ?? (local ? 'cleardeposit-evidence' : '')
  if (!bucket) throw new Error('BUCKET_NAME is not set. Connect an S3 bucket with `aws amplifygen3 integration connect s3`.')

  return {
    port: Number(env.PORT ?? 8787),
    host: env.HOST ?? '127.0.0.1',
    backendUrl,
    publishableKey,
    bucket,
    region: env.BUCKET_REGION ?? env.AWS_REGION ?? 'us-east-1',
    s3Endpoint,
    s3Credentials:
      local && minio.MINIO_ROOT_USER
        ? { accessKeyId: minio.MINIO_ROOT_USER, secretAccessKey: minio.MINIO_ROOT_PASSWORD }
        : undefined,
    staticDir: env.SERVE_STATIC,
    urlTtlSeconds: 300,
    local,
  }
}
