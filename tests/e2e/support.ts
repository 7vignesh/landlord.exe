import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server'
import { expect, type Page } from '@playwright/test'
import { loadConfig } from '../../server/config'
import { EvidenceBucket } from '../../server/s3'

export const BACKEND_URL = 'http://localhost:3001'
export const PUBLISHABLE_KEY = 'hpk_v1.local'
export const UNACKNOWLEDGED = 'No acknowledgement recorded. Link shared by tenant (self-logged, UTC)'

const here = dirname(fileURLToPath(import.meta.url))
export const ROOT = join(here, '..', '..')
export const fixture = (name: string) => join(ROOT, 'tests', 'fixtures', name)
export const sha256OfFile = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')

/** service_role on the LOCAL stack only (placeholder signing). Used to verify database state and to set up time-based cases. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const adminDb = createClient<any>(BACKEND_URL, { awsCredentialsProvider: async () => ({ accessKeyId: 'local', secretAccessKey: 'local' }) })
export const adminAuth = createServerAdmin({ baseUrl: `${BACKEND_URL}/auth` })

/** Direct access to local S3 (MinIO), to check encryption and that objects are really gone. */
export const bucket = new EvidenceBucket(loadConfig({ AMPLIFY_BACKEND_URL: BACKEND_URL, AMPLIFY_BACKEND_PUBLISHABLE_KEY: PUBLISHABLE_KEY } as NodeJS.ProcessEnv, ROOT))

/** A Node-side client signed in as a test user, to probe RLS directly through the Data API. */
export async function signedInClient(email: string, password: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = createClient<any>(BACKEND_URL, PUBLISHABLE_KEY)
  const res = await client.auth.signIn.email({ email, password })
  if (res.error) throw new Error(`sign-in failed for ${email}: ${res.error.message}`)
  const jwt = (await client.auth.getSession()).data?.session?.access_token
  if (!jwt) throw new Error('no session token')
  return { client, jwt }
}

// ---- test users registry, so global teardown deletes everything the run created -------------

// One file per user, because the desktop and mobile projects run in parallel workers.
const REGISTRY = join(here, '.auth', 'users')
export function registerUser(email: string): void {
  mkdirSync(REGISTRY, { recursive: true })
  writeFileSync(join(REGISTRY, `${createHash('sha256').update(email).digest('hex').slice(0, 16)}.json`), JSON.stringify({ email }))
}
export function registeredUsers(): string[] {
  if (!existsSync(REGISTRY)) return []
  return readdirSync(REGISTRY).map((f) => (JSON.parse(readFileSync(join(REGISTRY, f), 'utf8')) as { email: string }).email)
}
export function clearRegistry(): void {
  rmSync(REGISTRY, { recursive: true, force: true })
}
export function uniqueEmail(tag: string, project: string): string {
  return `e2e-${tag}-${project.replace(/[^a-z0-9]/gi, '').toLowerCase()}-${Date.now()}@example.com`
}

// ---- guards: fail on page errors, console errors, 5xx, and horizontal overflow ----------------

export interface Guards {
  /** HTTP statuses this flow triggers on purpose (for example 401 for a wrong password). */
  allow(...statuses: number[]): void
  assertClean(): void
}

export function attachGuards(page: Page, label: string): Guards {
  const problems: string[] = []
  let allowed = new Set<number>()
  const tolerated = (status: number, url: string) =>
    allowed.has(status) || (url.includes('/api/timestamp') && (status === 502 || status === 504))

  page.on('pageerror', (e) => problems.push(`[${label}] uncaught page error: ${e.message}`))
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    const url = msg.location()?.url ?? ''
    const m = /status of (\d{3})/.exec(text)
    if (m && tolerated(Number(m[1]), url)) return
    if (/getUserMedia|NotAllowedError|NotFoundError: Requested device/.test(text)) return // no camera headless
    problems.push(`[${label}] console error: ${text}${url ? ` (${url})` : ''}`)
  })
  page.on('response', (r) => {
    if (r.status() >= 500 && !tolerated(r.status(), r.url())) problems.push(`[${label}] HTTP ${r.status()} from ${r.url()}`)
  })
  return {
    allow: (...statuses) => (allowed = new Set([...allowed, ...statuses])),
    assertClean: () => {
      allowed = new Set()
      const found = problems.splice(0)
      expect(found, found.join('\n')).toEqual([])
    },
  }
}

export async function expectNoHorizontalOverflow(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, `horizontal overflow of ${overflow}px on ${where}`).toBeLessThanOrEqual(1)
}

/** Waits until every <img> under `scope` has really loaded (not just an <img> tag with a broken URL). */
export async function expectImagesLoaded(page: Page, selector: string): Promise<number> {
  await expect
    .poll(
      () =>
        page.$$eval(selector, (imgs) =>
          (imgs as HTMLImageElement[]).every((i) => i.complete && i.naturalWidth > 0) ? imgs.length : -1,
        ),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0)
  return page.$$eval(selector, (imgs) => imgs.length)
}

/** Reads the ledger figures with whitespace removed. efund is one figure, or a range written ₹x to₹y without spaces. */
export async function ledger(page: Page) {
  const read = async (id: string) => (await page.getByTestId(id).innerText()).replace(/\s/g, '')
  return { deposit: await read('stat-deposit'), claimed: await read('stat-claimed'), supported: await read('stat-supported'), refund: await read('stat-refund') }
}
