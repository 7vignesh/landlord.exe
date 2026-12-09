import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { IDS, TOY_RULES, makeBundle } from '../../../tests/support/bundleFactory'
import { DEMO_ANCHOR, demoAuthority } from '../../../tests/support/testTsa'
import { sha256Hex } from '../hash'
import { canonicalize } from './canonical'
import { readZip, writeZip } from './zip'
import { verifyBundle, type VerifyOptions } from './verifyBundle'

const NOW = '2026-12-11T00:00:00Z'
const OPTIONS: VerifyOptions = { referenceTimeUtc: NOW, anchors: [DEMO_ANCHOR], rules: TOY_RULES }
const enc = new TextEncoder()

/** Unzips, lets the test edit the file map, re-zips. */
function edit(zip: Uint8Array, fn: (files: Map<string, Uint8Array>) => void): Uint8Array {
  const files = new Map(readZip(zip).map((e) => [e.name, new Uint8Array(e.data)]))
  fn(files)
  return writeZip(files)
}
const codes = (r: Awaited<ReturnType<typeof verifyBundle>>) => r.checks.filter((c) => c.status !== 'pass' && c.status !== 'not_applicable').map((c) => c.code)
const item = (r: Awaited<ReturnType<typeof verifyBundle>>, id: string) => r.items.find((i) => i.id === id)!

describe('verifyBundle: a genuine bundle', () => {
  it('passes all three axes and classifies each item honestly', async () => {
    const { zip } = await makeBundle()
    const r = await verifyBundle(zip, OPTIONS)
    expect(codes(r)).toEqual([])
    expect(r.integrity).toBe('verified_demonstration')
    expect(r.anchor).toMatchObject({ status: 'pass', existedByUtc: '2026-12-10T10:00:06Z', kind: 'demonstration' })
    expect(r.reproducibility).toBe('reproduced')

    expect(item(r, IDS.photoTsa)).toMatchObject({ timeEvidence: 'rfc3161_demonstration', existedByUtc: '2026-12-10T10:00:00Z', tier: 1, tierLabel: 'Live Capture (RFC 3161 timestamped)' })
    expect(item(r, IDS.photoChain)).toMatchObject({ timeEvidence: 'hash_chain_only', tierLabel: 'Live Capture (hash-chain)' })
    expect(item(r, IDS.photoRetro)).toMatchObject({ timeEvidence: 'self_reported', tier: 2, tierLabel: 'Retroactive / Self-Reported EXIF' })
    // Stamped at import: real time evidence for the FILE, still labelled Tier 2, and its reported date stays separate.
    expect(item(r, IDS.retroStamped)).toMatchObject({ timeEvidence: 'rfc3161_demonstration', tier: 2, tierLabel: 'Retroactive / Self-Reported EXIF' })
    expect(item(r, IDS.retroStamped).reportedDate).toMatchObject({ source: 'exif', value: '2023-09-01T11:00:00.000Z' })
    expect(item(r, IDS.invoice)).toMatchObject({ kind: 'invoice', timeEvidence: 'self_reported' })
    expect(r.items.every((i) => i.coveredByAnchor && i.fileCheck === 'pass')).toBe(true)
  })

  it('is byte-for-byte deterministic for the same inputs and tokens', async () => {
    const a = await makeBundle()
    const b = await makeBundle()
    expect(Buffer.from(a.zip).equals(Buffer.from(b.zip))).toBe(true)
  })

  it('always lists the limitations, including revocation and what a timestamp does not prove', async () => {
    const r = await verifyBundle((await makeBundle()).zip, OPTIONS)
    const text = r.limitations.join(' ')
    expect(text).toMatch(/revocation was not checked/i)
    expect(text).toMatch(/does not show when or where a photograph was taken/)
    expect(text).toMatch(/not legal advice/)
  })
})

