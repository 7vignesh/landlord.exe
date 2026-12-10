/**
 * Evidence provenance. This file is the only place the labels are written out.
 *
 * Tier 1: captured live in the app. SHA-256 plus an RFC 3161 timestamp token from a
 *         Time Stamping Authority, or, when the TSA is unreachable, a labelled hash-chain fallback.
 * Tier 2: imported afterwards ("I already moved in"). The date comes from the photo's own EXIF
 *         metadata or from the tenant, so it is self-reported and never presented as independently timestamped.
 */
export const PROVENANCE_VALUES = ['live_tsa', 'live_chain', 'retro_exif', 'retro_manual'] as const

export type Provenance = (typeof PROVENANCE_VALUES)[number]
export type EvidenceTier = 1 | 2

export const PROVENANCE_LABELS: Readonly<Record<Provenance, string>> = {
  live_tsa: 'Live Capture (RFC 3161 timestamped)',
  live_chain: 'Live Capture (hash-chain)',
  retro_exif: 'Retroactive / Self-Reported EXIF',
  retro_manual: 'Retroactive / Self-Reported date',
}

export const PROVENANCE_TIER: Readonly<Record<Provenance, EvidenceTier>> = {
  live_tsa: 1,
  live_chain: 1,
  retro_exif: 2,
  retro_manual: 2,
}

export function tierOf(provenance: Provenance): EvidenceTier {
  return PROVENANCE_TIER[provenance]
}

export function isRetroactive(provenance: Provenance): boolean {
  return PROVENANCE_TIER[provenance] === 2
}

export function labelFor(provenance: Provenance): string {
  return PROVENANCE_LABELS[provenance]
}

/**
 * Display-only wording for a live capture whose RFC 3161 token is in front of a reader but is not independent,
 * verified evidence. The stored label, PROVENANCE_LABELS.live_tsa, is unchanged and still written into bundles;
 * these are shown instead of it so a simulated or unverified token never reads as "timestamped".
 */
export const LIVE_TSA_DISPLAY_LABELS = {
  demonstration: 'Live Capture (demonstration token, simulated time)',
  unverified: 'Live Capture (timestamp token not verified)',
  invalid: 'Live Capture (timestamp token invalid)',
} as const

/** What each label does and does not prove. Shown next to the label in the UI and reports. */
export const PROVENANCE_EXPLANATIONS: Readonly<Record<Provenance, string>> = {
  live_tsa:
    'Hashed in the browser and covered by an RFC 3161 token from an independent time authority. The token shows this exact file existed by that time. It does not show when or where the photo was taken.',
  live_chain:
    'Hashed in the browser and linked into this workspace’s hash chain. The chain proves order within this workspace, not an external time. An RFC 3161 token is requested again later.',
  retro_exif:
    'Imported after the fact. The date is read from the photo’s own EXIF metadata, which the phone wrote and anyone can edit. It is self-reported, not independently timestamped.',
  retro_manual:
    'Imported after the fact with no capture date in the file. The date was entered by the tenant and is self-reported, not independently timestamped.',
}

/** Short text for badges. A badge never says "Verified": the token is stored with the photo, and its signature is only checked when a bundle is verified. Seeded demo tokens are simulated and say so. */
export const PROVENANCE_BADGE_TEXT: Readonly<Record<Provenance, string>> = {
  live_tsa: 'SHA-256 + RFC 3161 token',
  live_chain: 'SHA-256 + hash chain',
  retro_exif: PROVENANCE_LABELS.retro_exif,
  retro_manual: PROVENANCE_LABELS.retro_manual,
}

/**
 * How far a real (non-simulated) RFC 3161 token was checked. Only 'server_validated' means this server verified it against
 * the file's bytes and the configured production roots. 'legacy_unvalidated' covers tokens recorded before that check
 * existed: kept as evidence, never presented as verified.
 */
export type TokenValidation = 'server_validated' | 'legacy_unvalidated'
export const LEGACY_TOKEN_NOTE = 'Recorded token; not validated by this server'

/** True only for a real token that this server verified. Demonstration (simulated) tokens never count. */
export function isServerValidated(t: { simulated?: boolean; validation?: TokenValidation } | undefined): boolean {
  return Boolean(t && !t.simulated && t.validation === 'server_validated')
}

export function badgeTextFor(provenance: Provenance, options: { simulated?: boolean; unvalidated?: boolean } = {}): string {
  if (provenance === 'live_tsa' && options.simulated) return 'SHA-256 + TSA (simulated)'
  if (provenance === 'live_tsa' && options.unvalidated) return 'SHA-256 + RFC 3161 token (not validated)'
  return PROVENANCE_BADGE_TEXT[provenance]
}