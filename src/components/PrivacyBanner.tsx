import { Clock, HardDrive, LockKeyhole, ShieldCheck, Trash2 } from 'lucide-react'
import { ToneBadge } from '@/components/badges'
import { STORAGE_DISCLOSURE } from '@/lib/store/evidenceStore'

const ACCOUNTS = [
  { icon: LockKeyhole, title: 'Encrypted at rest', body: 'Photos go to a private S3 bucket with SSE-S3 (AES-256) encryption. Storage rejects any upload whose bytes do not match the SHA-256 sealed in your browser.' },
  { icon: Clock, title: 'Short-lived signed URLs', body: 'Photos are uploaded and shown only through signed links that expire in minutes. There are no public image links.' },
  { icon: Trash2, title: 'One-click evidence purge', body: 'Delete every photo, document, timestamp token, share link, charge and saved calculation for a property. The property name, dates and deposit stay so you can see what was purged; the receipt keeps counts and a time, never content.' },
] as const

const DEMO = [
  { icon: HardDrive, title: 'Demo photos stay on this device', body: 'In the Unit 4B demo, photos you add are kept in this browser’s IndexedDB and cleared when you leave the demo.' },
  { icon: ShieldCheck, title: 'Only the hash leaves', body: 'When a time authority is configured, only the SHA-256 digest is sent to it, never the photo. None is configured today, so nothing is sent.' },
] as const
/** Privacy & evidence security: where photos are kept for accounts (S3) and for the zero-login demo (IndexedDB). */
export function PrivacyBanner() {
  return (
    <section aria-labelledby="privacy-heading" className="surface overflow-hidden" data-testid="privacy-banner">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-hairline px-5 py-4 sm:px-6">
        <div>
          <p className="eyebrow">Disclosure</p>
          <h2 id="privacy-heading" className="mt-0.5 text-lg font-bold tracking-[-0.02em] sm:text-xl">Privacy &amp; Evidence Security</h2>
        </div>
        <p className="max-w-md text-sm text-ink-3">Exactly where your photos are, and who can open them.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2">
        <div className="border-b border-hairline px-5 py-5 sm:px-6 md:border-r md:border-b-0">
          <div className="flex items-center gap-2">
            <ToneBadge tone="emerald">Signed-in accounts</ToneBadge>
          </div>
          <ul className="mt-4 grid grid-cols-1 gap-4">
            {ACCOUNTS.map(({ icon: Icon, title, body }) => (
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
          <ToneBadge tone="slate">Unit 4B demo (no login)</ToneBadge>
          <ul className="mt-4 grid grid-cols-1 gap-4">
            {DEMO.map(({ icon: Icon, title, body }) => (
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
        <span className="font-semibold text-ink">Storage:</span> {STORAGE_DISCLOSURE}
      </p>
    </section>
  )
}
