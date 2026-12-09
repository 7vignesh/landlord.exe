import { nextChainRow, type ChainRow } from '../hash'
import { DEMO_WORKSPACE_ID, getDemoWorkspace, type DemoWorkspace } from '../demo/seed'
import { browserEvidenceStore } from '../store/evidenceStore'
import type { ShareEvent } from '../share'
import type {
  ClaimView,
  EvidenceView,
  NewEvidence,
  PurgeReceipt,
  WorkspaceRepository,
  WorkspaceView,
} from './types'

export const DEMO_STORAGE_LABEL = 'Demo data lives only in this browser: photos you add are kept in IndexedDB and cleared when you leave the demo.'

/** IndexedDB key prefix for photos added in the demo. */
export const DEMO_PREFIX = 'demo/'

function clearDemoFiles(): void {
  void browserEvidenceStore()?.deletePrefix(DEMO_PREFIX).catch(() => undefined)
}

interface DemoState {
  workspace: DemoWorkspace
  evidence: EvidenceView[]
  claims: ClaimView[]
  shareEvents: ShareEvent[]
  /** Hash-chain rows in this demo workspace, in order. */
  chainCount: number
  ready: Promise<void>
}

function fromSeed(ws: DemoWorkspace): Pick<DemoState, 'evidence' | 'claims' | 'shareEvents'> {
  return {
    evidence: ws.evidence.map((e) => ({
      id: e.id,
      roomId: e.roomId,
      phase: e.phase,
      baselineItemId: e.baselineItemId,
      sha256: e.sha256,
      bytes: e.bytes,
      mime: e.mime,
      capturedAtUtc: e.capturedAtUtc,
      provenance: e.provenance,
      exifDateTimeOriginal: e.exifDateTimeOriginal,
      flags: [...e.flags],
      tags: [...e.tags],
      note: e.note,
      timestamp: e.simulatedTimestamp
        ? { tsaName: e.simulatedTimestamp.tsaName, genTimeUtc: e.simulatedTimestamp.genTimeUtc, simulated: true }
        : undefined,
      imageUrl: e.imageUrl,
    })),
    claims: ws.claims.map((c) => ({ ...c })),
    shareEvents: ws.share.events.map((e) => ({ ...e })),
  }
}

/** Seeded Tier 1 hash-chain items get real chain hashes computed from their own data. */
async function seedChain(state: DemoState): Promise<void> {
  let tip: { seq: number; chainHash: string } | undefined
  const chained = state.evidence
    .filter((e) => e.provenance === 'live_chain')
    .sort((a, b) => Date.parse(a.capturedAtUtc) - Date.parse(b.capturedAtUtc))
  for (const item of chained) {
    const row = await nextChainRow(tip, item.sha256, item.capturedAtUtc)
    item.chain = { seq: row.seq, chainHash: row.chainHash }
    tip = item.chain
  }
  state.chainCount = chained.length
}

function newState(): DemoState {
  const workspace = getDemoWorkspace()
  const state: DemoState = { workspace, ...fromSeed(workspace), chainCount: 0, ready: Promise.resolve() }
  state.ready = seedChain(state)
  return state
}

let state: DemoState = newState()

/** Discards every demo edit and re-seeds. Called when a visitor enters or leaves the demo. */
export function resetDemo(): void {
  for (const e of state.evidence) if (e.imageUrl.startsWith('blob:')) URL.revokeObjectURL(e.imageUrl)
  clearDemoFiles()
  state = newState()
}

