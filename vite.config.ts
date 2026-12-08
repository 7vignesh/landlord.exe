import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'

// Leave server.port unset: `aws amplifygen3 local run` assigns it and trusts that origin.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ''),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '',
    ),
  },
  server: {
    // Dev-only proxy to public RFC 3161 time-stamping authorities. Browsers cannot call them
    // directly (plain HTTP, no CORS). A deployed build needs a server route instead (task T0).
    proxy: {
      '/api/tsa/digicert': {
        target: 'http://timestamp.digicert.com',
        changeOrigin: true,
        rewrite: () => '/',
      },
      '/api/tsa/sectigo': {
        target: 'http://timestamp.sectigo.com',
        changeOrigin: true,
        rewrite: () => '/',
      },
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
  },
})