describe('verifyBundle: tampering', () => {
  it('detects a changed evidence file', async () => {
    const { zip } = await makeBundle()
    const r = await verifyBundle(edit(zip, (f) => f.set(`evidence/${IDS.photoRetro}.jpg`, enc.encode('a different photo'))), OPTIONS)
    expect(r.integrity).toBe('failed')
    expect(codes(r)).toContain('hash_mismatch')
    expect(item(r, IDS.photoRetro).fileCheck).toBe('fail')
  })

  it('detects a replaced file whose hash was also updated in the manifest (the anchor no longer matches)', async () => {
    const { zip, manifest } = await makeBundle()
    const replaced = enc.encode('a fabricated photo')
    const hash = await sha256Hex(replaced)
    const forged = { ...manifest, evidence: manifest.evidence.map((e) => (e.id === IDS.photoRetro ? { ...e, sha256: hash, bytes: replaced.length } : e)) }
    const r = await verifyBundle(
      edit(zip, (f) => {
        f.set(`evidence/${IDS.photoRetro}.jpg`, replaced)
        f.set('manifest.json', enc.encode(canonicalize(forged)))
      }),
      OPTIONS,
    )
    expect(codes(r)).not.toContain('hash_mismatch')
    expect(r.anchor).toMatchObject({ status: 'fail', code: 'imprint_mismatch' })
    expect(r.integrity).toBe('failed')
  })

  it('a forged manifest can only be re-anchored at a later time, and that later time is what the verifier reports', async () => {
    const later = new Date('2027-03-01T00:00:00Z')
    const r = await verifyBundle((await makeBundle({ anchorTime: later })).zip, OPTIONS)
    expect(r.anchor.existedByUtc).toBe('2027-03-01T00:00:00Z')
  })
  it('detects a missing file and an extra file', async () => {
    const { zip } = await makeBundle()
    expect(codes(await verifyBundle(edit(zip, (f) => f.delete(`evidence/${IDS.invoice}.pdf`)), OPTIONS))).toContain('missing_file')
    const extra = await verifyBundle(edit(zip, (f) => f.set('evidence/extra.jpg', enc.encode('x'))), OPTIONS)
    expect(codes(extra)).toContain('unlisted_file')
    expect(extra.integrity).toBe('failed')
  })

  it('detects a swapped per-item token', async () => {
    const { zip } = await makeBundle()
    const r = await verifyBundle(
      edit(zip, (f) => {
        const a = f.get(`timestamps/${IDS.photoTsa}.tsr`)!
        f.set(`timestamps/${IDS.photoTsa}.tsr`, f.get(`timestamps/${IDS.retroStamped}.tsr`)!)
        f.set(`timestamps/${IDS.retroStamped}.tsr`, a)
      }),
      OPTIONS,
    )
    expect(r.integrity).toBe('failed') // token files are listed with hashes in the manifest
  })

  it('reports an edited manifest that is no longer canonical', async () => {
    const { zip } = await makeBundle()
    const r = await verifyBundle(edit(zip, (f) => f.set('manifest.json', enc.encode(` ${new TextDecoder().decode(f.get('manifest.json')!)}`))), OPTIONS)
    expect(r).toMatchObject({ integrity: 'failed' })
    expect(codes(r)).toEqual(['not_canonical'])
  })

  it('refuses a manifest that relabels a retroactive item as a live capture', async () => {
    const { zip, manifest } = await makeBundle()
    const forged = { ...manifest, evidence: manifest.evidence.map((e) => (e.id === IDS.photoRetro ? { ...e, tierLabel: 'Live Capture (RFC 3161 timestamped)' } : e)) }
    const r = await verifyBundle(edit(zip, (f) => f.set('manifest.json', enc.encode(canonicalize(forged)))), OPTIONS)
    expect(codes(r)).toContain('tier_label_mismatch')
  })

  it('refuses a manifest whose claimed token time differs from the token', async () => {
    const { zip, manifest } = await makeBundle()
    const forged = {
      ...manifest,
      evidence: manifest.evidence.map((e) => (e.id === IDS.photoTsa && e.timestamp.status === 'rfc3161' ? { ...e, timestamp: { ...e.timestamp, claimedGenTimeUtc: '2023-09-01T10:00:00Z' } } : e)),
    }
    const r = await verifyBundle(
      edit(zip, (f) => {
        f.set('manifest.json', enc.encode(canonicalize(forged)))
        f.delete('manifest.tsr')
      }),
      OPTIONS,
    )
    expect(codes(r)).toContain('gen_time_claim_mismatch')
    expect(item(r, IDS.photoTsa).timeEvidence).toBe('rfc3161_invalid')
    expect(r.integrity).toBe('failed')
  })
})
describe('verifyBundle: missing or unverifiable material is never a pass', () => {
  it('an unanchored bundle is verified_unanchored, not verified_anchored', async () => {
    const r = await verifyBundle((await makeBundle({ anchored: false })).zip, OPTIONS)
    expect(r.integrity).toBe('verified_unanchored')
    expect(r.anchor).toMatchObject({ status: 'indeterminate', code: 'anchor_missing' })
    expect(r.items.every((i) => !i.coveredByAnchor)).toBe(true)
  })

  it('with no trusted root, tokens are unverifiable and the anchor is indeterminate', async () => {
    const r = await verifyBundle((await makeBundle()).zip, { ...OPTIONS, anchors: [] })
    expect(r.integrity).toBe('verified_unanchored')
    expect(item(r, IDS.photoTsa).timeEvidence).toBe('rfc3161_unverifiable')
    expect(item(r, IDS.photoTsa).existedByUtc).toBeUndefined()
  })

  it('a token over the wrong file is invalid', async () => {
    const stamp = await demoAuthority()
    const wrong = async () => stamp(enc.encode('some other file'), { genTime: new Date('2026-12-10T10:00:00Z') })
    const r = await verifyBundle((await makeBundle({ stampItem: wrong })).zip, OPTIONS)
    expect(item(r, IDS.photoTsa).timeEvidence).toBe('rfc3161_invalid')
    expect(codes(r)).toContain('imprint_mismatch')
    expect(r.integrity).toBe('failed')
  })

  it('unknown calculation rules: not reproducible, but integrity is unaffected', async () => {
    const r = await verifyBundle((await makeBundle({ rulesVersion: 'future-9' })).zip, OPTIONS)
    expect(r.reproducibility).toBe('not_reproducible')
    expect(codes(r)).toContain('unknown_rules_version')
    expect(r.integrity).toBe('verified_demonstration')
  })

  it('a stored result that the rules do not reproduce is a mismatch', async () => {
    const r = await verifyBundle((await makeBundle({ result: enc.encode('{"total":999}') })).zip, OPTIONS)
    expect(r.reproducibility).toBe('mismatch')
    expect(r.integrity).toBe('verified_demonstration')
  })

  it('malformed archives fail without throwing', async () => {
    for (const bad of [new Uint8Array(0), enc.encode('not a zip'), writeZip([{ name: 'readme.txt', data: enc.encode('x') }])]) {
      const r = await verifyBundle(bad, OPTIONS)
      expect(['failed', 'indeterminate']).toContain(r.integrity)
      expect(r.limitations.length).toBeGreaterThan(0)
    }
  })

  it('a compressed (re-zipped) archive is unsupported, with a clear reason', async () => {
    const raw = (await makeBundle()).zip
    const copy = Uint8Array.from(raw)
    new DataView(copy.buffer).setUint16(8, 8, true) // method = deflate in the first local header
    const r = await verifyBundle(copy, OPTIONS)
    expect(r.integrity).toBe('failed')
  })
})

