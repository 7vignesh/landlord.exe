// Runs `openssl ts -verify` over the fixture corpus and records pass/fail. This is the independent
// reference the TypeScript verifier is compared against (src/lib/verify/tsr.test.ts reads the committed
// result, and re-runs OpenSSL itself when it is installed).
//
//   node scripts/openssl-reference.mjs            (OPENSSL=path/to/openssl if not on PATH)
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'tsr')
const openssl = process.env.OPENSSL ?? (process.platform === 'win32' ? 'C:/msys64/ucrt64/bin/openssl.exe' : 'openssl')
const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))
const version = spawnSync(openssl, ['version'], { encoding: 'utf8' }).stdout.trim()

const results = {}
for (const [name, token] of Object.entries(index.tokens)) {
  const root = name.startsWith('ec-') ? index.roots.ec : name.startsWith('evil-') ? index.roots.evil : index.roots.rsa
  const r = spawnSync(openssl, ['ts', '-verify', '-data', 'file-a.bin', '-in', token.file, '-CAfile', root], { cwd: dir, encoding: 'utf8' })
  results[name] = { ok: r.status === 0, detail: (r.stderr || r.stdout).split(/\r?\n/).filter((l) => /Verification|error|:/.test(l) && !/^Using configuration/.test(l))[0]?.trim() ?? '' }
}
writeFileSync(join(dir, 'openssl-reference.json'), `${JSON.stringify({ openssl: version, results }, null, 2)}\n`)
for (const [name, r] of Object.entries(results)) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${name.padEnd(24)} ${r.detail}`)
