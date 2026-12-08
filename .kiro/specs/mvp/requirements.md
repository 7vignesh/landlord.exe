# Requirements: handoverproof MVP

Working name: handoverproof. Hackathon track: #daily-life-enhancement.

## Introduction

Tenants lose security deposit money to claims for pre-existing damage, normal wear and tear, and unitemized charges. handoverproof gives a tenant a tamper-evident move-in record, a guided move-out capture that matches move-in angles, and a deterministic audit of the landlord's deductions that ends in a polite, printable settlement packet.

The audit produces arithmetic and evidence references, not legal advice. Every report states that.

## Glossary

- **Baseline**: the set of move-in photos and notes for a unit.
- **Evidence item**: one photo with its SHA-256 hash, capture time, provenance label and storage key.
- **Claim**: one landlord deduction line (description, amount, optional invoice).
- **Settlement packet**: the printable report plus the generated messages.
- **Provenance label**: `Live Capture (RFC 3161 timestamped)`, `Live Capture (hash-chain)`, or `Retroactive / Self-Reported EXIF`.

## Requirement 1: Zero-friction judge demo mode

**User story:** As a hackathon judge, I want to explore the product in one click with no sign-up, so that I can see the full flow in under a minute.

Acceptance criteria:

1. WHEN a visitor opens the landing page THEN the system SHALL show a "Try the demo" button next to "Sign in / Create account", with no login wall before it.
2. WHEN the visitor clicks "Try the demo" THEN the system SHALL open a pre-seeded workspace named "Unit 4B — Move-Out Checkout Simulation" containing a lease (2023-09-01 to 2025-09-01, 24 months, deposit 2,400.00), move-in evidence items for at least 4 rooms with known pre-existing defects, matching move-out items, and at least 5 landlord claims covering each audit outcome.
3. The demo workspace SHALL be read-only toward the server for shared data: demo edits live in browser memory and never write to another user's rows.
4. WHEN a visitor leaves the demo THEN the system SHALL discard demo edits.
5. Amplify Auth (email and password) SHALL remain available for personal accounts, and a user who signs in SHALL see only their own workspaces (row level security).

## Requirement 2: Dual-mode move-in baseline capture

**User story:** As a tenant, I want to record the unit's condition at move-in, or reconstruct it if I already moved in, so that I have dated evidence either way.

### Tier 1: Live capture

Acceptance criteria:

1. WHEN a tenant adds a room THEN the system SHALL let them capture or pick photos for that room and add a note per photo.
2. WHEN a photo is added THEN the system SHALL compute its SHA-256 in the browser with Web Crypto before upload and store the hex digest.
3. WHEN the digest is computed THEN the system SHALL request an RFC 3161 timestamp token for it from a configured Time Stamping Authority and store the `.tsr` (base64), TSA name, and reported time in PostgreSQL.
4. IF the TSA request fails or times out THEN the system SHALL append the item to a per-workspace hash chain (`chain_hash = SHA-256(previous_chain_hash || item_sha256 || captured_at_utc)`), label it `Live Capture (hash-chain)`, and queue a retry for the RFC 3161 token.
5. The system SHALL provide a verify action that recomputes the file hash, checks it against the stored digest, and verifies the stored `.tsr` message imprint matches that digest.

### Tier 2: "I already moved in" retroactive mode

Acceptance criteria:

1. WHEN a tenant chooses "I already moved in" THEN the system SHALL accept bulk selection of existing photos (camera roll exports, WhatsApp images).
2. For each photo the system SHALL read EXIF `DateTimeOriginal` (and `OffsetTimeOriginal` when present) in the browser.
3. The system SHALL label every such item `Retroactive / Self-Reported EXIF` and SHALL NOT present it as independently timestamped.
4. IF a photo has no EXIF date THEN the system SHALL flag it "No capture date" and require the tenant to enter a self-reported date, labelled as such.
5. IF EXIF date is after lease start, or in the future THEN the system SHALL flag the item as inconsistent.
6. WhatsApp strips EXIF; the import screen SHALL say so before the tenant selects files.

## Requirement 3: Hero moment 1, ghost-overlay move-out capture and diff

**User story:** As a tenant, I want to line up my move-out photo exactly with the move-in photo, so that the comparison is fair and obvious.

Acceptance criteria:

1. WHEN a tenant starts move-out capture for a room THEN the system SHALL list that room's baseline photos and let them pick one as the target.
2. WHILE capturing (camera) or previewing an uploaded photo THEN the system SHALL render the move-in photo as a translucent overlay with an opacity slider (0 to 100 percent, default 40).
3. Overlay SHALL support a toggle between overlay and side-by-side, and SHALL work with file upload when no camera is available.
4. WHEN a move-out photo is saved THEN the system SHALL hash it (SHA-256), timestamp it as in Requirement 2, and link it to the baseline photo.
5. The room view SHALL include an interactive before/after comparison slider (drag and keyboard operable) for each linked pair.