describe('VERIFY.txt: the OpenSSL instructions work on a real exported bundle', () => {
  const openssl = 'C:/msys64/ucrt64/bin/openssl.exe'
  const available = spawnSync(openssl, ['version']).status === 0

  it.runIf(available)('every `openssl ts -verify` command in VERIFY.txt prints Verification: OK', async () => {
    const { zip } = await makeBundle()
    const dir = mkdtempSync(join(tmpdir(), 'cd-bundle-'))
    try {
      for (const e of readZip(zip)) {
        mkdirSync(dirname(join(dir, e.name)), { recursive: true })
        writeFileSync(join(dir, e.name), e.data)
      }
      writeFileSync(join(dir, 'root.pem'), readFileSync(join(import.meta.dirname, '..', '..', '..', 'tests', 'fixtures', 'tsr', 'demo-root.crt')))
      const commands = readFileSync(join(dir, 'verify.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('openssl ts -verify'))
      expect(commands.length).toBe(3) // the manifest and the two stamped items
      for (const cmd of commands) {
        const args = cmd.split(/\s+/).slice(1)
        const r = spawnSync(openssl, args, { cwd: dir, encoding: 'utf8' })
        expect(`${cmd}\n${r.stdout}${r.stderr}`).toMatch(/Verification: OK/)
      }
      // And a tampered file is caught by the same command.
      writeFileSync(join(dir, 'manifest.json'), '{}')
      const r = spawnSync(openssl, commands[0].split(/\s+/).slice(1), { cwd: dir, encoding: 'utf8' })
      expect(r.stdout + r.stderr).not.toMatch(/Verification: OK/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})


describe('audit findings: demonstration trust, binding and malformed events', () => {
  it('a bundle signed with the public demo key never gets the production anchored result', async () => {
    const r = await verifyBundle((await makeBundle({ anchorTime: new Date('2020-01-01T00:00:00Z') })).zip, OPTIONS)
    expect(r.integrity).toBe('verified_demonstration')
    expect(r.integrity).not.toBe('verified_anchored')
    expect(r.anchor.kind).toBe('demonstration')
  })

  it('the same bundle under a production-kind root is verified_anchored', async () => {
    const r = await verifyBundle((await makeBundle()).zip, { ...OPTIONS, anchors: [{ ...DEMO_ANCHOR, kind: 'production' }] })
    expect(r.integrity).toBe('verified_anchored')
  })

  it('flags an audit input whose deposit contradicts the manifest, even though the result reproduces from it', async () => {
    const { zip } = await makeBundle({ editAuditInput: (i) => { i.lease.depositCents = 999999 } })
    const r = await verifyBundle(zip, OPTIONS)
    expect(r.reproducibility).toBe('mismatch')
    expect(r.checks.some((c) => c.code === 'input_manifest_mismatch' && /deposit/.test(c.message))).toBe(true)
  })

  it('flags an audit input that upgrades a Tier 2 item to Tier 1', async () => {
    const { zip } = await makeBundle({ editAuditInput: (i) => { i.evidence.find((e: { id: string }) => e.id === IDS.photoRetro).tier = 1 } })
    const r = await verifyBundle(zip, OPTIONS)
    expect(r.reproducibility).toBe('mismatch')
    expect(r.checks.some((c) => c.code === 'input_manifest_mismatch' && /tier/.test(c.message))).toBe(true)
  })

  it('flags evidence ids, phases, tags and invoice references that the manifest does not have', async () => {
    const { zip } = await makeBundle({
      editAuditInput: (i) => {
        i.evidence.push({ id: 'ghost-1', kind: 'photo', roomId: null, phase: 'move_in', tags: [], tier: 1 })
        i.evidence[0].phase = 'move_out'
        i.evidence[1].tags = ['stain']
        i.claims.push({ id: 'c1', invoiceItemId: 'nope' })
        i.evidence = i.evidence.filter((e: { id: string }) => e.id !== IDS.invoice)
      },
    })
    const msgs = (await verifyBundle(zip, OPTIONS)).checks.filter((c) => c.code === 'input_manifest_mismatch').map((c) => c.message).join('\n')
    expect(msgs).toMatch(/ghost-1/)
    expect(msgs).toMatch(/phase/)
    expect(msgs).toMatch(/tags/)
    expect(msgs).toMatch(/nope/)
    expect(msgs).toMatch(new RegExp(IDS.invoice))
  })

  it('a null sharing event gives a reason-coded result, not an exception', async () => {
    const { zip, manifest } = await makeBundle()
    const bad = { ...manifest, sharing: { ...manifest.sharing, events: [null] } }
    const r = await verifyBundle(edit(zip, (f) => f.set('manifest.json', enc.encode(canonicalize(bad)))), OPTIONS)
    expect(r.integrity).toBe('failed')
    expect(r.checks.some((c) => c.id === 'manifest' && c.status === 'fail')).toBe(true)
  })
})

describe('audit finding: deleted hash-chain items', () => {
  it('a bundle whose chain contains a deleted item verifies, says so, and lists no file for it', async () => {
    const { zip, manifest } = await makeBundle({ tombstoneBefore: true })
    expect(manifest.hashChain.rows.map((r) => [r.seq, r.removed ?? false])).toEqual([[1, true], [2, false]])
    const r = await verifyBundle(zip, OPTIONS)
    expect(codes(r)).toEqual([])
    expect(r.integrity).toBe('verified_demonstration')
    expect(r.checks.find((c) => c.id === 'chain')?.message).toMatch(/1 entry belongs to files the tenant deleted/)
    expect(r.items).toHaveLength(manifest.evidence.length)
  })

  it('removing the tombstone (silently rewriting history) breaks the chain', async () => {
    const { manifest } = await makeBundle({ tombstoneBefore: true })
    const { verifyChain } = await import('../hash')
    expect((await verifyChain(manifest.hashChain.rows.filter((x) => !x.removed))).ok).toBe(false)
  })
})
