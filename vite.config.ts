import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import { buildCsp, injectCsp, inlineBlocks } from './scripts/csp.ts'

// Leave server.port unset: `aws amplifygen3 local run` assigns it and trusts that origin.
/**
 * A production build of the app must know its backend, or every account feature is silently switched off while
 * /api/health still looks fine. Set CLEARDEPOSIT_DEMO_ONLY=1 to build the zero-login demo on purpose without one.
 */
function requireBackendForAccountBuild(command: string, isSsrBuild: boolean | undefined) {
  if (command !== 'build' || isSsrBuild || process.env.VITEST) return
  if (process.env.CLEARDEPOSIT_DEMO_ONLY === '1') {
    console.warn('[build] CLEARDEPOSIT_DEMO_ONLY=1: building the demo-only app. Sign-in and accounts are disabled.')
    return
  }
  const missing = ['AMPLIFY_BACKEND_URL', 'AMPLIFY_BACKEND_PUBLISHABLE_KEY'].filter((k) => !process.env[k])
  if (missing.length) {
    throw new Error(`Refusing to build: ${missing.join(' and ')} not set, so sign-in and accounts would not work. Set them (aws amplifygen3 local run / the deployment injects them), or set CLEARDEPOSIT_DEMO_ONLY=1 for a demo-only build.`)
  }
}

/** Production builds only: adds the Content Security Policy meta tag (scripts/csp.ts). Dev keeps Vite's HMR. */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'landlord-exe:csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (process.env.CLEARDEPOSIT_DEMO_ONLY === '1' && !process.env.AMPLIFY_BACKEND_URL) return html
        const { scripts, styles } = inlineBlocks(html)
        const policy = buildCsp({
          backendUrl: process.env.AMPLIFY_BACKEND_URL ?? '',
          bucket: process.env.BUCKET_NAME,
          bucketRegion: process.env.BUCKET_REGION,
          s3Endpoint: process.env.S3_ENDPOINT,
          inlineScripts: scripts,
          inlineStyles: styles,
        })
        return injectCsp(html, policy)
      },
    },
  }
}

export default defineConfig(({ command, isSsrBuild }) => (requireBackendForAccountBuild(command, isSsrBuild), {
  plugins: [react(), tailwindcss(), ...(isSsrBuild ? [] : [contentSecurityPolicy()])],
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(import.meta.dirname, 'src') },
      // The SDK's default credential chain reads ~/.aws, which makes the adapter's dependency
      // tracer glob the build machine's home directory. Server clients get explicit credentials.
      ...(isSsrBuild
        ? [{ find: '@aws-sdk/credential-provider-node', replacement: path.resolve(import.meta.dirname, 'server/aws-default-credentials-stub.ts') }]
        : []),
    ],
  },
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ''),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '',
    ),
  },
  server: {
    // Dev only: forward /api to our own API server (server/index.ts), started by `npm run dev`.
    // Deployed, the Amplify Node.js adapter routes /api to the same server code.
    proxy: {
      '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? '8787'}`, changeOrigin: false },
    },
  },
  // For `npm run build:server` (vite build --ssr server/index.ts): bundle the server's dependencies into one file.
  // Only for that build: tests also run through Vite's SSR pipeline and must keep dependencies external.
  ssr: isSsrBuild ? { noExternal: true, target: 'node' } : undefined,
  // One self-contained server file: the adapter's dependency tracer follows imports, and a
  // single file avoids a cyclic graph between the entry and its dynamic-import chunks.
  build: isSsrBuild ? { copyPublicDir: false, rollupOptions: { output: { inlineDynamicImports: true } } } : undefined,
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts', 'scripts/**/*.test.ts'],
    setupFiles: ['./src/test/setup.ts'],
  },
}))