## Requirement 4: Hero moment 2, deterministic deposit audit and settlement packet

**User story:** As a tenant, I want each claimed deduction checked against my evidence and the lease, so that I know which charges are fair and which to dispute.

Acceptance criteria:

1. The audit engine SHALL be a pure TypeScript module with no network, clock, or random access; the same input SHALL always give the same output.
2. For each claim the engine SHALL return one outcome: `approved`, `approved_reduced`, `disputed_preexisting`, `disputed_wear_and_tear`, or `disputed_unitemized`, plus the allowed amount, the disputed amount, and a list of reasons that cite evidence item ids or lease terms.
3. Pre-existing defects: IF a claim is linked to a baseline item whose note or tag marks the same defect THEN the engine SHALL mark it `disputed_preexisting` and allow $0.
4. Wear and tear: the engine SHALL amortize replacement-type claims (for example paint, carpet) over a configurable useful life table; allowed amount = `cost × max(0, 1 − tenancy_months / useful_life_months)`, rounded half-up to the cent, using integer cents throughout. Tenancy months SHALL be derived from lease dates as whole calendar months. A claim MAY record the item's age at move-in, which is added to the tenancy months. An item with no value left SHALL be marked `disputed_wear_and_tear`; a partly depreciated one `approved_reduced`.
5. Itemization: IF a claim above a configurable threshold has no invoice reference, or its invoice total differs from the claim amount, THEN the engine SHALL mark it `disputed_unitemized` and exclude it from the allowed total until resolved.
6. The engine SHALL return totals (deposit, claimed, allowed, disputed, refund due) that reconcile exactly: `refund_due = deposit − allowed_total`. If allowed total exceeds the deposit, `refund_due` is negative and reported as "balance claimed beyond deposit".
7. The engine SHALL be covered by Vitest tests including every outcome, rounding edges, zero-month and over-life tenancies, and a property-style reconciliation check.
8. WHEN a claim is `disputed_unitemized` THEN the system SHALL offer a "Request Itemization" action that generates a polite message listing the missing items, with copy-to-clipboard and `mailto:` output.
9. The system SHALL generate a printable, evidence-first Settlement Report (print stylesheet, A4/Letter) that lists, per claim: the claim, the verdict, reasons, and the linked before/after photos with hashes and provenance labels, followed by totals and a neutral proposed settlement message.
10. Every report SHALL include the disclaimer that it is not legal advice and that deposit rules vary by jurisdiction.

## Requirement 5: Privacy and landlord fallback

**User story:** As a tenant, I want control over my evidence and a record of my good-faith attempts to share it, so that silence from a landlord does not leave me without a paper trail.

Acceptance criteria:

1. The system SHALL let a tenant create an expiring, revocable share link for a settlement packet. Landlords view it without an account.
2. The system SHALL record when a link is created, sent, opened, and revoked, all in UTC.
3. IF a link has not been opened within a configurable period (default 7 days) after the notice was sent THEN the status SHALL read exactly `Unacknowledged — Notice Sent & Logged (UTC)` with the UTC timestamp of the notice.
4. Evidence files SHALL be stored in S3 with SSE-S3 (AES-256) encryption, private buckets, and public access blocked. Browsers SHALL receive only short-lived signed URLs (default 5 minutes).
5. The system SHALL provide a 1-click "Purge evidence" control per workspace, after a typed confirmation, that deletes S3 objects and database rows and records a purge receipt (counts and UTC time, no content).
6. The system SHALL not use photos for any purpose other than the tenant's own packet; no third-party analytics SHALL receive evidence or hashes.
7. Evidence SHALL be removable per item as well.

## Non-functional requirements

1. All tables SHALL have grants, row level security, and policies in their migration. No `USING (true)` on private data. Demo data SHALL be served from static seed data, not a public table.
2. Money SHALL be integer cents everywhere.
3. All timestamps SHALL be stored as UTC `timestamptz`.
4. The app SHALL work on a phone browser (camera capture) and desktop.
5. Core flows SHALL be keyboard accessible, and the slider SHALL expose ARIA slider semantics.
6. `npm run build`, `tsc --noEmit`, and `vitest run` SHALL pass in CI-less local runs.
7. License: MIT.

## Out of scope for the MVP

- AI image analysis or damage detection.
- Jurisdiction-specific statutory deadlines and interest rules (only a configurable placeholder).
- Landlord accounts, payments, and e-signatures.
- Native mobile apps.
