// `npm run dev`: starts the API server (server/index.ts, reloads on change) and Vite together.
// `aws amplifygen3 local run` runs this with `-- --port <n> --strictPort` and the backend's
// AMPLIFY_BACKEND_URL / AMPLIFY_BACKEND_PUBLISHABLE_KEY in the environment; both children inherit them.
// Vite forwards /api to the API server (vite.config.ts). Local evidence storage (MinIO) is started first.
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { storageUp } from './storage.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const API_PORT = process.env.API_PORT ?? '8787'
const viteArgs = process.argv.slice(2)
// `local run` passes the dev port as PORT for non-Vite scripts; hand it to Vite so the trusted origin matches.
if (process.env.PORT && !viteArgs.includes('--port')) viteArgs.push('--port', process.env.PORT, '--strictPort')

try {
  await storageUp()
} catch (e) {
  console.warn(`[dev] local evidence storage is not available: ${e instanceof Error ? e.message : e}`)
  console.warn('[dev] uploads for signed-in accounts will fail until Docker is running (npm run storage:up). The demo still works.')
}

const children = [
  spawn(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), 'watch', '--clear-screen=false', join(root, 'server/index.ts')], {
    cwd: root,
    env: { ...process.env, PORT: API_PORT, HOST: '127.0.0.1' },
    stdio: 'inherit',
  }),
  spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), ...viteArgs], {
    cwd: root,
    env: { ...process.env, API_PORT },
    stdio: 'inherit',
  }),
]

let exiting = false
function shutdown(code) {
  if (exiting) return
  exiting = true
  for (const child of children) if (child.exitCode === null) child.kill()
  process.exit(code)
}
for (const child of children) child.on('exit', (code) => shutdown(code ?? 0))
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => shutdown(0))
