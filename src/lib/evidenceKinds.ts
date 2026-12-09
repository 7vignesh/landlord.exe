import type { EvidenceKind } from './audit/v2/types'

/** Documents a renter typically has. Kept short on purpose: a kind, not a filing system. */
export const DOCUMENT_KINDS = ['agreement', 'receipt', 'deduction_statement', 'invoice', 'correspondence', 'inspection_report', 'other_document'] as const satisfies readonly EvidenceKind[]
export type DocumentKind = (typeof DOCUMENT_KINDS)[number]

export const KIND_LABELS: Readonly<Record<EvidenceKind, string>> = {
  photo: 'Photo',
  agreement: 'Rental agreement',
  receipt: 'Deposit or rent receipt',
  deduction_statement: 'Deduction statement from the landlord',
  invoice: 'Repair invoice or quote',
  correspondence: 'Message or email',
  inspection_report: 'Inspection report',
  other_document: 'Other document',
}

export const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024

/** Accepted for documents: PDF, or a photo or screenshot of the document. */
export const DOCUMENT_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,.pdf,.heic'

/**
 * The real type of a file from its first bytes, ignoring its name and the browser's guess. Returns undefined
 * for anything that is not one of the accepted types, so a renamed program or archive is refused.
 */
export function sniffMime(bytes: Uint8Array): 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | undefined {
  const at = (i: number, ...v: number[]) => v.every((b, k) => bytes[i + k] === b)
  const ascii = (i: number, s: string) => [...s].every((c, k) => bytes[i + k] === c.charCodeAt(0))
  if (ascii(0, '%PDF-')) return 'application/pdf'
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
  if (ascii(4, 'ftyp') && ['heic', 'heix', 'mif1', 'msf1', 'heim', 'heis'].some((brand) => ascii(8, brand))) return 'image/heic'
  return undefined
}
