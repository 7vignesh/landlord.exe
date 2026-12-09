import { readFileSync } from 'node:fs'
import { dirname, join, normalize, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The verifier must run anywhere (browser page, a script, a future CLI) and must not depend on ClearDeposit's
 * backend. This walks the real import graph from verifyBundle.ts and allows only portable modules.
 */
const SRC = join(import.meta.dirname, '..', '..')
const ALLOWED_PACKAGES = new Set(['asn1js', 'pkijs'])
const ENTRY = join(SRC, 'lib', 'verify', 'verifyBundle.ts')
const FORBIDDEN_TEXT = [/\bwindow\./, /\bdocument\./, /\blocalStorage\b/, /\bfetch\(/, /\bprocess\./, /\bDate\.now\(/, /new Date\(\)/, /Math\.random\(/]

function imports(file: string): string[] {
  const text = readFileSync(file, 'utf8')
  return [...text.matchAll(/^\s*(?:import|export)[^'"]*from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1])
}

function walk(): { files: string[]; packages: Set<string> } {
  const seen = new Set<string>()
  const packages = new Set<string>()
  const queue = [ENTRY]
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    for (const spec of imports(file)) {
      if (spec.startsWith('.')) queue.push(normalize(join(dirname(file), spec.endsWith('.ts') ? spec : `${spec}.ts`)))
      else packages.add(spec)
    }
  }
  return { files: [...seen].map((f) => relative(SRC, f).replace(/\\/g, '/')).sort(), packages }
}

describe('verifier portability', () => {
  const graph = walk()

  it('imports only asn1js and pkijs from outside the repository', () => {
    expect([...graph.packages].filter((p) => !ALLOWED_PACKAGES.has(p))).toEqual([])
  })

  it('stays inside a small set of pure modules (no repository, backend, React or app state)', () => {
    expect(graph.files).toEqual(['lib/bytes.ts', 'lib/hash.ts', 'lib/provenance.ts', 'lib/verify/binding.ts', 'lib/verify/canonical.ts', 'lib/verify/manifest.ts', 'lib/verify/tsr.ts', 'lib/verify/verifyBundle.ts', 'lib/verify/zip.ts'])
  })

  it('uses no browser globals, network, process, clock or randomness', () => {
    for (const f of graph.files) {
      const text = readFileSync(join(SRC, f), 'utf8')
      for (const pattern of FORBIDDEN_TEXT) expect(`${f}: ${pattern.test(text)}`).toBe(`${f}: false`)
    }
  })
})
