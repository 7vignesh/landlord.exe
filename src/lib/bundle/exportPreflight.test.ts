import { describe, expect, it, vi } from 'vitest'
import { demoRepository, resetDemo } from '../repo/demoRepo'
import type { WorkspaceRepository } from '../repo/types'
import { ExportError, MAX_EXPORT_EVIDENCE_BYTES, exportBundle } from './buildBundle'
import { DEFAULT_ZIP_LIMITS } from '../verify/zip'

describe('export preflight (archive limit)', () => {
  it('stays below the verifier archive limit', () => {
    expect(MAX_EXPORT_EVIDENCE_BYTES).toBeLessThan(DEFAULT_ZIP_LIMITS.maxArchiveBytes)
  })

  it('refuses a packet larger than a verifiable bundle before downloading anything', async () => {
    resetDemo()
    const ws = { ...(await demoRepository.load()), isDemo: false }
    const big = ws.evidence.map((e) => ({ ...e, bytes: Math.ceil(MAX_EXPORT_EVIDENCE_BYTES / 2) }))
    const downloadUrls = vi.fn(async () => ({}))
    const repo = { downloadUrls } as unknown as WorkspaceRepository
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await expect(exportBundle({ ws: { ...ws, evidence: big }, repo, money: String })).rejects.toBeInstanceOf(ExportError)
    expect(downloadUrls).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})
