import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'

// Leave server.port unset: `aws amplifygen3 local run` assigns it and trusts that origin.
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss()],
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
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
    setupFiles: ['./src/test/setup.ts'],
  },
}))
