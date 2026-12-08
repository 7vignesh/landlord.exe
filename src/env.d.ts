/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Inlined at build/dev start by `aws amplifygen3 local run` through vite.config.ts `define`. Empty when unset. */
  readonly AMPLIFY_BACKEND_URL: string
  readonly AMPLIFY_BACKEND_PUBLISHABLE_KEY: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