export const demoRepository: WorkspaceRepository = {
  kind: 'demo',

  async load(): Promise<WorkspaceView> {
    await state.ready
    const ws = state.workspace
    return structuredClone({
      id: DEMO_WORKSPACE_ID,
      isDemo: true,
      mode: 'protect',
      name: ws.name,
      addressLabel: ws.addressLabel,
      lease: ws.lease,
      config: ws.config,
      rooms: ws.rooms,
      evidence: state.evidence,
      claims: state.claims,
      share: { token: ws.share.token, events: state.shareEvents },
      disclaimer: ws.disclaimer,
      storageLabel: DEMO_STORAGE_LABEL,
    })
  },

  async chainTip() {
    await state.ready
    const tips = state.evidence.filter((e) => e.chain).map((e) => e.chain!)
    return tips.sort((a, b) => b.seq - a.seq)[0]
  },

  async addEvidence(input: NewEvidence) {
    await state.ready
    const id = crypto.randomUUID()
    // Kept in IndexedDB so the photo stays on this device; nothing is uploaded from the demo.
    await browserEvidenceStore()?.put(DEMO_PREFIX + id, input.bytes, input.mime)
    const view: EvidenceView = {
      id,
      kind: input.kind ?? 'photo',
      inPacket: input.inPacket ?? true,
      roomId: input.roomId,
      phase: input.phase,
      baselineItemId: input.baselineItemId,
      sha256: input.sha256,
      bytes: input.bytes.length,
      mime: input.mime,
      capturedAtUtc: input.capturedAtUtc,
      provenance: input.provenance,
      exifDateTimeOriginal: input.exifDateTimeOriginal,
      exifOffset: input.exifOffset,
      flags: input.flags,
      tags: input.tags,
      note: input.note,
      timestamp: input.timestamp
        ? { ...input.timestamp, simulated: false }
        : undefined,
      chain: input.chain ? { seq: input.chain.seq, chainHash: input.chain.chainHash } : undefined,
      imageUrl: URL.createObjectURL(new Blob([input.bytes as BlobPart], { type: input.mime })),
    }
    if (input.chain) state.chainCount += 1
    state.evidence.push(view)
  },

  async updateEvidence(id, patch) {
    const item = state.evidence.find((e) => e.id === id)
    if (!item) return
    if (patch.note !== undefined) item.note = patch.note
    if (patch.tags !== undefined) item.tags = patch.tags
    if (patch.inPacket !== undefined) item.inPacket = patch.inPacket
  },

  async removeEvidence(id) {
    const item = state.evidence.find((e) => e.id === id)
    if (item?.imageUrl.startsWith('blob:')) URL.revokeObjectURL(item.imageUrl)
    await browserEvidenceStore()?.delete(DEMO_PREFIX + id).catch(() => undefined)
    state.evidence = state.evidence.filter((e) => e.id !== id)
    for (const c of state.claims) {
      if (c.baselineItemId === id) c.baselineItemId = undefined
      if (c.moveOutItemId === id) c.moveOutItemId = undefined
      if (c.invoiceItemId === id) c.invoiceItemId = undefined
    }
  },

  async saveClaim(claim) {
    const i = state.claims.findIndex((c) => c.id === claim.id)
    if (i >= 0) state.claims[i] = { ...claim }
    else state.claims.push({ ...claim })
  },

  async removeClaim(id) {
    state.claims = state.claims.filter((c) => c.id !== id)
  },

  async createShareLink() {
    const token = state.workspace.share.token
    // A revoked link is replaced by a fresh history, like a new link row in the backend.
    if (state.shareEvents.some((e) => e.kind === 'revoked')) state.shareEvents = []
    if (!state.shareEvents.some((e) => e.kind === 'created')) {
      state.shareEvents.push({ kind: 'created', atUtc: new Date().toISOString() })
    }
    return { token }
  },

  async revokeShareLink() {
    if (!state.shareEvents.some((e) => e.kind === 'revoked')) state.shareEvents.push({ kind: 'revoked', atUtc: new Date().toISOString() })
  },

  async markNoticeSent() {
    state.shareEvents.push({ kind: 'notice_sent', atUtc: new Date().toISOString() })
  },

  async downloadUrls() {
    return Object.fromEntries(state.evidence.map((e) => [e.id, e.imageUrl]))
  },

  async chainRows() {
    await state.ready
    const rows: ChainRow[] = []
    for (const e of state.evidence.filter((x) => x.chain).sort((a, b) => a.chain!.seq - b.chain!.seq)) {
      rows.push(await nextChainRow(rows.at(-1), e.sha256, e.capturedAtUtc))
    }
    return rows
  },

  async saveAuditRun() {
    // The demo stores nothing.
  },

  async purge(): Promise<PurgeReceipt> {
    await state.ready
    const objectsDeleted = state.evidence.length
    const rowsDeleted = state.evidence.length + state.chainCount + state.shareEvents.length
    for (const e of state.evidence) if (e.imageUrl.startsWith('blob:')) URL.revokeObjectURL(e.imageUrl)
    await browserEvidenceStore()?.deletePrefix(DEMO_PREFIX).catch(() => 0)
    state.evidence = []
    state.shareEvents = []
    state.chainCount = 0
    for (const c of state.claims) {
      c.baselineItemId = undefined
      c.moveOutItemId = undefined
    }
    return { objectsDeleted, rowsDeleted, atUtc: new Date().toISOString() }
  },
}
