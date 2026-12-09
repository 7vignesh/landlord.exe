import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEMO_ANCHOR, demoAuthority } from '../../../tests/support/testTsa'
import { verifyTimestampToken } from './tsr'

const dir = join(import.meta.dirname, '..', '..', '..', 'tests', 'fixtures', 'tsr')
const data = new TextEncoder().encode('sign anything')

describe('the demonstration authority used by tests and sample bundles', () => {
  it('produces tokens the verifier accepts, labelled as demonstration', async () => {
    const stamp = await demoAuthority()
    const tsr = await stamp(data, { genTime: new Date('2026-12-10T10:00:00Z') })
    const r = await verifyTimestampToken(tsr, data, [DEMO_ANCHOR])
    expect(r).toMatchObject({ status: 'pass', genTimeUtc: '2026-12-10T10:00:00Z', anchorKind: 'demonstration' })
  })

  it('is rejected when its root is not configured', async () => {
    const stamp = await demoAuthority()
    const tsr = await stamp(data, { genTime: new Date('2026-12-10T10:00:00Z') })
    expect(await verifyTimestampToken(tsr, data, [])).toMatchObject({ status: 'indeterminate' })
  })

  it('is accepted by OpenSSL too, so it is a fair stand-in for a real authority', async () => {
    const probe = spawnSync('C:/msys64/ucrt64/bin/openssl.exe', ['version'], { encoding: 'utf8' })
    if (probe.status !== 0) return // OpenSSL not installed here
    const stamp = await demoAuthority()
    const tsr = await stamp(data, { genTime: new Date('2026-12-10T10:00:00Z') })
    const tmp = mkdtempSync(join(tmpdir(), 'cd-ossl-'))
    try {
      writeFileSync(join(tmp, 'x.tsr'), tsr)
      writeFileSync(join(tmp, 'x.bin'), data)
      const r = spawnSync('C:/msys64/ucrt64/bin/openssl.exe', ['ts', '-verify', '-data', join(tmp, 'x.bin'), '-in', join(tmp, 'x.tsr'), '-CAfile', join(dir, 'demo-root.crt'), '-attime', '1796000000'], { encoding: 'utf8' })
      expect(r.stderr + r.stdout).toMatch(/Verification: OK/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
