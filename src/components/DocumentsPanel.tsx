import { ActionError } from '@/components/ActionError'
import { useState, type FormEvent } from 'react'
import { Download, FileText, Loader2, Lock, Plus, Share2, Trash2 } from 'lucide-react'
import { ToneBadge } from '@/components/badges'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { useWorkspace } from '@/hooks/useWorkspace'
import { DOCUMENT_ACCEPT, DOCUMENT_KINDS, KIND_LABELS, type DocumentKind } from '@/lib/evidenceKinds'
import { formatDate, shortHash } from '@/lib/format'
import { LEGACY_TOKEN_NOTE, PROVENANCE_LABELS, isServerValidated } from '@/lib/provenance'
import type { EvidenceView } from '@/lib/repo'
import { UnsupportedDocumentError, readDocument, saveDocument } from '@/lib/saveCapture'

const isDocument = (e: Pick<EvidenceView, 'kind'>) => (e.kind ?? 'photo') !== 'photo'

function size(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/**
 * Rental agreement, receipts, the deduction statement, invoices and messages. Private by default: a document is
 * shared with the landlord or exported only after the tenant includes it. Files are offered as downloads and
 * never rendered inside the app.
 */
export function DocumentsPanel({ intro }: { intro?: string }) {
  const { ws, mutate, busy } = useWorkspace()
  const [adding, setAdding] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  const docs = ws.evidence.filter(isDocument).sort((a, b) => a.capturedAtUtc.localeCompare(b.capturedAtUtc))

  return (
    <section aria-labelledby="docs-heading" className="grid grid-cols-1 gap-3" data-testid="documents-panel">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="docs-heading" className="text-lg font-bold tracking-[-0.02em]">Documents</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-ink-3">{intro ?? 'Your rental agreement, deposit receipt, the landlord’s deduction statement, invoices and messages.'} Documents stay private unless you include them.</p>
        </div>
        <Button type="button" onClick={() => setAdding(true)}><Plus aria-hidden /> Add document</Button>
      </div>

      {docs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-strong bg-sheet p-5 text-sm text-ink-2">
          No documents yet. A PDF or a clear photo of each page is fine.
        </div>
      ) : (
        <ul className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-sheet">
          {docs.map((d) => (
            <li key={d.id} className="grid grid-cols-1 gap-2 p-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4" data-testid="document-row">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-hairline bg-paper text-ink-2"><FileText className="size-4" aria-hidden /></span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold break-words">{KIND_LABELS[d.kind ?? 'other_document']}{d.note ? `: ${d.note}` : ''}</p>
                  <p className="figure mt-0.5 text-xs text-ink-3">
                    {d.flags.includes('no_document_date') ? 'No date given' : `Dated ${formatDate(d.capturedAtUtc.slice(0, 10))} (reported)`} · {size(d.bytes)} · SHA-256 {shortHash(d.sha256, 10)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <ToneBadge tone="amber" className="text-[11px]">{PROVENANCE_LABELS.retro_manual}</ToneBadge>
                    {isServerValidated(d.timestamp) && <ToneBadge tone="slate" className="text-[11px]">File timestamped on upload</ToneBadge>}
                    {d.timestamp && !d.timestamp.simulated && !isServerValidated(d.timestamp) && <ToneBadge tone="amber" className="text-[11px]">{LEGACY_TOKEN_NOTE}</ToneBadge>}
                    {d.inPacket ? (
                      <ToneBadge tone="emerald" className="text-[11px]"><Share2 aria-hidden /> Included in report and share link</ToneBadge>
                    ) : (
                      <ToneBadge tone="slate" className="text-[11px]"><Lock aria-hidden /> Private</ToneBadge>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-hairline px-2.5 text-xs font-semibold text-ink-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-ink)]"
                    checked={Boolean(d.inPacket)}
                    disabled={busy}
                    onChange={(e) => void mutate((r) => r.updateEvidence(d.id, { inPacket: e.target.checked }))}
                    aria-label={`Include ${KIND_LABELS[d.kind ?? 'other_document']} in the report and share link`}
                  />
                  Include
                </label>
                {d.imageUrl && (
                  <a className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline px-2.5 text-xs font-semibold text-ink-2 hover:border-strong" href={d.imageUrl} download rel="noreferrer">
                    <Download className="size-3.5" aria-hidden /> Download
                  </a>
                )}
                {confirm === d.id ? (
                  <>
                    <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void mutate((r) => r.removeEvidence(d.id))}>Remove</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(null)}>Keep</Button>
                  </>
                ) : (
                  <Button type="button" size="icon-sm" variant="ghost" className="text-ink-3" aria-label={`Remove document: ${KIND_LABELS[d.kind ?? 'other_document']}`} onClick={() => setConfirm(d.id)}>
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding && <AddDocumentDialog onClose={() => setAdding(false)} />}
    </section>
  )
}

function AddDocumentDialog({ onClose, defaultKind = 'deduction_statement' }: { onClose: () => void; defaultKind?: DocumentKind }) {
  const { mutate, busy, clearError } = useWorkspace()
  const [file, setFile] = useState<File | null>(null)
  const [kind, setKind] = useState<DocumentKind>(defaultKind)
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (!file) return setError('Choose a file first.')
    setSaving(true)
    setError(null)
    try {
      // Checked here first so a wrong file type is explained in this dialog, not as a page error.
      const prepared = await readDocument(file, kind)
      const out = await mutate((repo) => saveDocument({ repo, file, kind, prepared, documentDate: date || undefined, note: note.trim(), nowISO: new Date().toISOString() }))
      if (out.ok) onClose()
      else {
        // Shown here, in the dialog the person is looking at, instead of behind it.
        setError(out.error)
        clearError()
      }
    } catch (err) {
      setError(err instanceof UnsupportedDocumentError ? err.message : err instanceof Error ? err.message : 'The document could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={(e) => void submit(e)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add a document</DialogTitle>
            <DialogDescription>The file is fingerprinted (SHA-256) on this device. It stays private until you include it.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="doc-kind">What is it?</Label>
            <NativeSelect id="doc-kind" value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
              {DOCUMENT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="doc-file">File (PDF or photo, up to 15 MB)</Label>
            <Input id="doc-file" type="file" accept={DOCUMENT_ACCEPT} aria-describedby="doc-file-hint" className="h-auto py-2 file:mr-3 file:h-8 file:rounded-md file:bg-muted file:px-3" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null) }} />
            <p id="doc-file-hint" className="text-xs text-ink-3">PDF, JPEG, PNG, WebP or HEIC, up to 15 MB. The file is stored exactly as it is, never compressed.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="doc-date">Date on the document (optional)</Label>
              <Input id="doc-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="doc-note">Short note (optional)</Label>
              <Input id="doc-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Painter's invoice" />
            </div>
          </div>
          <ActionError message={error} onRetry={file ? () => void submit() : undefined} />
          {saving && <p role="status" className="text-xs text-ink-3">Fingerprinting and uploading…</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || saving || !file} aria-busy={saving || undefined}>{saving && <Loader2 className="animate-spin" aria-hidden />} Save document</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
