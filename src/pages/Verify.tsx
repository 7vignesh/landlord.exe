import { useRef, useState, type DragEvent } from 'react'
import { CheckCircle2, ChevronDown, CircleAlert, CircleHelp, FileArchive, Loader2, ShieldCheck, Terminal, XCircle } from 'lucide-react'
import { SiteHeader } from '@/components/SiteHeader'
import { ToneBadge, type BadgeTone } from '@/components/badges'
import { Button } from '@/components/ui/button'
import { RULES_REGISTRY } from '@/lib/audit/v2'
import { formatUtc } from '@/lib/format'
import { DEMONSTRATION_ANCHOR, PRODUCTION_ANCHORS, SAMPLE_BUNDLES, VERIFIER_ANCHORS } from '@/lib/trustAnchors'
import { DEMO_ROOT_URL } from '@/lib/bundle/verifyText'
import { KIND_LABELS } from '@/lib/evidenceKinds'
import { DEFAULT_ZIP_LIMITS } from '@/lib/verify/zip'
import { verifyBundle, type CheckStatus, type Integrity, type ItemResult, type Reproducibility, type TimeEvidence, type VerificationResult } from '@/lib/verify/verifyBundle'
import { cn } from '@/lib/utils'

type State = { kind: 'idle' } | { kind: 'working'; name: string } | { kind: 'done'; name: string; result: VerificationResult } | { kind: 'error'; message: string }

const INTEGRITY: Record<Integrity, { tone: BadgeTone; title: string; body: string }> = {
  verified_anchored: { tone: 'emerald', title: 'Intact and anchored', body: 'Every file matches the manifest, and the manifest itself has a valid timestamp, so the files and their list cannot have been swapped together since.' },
  verified_demonstration: { tone: 'amber', title: 'Demonstration only — not independently timestamped', body: 'The files match the manifest, so the contents are intact. The timestamp comes from a test key that is public, so anyone could have made it. It shows nothing about when this bundle was really made.' },
  verified_unanchored: { tone: 'amber', title: 'Intact, but not anchored', body: 'Every file matches the manifest, but the manifest has no timestamp that this page can check. Someone could have replaced files and manifest together.' },
  failed: { tone: 'rose', title: 'Changed or damaged', body: 'Something in the bundle does not match what was recorded when it was made. Details below.' },
  indeterminate: { tone: 'slate', title: 'Could not be checked', body: 'The bundle uses a format or feature this verifier does not accept. That is not proof of tampering. Details below.' },
}

const REPRO: Record<Reproducibility, { tone: BadgeTone; title: string; body: string }> = {
  reproduced: { tone: 'emerald', title: 'Figures reproduced', body: 'Re-running the named calculation rules over the included input gave exactly the included result, and that input matches the deposit, dates and evidence in the manifest. This shows the arithmetic is consistent, not that the tenant’s statements are true.' },
  mismatch: { tone: 'rose', title: 'Figures do not match', body: 'Either re-running the rules gives a different result than the one in the bundle, or the calculation input describes a different deposit, dates or evidence than the manifest. Details below.' },
  not_reproducible: { tone: 'slate', title: 'Not re-run', body: 'This page does not have the calculation rules the bundle names, or the input is missing.' },
}

const TIME: Record<TimeEvidence, { tone: BadgeTone; label: string }> = {
  rfc3161_verified: { tone: 'emerald', label: 'Independent timestamp verified' },
  rfc3161_demonstration: { tone: 'slate', label: 'Demonstration timestamp (test authority)' },
  rfc3161_unverifiable: { tone: 'amber', label: 'Timestamp present, could not be verified' },
  rfc3161_invalid: { tone: 'rose', label: 'Timestamp invalid' },
  hash_chain_only: { tone: 'slate', label: 'Hash chain only (no outside time)' },
  self_reported: { tone: 'amber', label: 'Self-reported date' },
  none: { tone: 'slate', label: 'No time evidence' },
}

