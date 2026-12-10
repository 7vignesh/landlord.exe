import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readZip } from '../verify/zip'

const pub = join(import.meta.dirname, '..', '..', '..', 'public', 'samples')
const verifyTxt = (name: string) => {
  const entry = readZip(new Uint8Array(readFileSync(join(pub, name)))).find((e) => e.name === 'verify.txt')
  return new TextDecoder().decode(entry!.data)
}

describe('verify.txt inside the committed demonstration sample', () => {
  const text = verifyTxt('unit-4b-sample-bundle.zip')

  it('says the token times are simulated and never promises a stated existence time', () => {
    expect(text).toContain('THIS IS A DEMONSTRATION BUNDLE')
    expect(text).toContain('demonstration')
    expect(text).toMatch(/token time\. It is simulated and does not show that any file existed at that time/)
    expect(text).not.toContain('CHECK THAT THE MANIFEST EXISTED AT THE STATED TIME')
    expect(text).toContain('2. CHECK THE MANIFEST TOKEN AND THAT THE MANIFEST HAS NOT CHANGED')
  })

  it('keeps the real OpenSSL commands and the compatibility identifiers', () => {
    expect(text).toContain('openssl ts -verify -data manifest.json -in manifest.tsr -CAfile root.pem')
    expect(text).toContain('/trust/cleardeposit-demonstration-root.pem')
    expect(text).toContain('You do not need landlord.exe for any of this.')
    expect(text).not.toMatch(/ClearDeposit (site|software)|need ClearDeposit/)
  })
})
