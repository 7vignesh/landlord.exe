import { Clock, LockKeyhole, Trash2 } from 'lucide-react'
import { BROWSER_STORE_LABEL } from '@/lib/store/evidenceStore'

const ITEMS = [
  {
    icon: LockKeyhole,
    title: 'Encrypted at rest',
    body: 'Evidence is designed to live in a private S3 bucket with SSE-S3 (AES-256) encryption and all public access blocked.',
  },
  {
    icon: Clock,
    title: 'Short-lived signed URLs',
    body: 'Photos are shown only through signed links that expire in minutes. There are no public image links to leak.',
  },
  {
    icon: Trash2,
    title: 'One-click evidence purge',
    body: 'Delete every photo, timestamp token and share link for a property whenever you like. You get a receipt with counts and a time, never content.',
  },
] as const

export function PrivacyBanner() {
  return (
    <section aria-labelledby="privacy-heading" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" data-testid="privacy-banner">
      <h2 id="privacy-heading" className="text-base font-semibold text-slate-900 sm:text-lg">Privacy &amp; Evidence Security</h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-3">
        {ITEMS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-800">
              <Icon className="size-4" aria-hidden />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
              <p className="mt-0.5 text-sm text-slate-600">{body}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600" data-testid="storage-note">
        This build: {BROWSER_STORE_LABEL}
      </p>
    </section>
  )
}