const CHECK_ICON: Record<CheckStatus, typeof CheckCircle2> = { pass: CheckCircle2, fail: XCircle, indeterminate: CircleHelp, unsupported: CircleAlert, not_applicable: CircleHelp }
const CHECK_TEXT: Record<CheckStatus, string> = { pass: 'Pass', fail: 'Fail', indeterminate: 'Indeterminate', unsupported: 'Unsupported', not_applicable: 'Not applicable' }

/**
 * Public, no sign-in. The bundle is read and checked in this browser tab; nothing is uploaded. The only requests
 * this page makes are for its own code and, if asked, the sample bundles.
 */
export default function Verify() {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  async function check(name: string, read: () => Promise<ArrayBuffer>, size: number) {
    if (size > DEFAULT_ZIP_LIMITS.maxArchiveBytes) return setState({ kind: 'error', message: 'This file is larger than 260 MB, which this verifier does not accept.' })
    setState({ kind: 'working', name })
    try {
      const bytes = new Uint8Array(await read())
      const result = await verifyBundle(bytes, { referenceTimeUtc: new Date().toISOString(), anchors: VERIFIER_ANCHORS, rules: RULES_REGISTRY })
      setState({ kind: 'done', name, result })
    } catch {
      setState({ kind: 'error', message: 'The file could not be read. If it is a ZIP, try downloading it again.' })
    }
  }

  function onFiles(files: FileList | null) {
    const f = files?.[0]
    if (f) void check(f.name, () => f.arrayBuffer(), f.size)
  }

  async function sample(which: keyof typeof SAMPLE_BUNDLES) {
    const s = SAMPLE_BUNDLES[which]
    try {
      // Downloading the sample happens before verification starts; verification itself makes no requests.
      const res = await fetch(s.url)
      if (!res.ok) throw new Error()
      const buf = await res.arrayBuffer()
      await check(s.name, async () => buf, buf.byteLength)
    } catch {
      setState({ kind: 'error', message: 'The sample bundle could not be downloaded.' })
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    onFiles(e.dataTransfer.files)
  }

  return (
    <div className="min-h-dvh bg-paper">
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
        <p className="eyebrow">Verify</p>
        <h1 className="mt-1 text-2xl font-bold tracking-[-0.025em] sm:text-3xl">Check an evidence bundle</h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-2">
          A tenant sent you an evidence bundle, or you want to check your own. This page checks it in your browser: the file is not uploaded anywhere. You can also check it without this site, using OpenSSL.
        </p>

        <div
          className={cn('mt-6 grid place-items-center gap-3 rounded-2xl border-2 border-dashed bg-sheet px-4 py-10 text-center transition-colors duration-150', dragging ? 'border-ink' : 'border-strong')}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          data-testid="verify-dropzone"
        >
          <FileArchive className="size-8 text-ink-3" aria-hidden />
          <p className="text-sm font-semibold text-ink">Drop a bundle (.zip) here</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" onClick={() => input.current?.click()}>Choose a file</Button>
            <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" aria-label="Choose an evidence bundle" onChange={(e) => onFiles(e.target.files)} data-testid="verify-input" />
          </div>
          <p className="text-xs text-ink-3">
            No bundle? Try the{' '}
            <button type="button" className="font-semibold text-ink underline underline-offset-2" onClick={() => void sample('valid')}>genuine sample</button> or the{' '}
            <button type="button" className="font-semibold text-ink underline underline-offset-2" onClick={() => void sample('tampered')}>tampered sample</button>.
          </p>
        </div>

        <div aria-live="polite" className="mt-6">
          {state.kind === 'working' && (
            <p className="flex items-center gap-2 text-sm text-ink-3"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Checking {state.name} on this device…</p>
          )}
          {state.kind === 'error' && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{state.message}</p>}
          {state.kind === 'done' && <Result name={state.name} r={state.result} />}
        </div>

        <OpenSslHelp />
      </main>
    </div>
  )
}

function Axis({ n, area, question, tone, heading, body, testId }: { n: number; area: string; question: string; tone: BadgeTone; heading: string; body: string; testId: string }) {
  return (
    <section className="surface flex min-w-0 flex-col p-4" aria-labelledby={`axis-${n}`} data-testid={testId}>
      <p className="figure text-[11px] text-ink-3">{String(n).padStart(2, '0')} {'\u00b7'} {area}</p>
      <h3 className="mt-1 text-[15px] leading-snug font-semibold text-ink" id={`axis-${n}`}>{question}</h3>
      <ToneBadge tone={tone} className="mt-3 self-start text-[13px] whitespace-normal"><span data-testid={`${testId}-status`}>{heading}</span></ToneBadge>
      <p className="mt-2 text-sm text-ink-2">{body}</p>
    </section>
  )
}

function timeSummary(items: ItemResult[]): { tone: BadgeTone; heading: string; body: string } {
  const count = (k: TimeEvidence) => items.filter((i) => i.timeEvidence === k).length
  const verified = count('rfc3161_verified')
  const demo = count('rfc3161_demonstration')
  const invalid = count('rfc3161_invalid')
  const unverifiable = count('rfc3161_unverifiable')
  const parts = [
    verified && `${verified} independently timestamped`,
    demo && `${demo} with demonstration timestamps`,
    unverifiable && `${unverifiable} with timestamps that could not be verified`,
    invalid && `${invalid} with invalid timestamps`,
    count('hash_chain_only') && `${count('hash_chain_only')} in the tenant's hash chain only`,
    count('self_reported') && `${count('self_reported')} with self-reported dates`,
  ].filter(Boolean)
  const tone: BadgeTone = invalid ? 'rose' : verified ? 'emerald' : unverifiable ? 'amber' : 'slate'
  const heading = invalid ? 'Some timestamps are invalid' : verified ? `${verified} of ${items.length} items independently timestamped` : demo ? 'Demonstration timestamps only' : 'No independent timestamps'
  return { tone, heading, body: `${items.length} items: ${parts.join(', ') || 'no time evidence'}. A timestamp shows a file existed by that time, not when or where a photo was taken.` }
}

function Result({ name, r }: { name: string; r: VerificationResult }) {
  const integrity = INTEGRITY[r.integrity]
  const repro = REPRO[r.reproducibility]
  const time = timeSummary(r.items)
  const problems = r.checks.filter((c) => c.status === 'fail' || c.status === 'indeterminate' || c.status === 'unsupported')
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="verify-result">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="min-w-0 text-lg font-bold tracking-[-0.02em] break-all">{r.bundle?.label ?? name}</h2>
        <p className="figure text-xs text-ink-3">Checked {formatUtc(r.referenceTimeUtc)} on this device</p>
      </div>
      {r.anchor.kind === 'demonstration' && r.anchor.status === 'pass' && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This is a demonstration bundle. Its timestamps come from a test authority whose key is public, so they show how checking works but are not evidence of any real time.
        </p>
      )}
      <p className="text-sm text-ink-2" data-testid="verify-axes-plain">Three separate questions, answered separately. A good answer to one says nothing about the others.</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Axis n={1} area="Integrity" question="Do the files match the supplied fingerprints?" tone={integrity.tone} heading={integrity.title} body={r.anchor.existedByUtc ? `${integrity.body} The manifest existed by ${formatUtc(r.anchor.existedByUtc)}.` : integrity.body} testId="axis-integrity" />
        <Axis n={2} area="Time" question="Is there independently validated timestamp evidence?" {...time} testId="axis-time" />
        <Axis n={3} area="Calculation" question="Can the financial calculation be reproduced?" tone={repro.tone} heading={repro.title} body={repro.body} testId="axis-repro" />
      </div>

      {problems.length > 0 && (
        <section className="surface p-4" aria-labelledby="problems">
          <h3 id="problems" className="text-sm font-semibold">What did not pass</h3>
          <ul className="mt-2 grid gap-1.5 text-sm" data-testid="verify-problems">
            {problems.map((c, i) => {
              const Icon = CHECK_ICON[c.status]
              return (
                <li key={c.id + c.code + i} className="flex gap-2">
                  <Icon className={cn('mt-0.5 size-4 shrink-0', c.status === 'fail' ? 'text-rose-700' : 'text-amber-800')} aria-hidden />
                  <span className="min-w-0 break-words"><span className="font-semibold">{CHECK_TEXT[c.status]}:</span> {c.message}</span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section className="surface overflow-hidden" aria-labelledby="items">
        <h3 id="items" className="border-b border-hairline px-4 py-3 text-sm font-semibold">Items ({r.items.length})</h3>
        <ul className="divide-y divide-hairline">
          {r.items.map((i) => (
            <li key={i.id} className="grid grid-cols-1 gap-1.5 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid="verify-item">
              <div className="min-w-0">
                <p className="figure truncate text-xs text-ink-2">{i.path}</p>
                <p className="mt-0.5 text-xs text-ink-3">
                  {KIND_LABELS[i.kind]} · {i.tierLabel} · reported {formatUtc(i.reportedDate.value)} ({i.reportedDate.source.replace('_', ' ')})
                  {i.existedByUtc && <> · existed by {formatUtc(i.existedByUtc)}</>}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <ToneBadge tone={i.fileCheck === 'pass' ? 'emerald' : 'rose'} className="text-[11px]">{i.fileCheck === 'pass' ? 'File unchanged' : 'File changed or missing'}</ToneBadge>
                <ToneBadge tone={TIME[i.timeEvidence].tone} className="text-[11px]">{TIME[i.timeEvidence].label}</ToneBadge>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <details className="surface p-4">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 rounded text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0 [&::-webkit-details-marker]:hidden">All checks ({r.checks.length}) <ChevronDown className="size-4" aria-hidden /></summary>
        <ul className="mt-2 grid gap-1 text-xs text-ink-2">
          {r.checks.map((c, i) => <li key={c.id + c.code + i}><span className="figure">{CHECK_TEXT[c.status]}</span> · {c.message}</li>)}
        </ul>
      </details>

      <section className="rounded-xl border border-hairline bg-sheet p-4" aria-labelledby="limits">
        <h3 id="limits" className="text-sm font-semibold">What this check does not show</h3>
        <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm text-ink-2" data-testid="verify-limitations">
          {r.limitations.map((l) => <li key={l}>{l}</li>)}
        </ul>
        <p className="mt-2 text-xs text-ink-3">Trusted time-stamping roots: {PRODUCTION_ANCHORS.length === 0 ? 'none from a production authority yet; ' : ''}{DEMONSTRATION_ANCHOR.name} (demonstration only).</p>
      </section>
    </div>
  )
}

function OpenSslHelp() {
  return (
    <section className="mt-10 rounded-2xl border border-hairline bg-sheet p-4 sm:p-6" aria-labelledby="openssl">
      <p className="eyebrow flex items-center gap-1.5"><Terminal className="size-3.5" aria-hidden /> Without this website</p>
      <h2 id="openssl" className="mt-1 text-lg font-bold tracking-[-0.02em]">Check it yourself with OpenSSL</h2>
      <p className="mt-1 max-w-2xl text-sm text-ink-2">
        You do not have to trust this page. Every bundle has a verify.txt with these steps. Unzip it, get the time authority's root certificate from the authority itself (save it as root.pem), and run:
      </p>
      <pre tabIndex={0} aria-label="OpenSSL commands" className="figure mt-3 overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg bg-obsidian p-3 text-[12.5px] leading-relaxed text-snow">{`openssl ts -verify -data manifest.json -in manifest.tsr -CAfile root.pem
openssl ts -reply -in manifest.tsr -text      # shows the time
sha256sum evidence/* timestamps/* audit/*     # compare with manifest.json`}</pre>
      <p className="mt-2 text-xs text-ink-3">
        For the sample bundles, the demonstration root is at <a className="underline" href={DEMO_ROOT_URL}>{DEMO_ROOT_URL}</a>. <ShieldCheck className="inline size-3.5" aria-hidden /> OpenSSL does not check revocation in these steps either.
      </p>
    </section>
  )
}
