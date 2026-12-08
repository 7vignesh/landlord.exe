import { Clock, HardDrive, LockKeyhole, ShieldCheck, Trash2 } from 'lucide-react'
import { ToneBadge } from '@/components/badges'
import { BROWSER_STORE_LABEL } from '@/lib/store/evidenceStore'

const PLANNED = [
  { icon: LockKeyhole, title: 'Encrypted at rest', body: 'A private S3 bucket with SSE-S3 (AES-256) encryption and every public-access path blocked.' },
  { icon: Clock, title: 'Short-lived signed URLs', body: 'Photos are shown only through signed links that expire in minutes. No permanent public image links.' },
] as const

const NOW = [
  { icon: HardDrive, title: 'Photos stay on this device', body: 'Image files are kept in this browser’s IndexedDB. The database stores only each photo’s hash and metadata.' },
  { icon: ShieldCheck, title: 'Only the hash leaves', body: 'For an RFC 3161 timestamp, just the SHA-256 digest is sent to the time authority, never the photo.' },
  { icon: Trash2, title: 'One-click evidence purge', body: 'Delete every photo, timestamp token and share link for a property. The receipt keeps counts and a time, never content.' },
] as const

/** Privacy & evidence security, split honestly into what this build does today and what is planned. */
export function PrivacyBanner() {
  return (
    <section aria-labelledby="privacy-heading" className="surface overflow-hidden" data-testid="privacy-banner">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-hairline px-5 py-4 sm:px-6">
        <div>
          <p className="eyebrow">Disclosure</p>
          <h2 id="privacy-heading" className="mt-0.5 text-lg font-bold tracking-[-0.02em] sm:text-xl">Privacy &amp; Evidence Security</h2>
        </div>
        <p className="max-w-md text-sm text-ink-3">Exactly where your photos are, today and once storage is connected.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2">
        <div className="border-b border-hairline px-5 py-5 sm:px-6 md:border-r md:border-b-0">
          <div className="flex items-center gap-2">
            <ToneBadge tone="emerald">In this build</ToneBadge>
          </div>
          <ul className="mt-4 grid grid-cols-1 gap-4">
            {NOW.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-hairline bg-paper text-ink"><Icon className="size-4" aria-hidden /></span>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold">{title}</h3>
                  <p className="mt-0.5 text-sm text-ink-3">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="px-5 py-5 sm:px-6">
          <ToneBadge tone="slate">Planned storage architecture</ToneBadge>
          <ul className="mt-4 grid grid-cols-1 gap-4">
            {PLANNED.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-hairline bg-paper text-ink-3"><Icon className="size-4" aria-hidden /></span>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold">{title}</h3>
                  <p className="mt-0.5 text-sm text-ink-3">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <p className="border-t border-hairline bg-paper px-5 py-3 text-xs text-ink-2 sm:px-6" data-testid="storage-note">
        <span className="font-semibold text-ink">This build:</span> {BROWSER_STORE_LABEL}
      </p>
    </section>
  )
}
