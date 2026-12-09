import { createClient } from '@aws-amplifygen3/backend-client-js'

/** One client for the page. It handles sign-in and, once signed in, sends the user's JWT with each query. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type BackendClient = ReturnType<typeof createClient<any>>

let client: BackendClient | undefined

/** False when the dev server was started without `aws amplifygen3 local run` (no URL or key injected). */
export function backendConfigured(): boolean {
  return Boolean(import.meta.env.AMPLIFY_BACKEND_URL && import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY)
}

/** True for the local Amplify stack, the only place development mail is caught by Mailpit. */
export function isLocalBackend(): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(import.meta.env.AMPLIFY_BACKEND_URL ?? '')
}

export function backend(): BackendClient {
  if (!client) {
    if (!backendConfigured()) throw new Error('The backend is not configured. Start the app with `aws amplifygen3 local run`.')
    client = createClient(import.meta.env.AMPLIFY_BACKEND_URL, import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY)
  }
  return client
}
