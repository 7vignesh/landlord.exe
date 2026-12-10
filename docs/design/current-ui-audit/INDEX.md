# ClearDeposit V2: current UI visual inventory

Captured 2026-12-10 for the landlord.exe design review. **Nothing in the product was changed.** The app is still named ClearDeposit in every screenshot.

- **162 screenshots** (7.9 MB): 66 from **production** (`https://handoverproof.amplify.app`, deployment `zpdjlonm6f`) and 96 from the **local** stack (synthetic data, throwaway accounts that were purged and deleted afterwards).
- Viewports: **desktop 1440×900** and **mobile 390×844**, device scale 1. Most are full-page captures. Dialogs are viewport captures (the dialog over the page). A few are cropped to one component (noted).
- Themes: **light** for every screen; **dark** for the primary screens (marked ◐). The theme was set through the app's own `cleardeposit-theme` setting.
- Paths: `<viewport>/<theme>/<name>.png`, e.g. `desktop/dark/verify-result-demonstration.png`. Machine-readable lists: `manifest-prod.json`, `manifest-local.json` (share tokens and property ids normalised to `:token` / `:id`).
- Re-capture: `npx tsx ./docs/design/current-ui-audit/capture.ts prod` and `... local` (local needs `aws amplifygen3 local run`).
- No passwords, tokens or session data are visible. Share-link inputs show only a truncated local URL. The signed-in header shows a synthetic `@example.com` address.
- Design-system inventory: [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md).

Variants key: **D** desktop, **M** mobile, **L** light, ◐ dark also captured. Source: **P** production, **Lo** local.

Notes under "Friction" and "Accessibility" are observations from these screenshots and the source code, not test results. No screen-reader or contrast-meter audit was run.

---

## 1. Public, marketing and navigation

### Landing page: `landing-full`, `landing-above-fold` (D M, L ◐, P)
- **Route** `/` · **Goal** understand the product and pick a path · **Primary** "Launch Live Move-Out Demo (Unit 4B)" · **Secondary** "Sign In / My Properties"; entry cards "Document my place", "Review deductions", "Check a bundle".
- **Hierarchy** eyebrow → five-line H1 → subhead that repeats the H1 almost word for word → two CTAs → a "live preview" ledger card (desktop: right column; mobile: below the CTAs). Below: "Where are you?" cards, "Evidence tiers", "Privacy & Evidence Security", footer.
- **Friction** The H1 is very long (5 lines on desktop, 6 on mobile) and the subhead restates it. The preview card's refund range wraps onto two lines ("₹94,950 – / ₹1,08,450"), as does its "Refund range" label. The page is long on mobile (≈3800 px). The privacy section is dense technical prose (SSE-S3, AES-256, IndexedDB). Two CTAs compete with three entry cards that do the same job.
- **Accessibility** Small mono text in the preview card. Coloured figures (green/amber) carry meaning alongside the labels, which is fine, but the amber ₹ figure is low-contrast on white.

### Header / navigation: `nav-header` (D M, L ◐, P; cropped to the header)
- **Route** all · **Goal** get home, sign in, change theme · **Primary** "Sign In" · **Secondary** three-way theme toggle.
- **Hierarchy** logo + wordmark left; theme segmented control and sign-in right. Signed in: "My Properties" and "Sign out" (see `properties-*`).
- **Friction** There is no other navigation and no mobile menu; Verify is reachable only from the landing page. On mobile, signed in, "My Properties" and "Sign out" collapse to unlabeled icons.
- **Accessibility** Icon-only controls rely on `aria-label`s (present in code). The theme toggle icons are small (≈28 px targets).

### Sign in: `signin`, `signin-after-protected-route-redirect` (D M, L, P)
- **Route** `/signin`, `/signin?next=…` · **Goal** reach my properties · **Primary** "Sign in" · **Secondary** "Create account" tab, "try the demo" link.
- **Hierarchy** H1, one-line explanation, segmented tab, card with fields, full-width button.
- **Friction** The redirect screen gives no hint why you landed there (no "Sign in to see your properties"). Nothing here mentions a password reset.

### Sign up: `signup` (D M, L ◐, Lo)
- **Route** `/signin` (Create account tab) · **Primary** "Create account" · **Secondary** Sign in tab.
- **Friction** The password rule ("At least 10 characters") appears only as helper text. There is no show-password toggle.

### Sign-in error: `error-signin-wrong-password` (D M, L ◐, Lo)
- **Route** `/signin` · Inline rose "That email and password do not match." under the fields.
- **Accessibility** The error has `role="alert"`, but it is not tied to the inputs with `aria-describedby`.

---

## 2. Properties dashboard

### Empty dashboard: `properties-empty` (D M, L ◐, Lo)
- **Route** `/properties` · **Goal** start the first property · **Primary** "Review deductions" (filled) · **Secondary** "Moving in" (outline), "Or look at the demo first".
- **Hierarchy** H1, "Signed in as …", two header buttons, dashed empty-state card "Nothing here yet".
- **Friction** Dispute is the visually primary action while Protect is secondary; the empty-state card has no buttons of its own (it repeats the choice in text).

### Loading: `loading-properties` (D M, L ◐, Lo)
- Spinner + "Loading…" text only; no skeleton. The page header is already usable while loading.

### Populated dashboard: `properties-populated` (D M, L ◐, Lo)
- **Route** `/properties` · **Goal** reopen a property · **Primary** the property cards · **Secondary** new Protect / Dispute.
- **Hierarchy** one card per property: name, mode pill ("Protect"/"Dispute"), dates and deposit in mono.
- **Friction** No status (for example "2 charges waiting for invoices"), no "last updated", and only half the width is used on desktop.

---

## 3. Protect workflow (moving in)

### New property: `start-protect-new-property`, `error-start-protect-validation` (D M, L ◐, Lo)
- **Route** `/start/protect` · **Goal** create a property · **Primary** "Start documenting" · **Secondary** "Back".
- **Hierarchy** eyebrow PROTECT, H1, explanation, single card form (place, move-in, lease end, deposit).
- **Friction** Placeholders ("Flat 12, Green Park", "120000") look like pre-filled values. Validation shows one rose message above the button ("Give the place a name you will recognise…"), not next to the field it concerns. On desktop the "Lease end or expected move-out" label wraps to two lines, which misaligns the two date inputs.

### Move-in, empty: `protect-baseline-empty` (D M, L ◐, Lo)
- **Route** `/property/:id/baseline` · **Goal** add the first photos · **Primary** "Live capture (Tier 1)" · **Secondary** "I already moved in (Tier 2)", room tabs, "Add a fixture photo to <room>", "Add document".
- **Hierarchy** workspace header (name, deposit, tenancy, sealed count), stepper, two tier cards (Tier 1 solid, Tier 2 dashed amber), room tabs, photo grid, Documents.
- **Friction** The Tier 1 card promises "an RFC 3161 timestamp from an independent time authority", but production has none configured, so every live capture falls back to the hash chain (see the result capture). Two capture entry points (tier cards and per-room tiles) do similar things.

### Live capture dialog: `protect-live-capture-dialog` (D M, L ◐, Lo)
- **Goal** take or upload a photo and describe it · **Primary** "Hash, timestamp and save" · **Secondary** cancel, fixture and damage fields.

### Capture result: `protect-live-capture-result-hash-chain` (D M, L ◐, Lo)
- **Goal** confirm it was saved · **Primary** "Done" · **Secondary** "Add another".
- **Hierarchy** "Sealed and saved", the full 64-character SHA-256, capture time, badge, then a warning box "Saved with the hash-chain fallback".
- **Friction** The dialog's intro still says "an independent time authority stamps the hash" directly above the box saying none was reached. The full hash dominates the success state.

### Retroactive import: `protect-retroactive-import-dialog` (D M, L ◐, Lo)
- **Goal** import existing photos with their EXIF dates · **Primary** import · **Secondary** "Choose photos", per-file remove, manual date for files without EXIF, room, "What is shown", damage.
- **Hierarchy** amber warning explaining the Tier 2 label, then one card per file with its pill ("Retroactive / Self-Reported EXIF" or "… date"), EXIF time and fields.
- **Friction** Fields repeat for every file, so a batch of photos becomes a long form; the field placeholders ("Kitchen sink", "grout-stain") read like values.

### Move-in, populated: `protect-baseline-populated` (D M, L ◐, Lo)
- Evidence cards with a proof-ID chip on the photo, provenance pill, captured time, defect tags, and a collapsed "Proof details".

### Evidence card detail: `demo-evidence-card-proof-details` (D M, L, P; cropped to the card)
- Expanded "Proof details": proof ID, SHA-256, time proof.
- **Accessibility** The proof-ID chip is about 11 px mono text on obsidian over the photo.

### Tier 2 example: `demo-baseline-bathroom-tier2` (D M, L, P)
- Amber "Retroactive / Self-Reported EXIF" pill and card, kept visually distinct from Tier 1 as the project rules require.

### Documents (Protect, on the Move-in page): `evidence-documents-empty-protect-movein`, `evidence-document-upload-dialog`, `evidence-documents-with-private-document` (D M, L, Lo)
- **Goal** add the agreement, receipts and invoices · **Primary** "Add document" → "Save document" · **Secondary** document type, optional date and note, "Include", "Download", delete.
- **Friction** In Protect mode, documents sit at the bottom of the Move-in page, while in Dispute mode they have their own "Evidence" step. The file input is the browser's native "Choose File". Rows show "No date given · 1 KB · SHA-256 …" in mono, which is dense.

### Upload error: `error-document-upload-server-error` (D M, L, Lo; the server error was simulated by intercepting the request)
- **Friction / gap** 1.5 s after the failure the dialog still showed a disabled "Save document" and **no visible error message** in the captured viewport. Either the message is out of view or it appears later; a reviewer should confirm.

---

## 4. Move-out, comparison, ghost overlay (production demo)

### Move-out list: `demo-moveout` (D M, L, P) · empty variant `protect-moveout-before-capture` (D M, L, Lo)
- **Route** `/property/:id/move-out` · **Goal** retake each move-in photo from the same angle · **Primary** "Compare" (or capture) per fixture · **Secondary** "Retake", room tabs; "4 / 4 matched" progress.

### Before/after slider: `demo-compare-before-after-slider` · Ghost overlay inspection: `demo-compare-ghost-overlay` · Side by side: `demo-compare-side-by-side` (D M, L, P)
- **Goal** judge whether damage is new · **Primary** mode switch (Ghost Overlay / Side-by-Side / Before/After Slider) inside the obsidian stage · **Secondary** opacity slider, condition note, "Save note".
- **Hierarchy** the dark stage dominates; the metadata panels below carry hash-chain/TSA pills and collapsed technical details.
- **Friction** The overlay caption "Move-in ghost at 40%" collides with the photo's own "MOVE-OUT" caption (visible overlap on desktop). The disabled "Save note" button is very faint.

### Ghost capture dialog: `demo-ghost-capture-dialog` (D M, L, P; viewport)
- **Goal** line the camera up with the old photo · **Primary** "Use this photo" (disabled until a photo exists) · **Secondary** "Open camera", "Upload photo", Overlay / Side by side, opacity slider.
- **Friction** The instruction text inside the stage is centred over the faint ghost image, so it competes with it. On mobile the dialog fills the screen and "Use this photo" sits at the bottom.

---

## 5. Dispute workflow (no move-in record)

### New dispute: `start-dispute-new-dispute` (D M, L ◐, Lo)
- **Route** `/start/dispute` · **Primary** "Start reviewing" · **Secondary** "Back", optional move-in date.
- **Hierarchy** clear: eyebrow DISPUTE, H1 "Review deductions from your deposit", reassurance "You do not need move-in photos to start", one card.

### Dispute deductions: `dispute-audit-no-baseline-pending-invoice` (D M, L ◐, Lo)
- **Route** `/property/:id/audit` (stepper: Deductions → Evidence → Report & share) · one charge waiting for an invoice, shown as a refund range.

---

## 6. Deductions, financial audit, missing evidence

### Empty deductions: `audit-empty` (D M, L ◐, Lo)
- **Primary** "Add claim" · ledger strip at ₹0 claimed.

### Deduction entry: `audit-deduction-entry-dialog` (D M, L ◐, Lo; viewport)
- Fields: what, type of work, amount, room, damage cited, invoice number, invoice total, item age. **Primary** "Add claim and audit".
- **Friction** Many optional fields in one dialog; their effect on the result is not shown until saving.

### Populated deductions: `audit-populated-refund-range-and-statuses` (Lo), `demo-audit-deductions` (P) (D M, L ◐)
- **Goal** see which charges hold up · **Primary** "Add claim" · **Secondary** "Request itemization (n)", per-card "Request itemization", "Edit", "Delete", "How this was worked out", "Open the report", purge.
- **Hierarchy** sticky summary strip (deposit / claimed / supported now / refund range) → per-charge cards: category eyebrow, title, landlord's words, status pill, one-line verdict, three-figure strip, amber "MISSING FOR THIS CHARGE" panel, photo pair → dark "Next" band → Privacy & retention card.
- **Friction** The demo has six long cards (page ≈3400 px on desktop). Each card's status appears three ways (left colour rule, pill, figure strip). Card headers use "NOT SUPPORTED" and "WAITING" in different columns, so the figure strip changes meaning between cards. On mobile the stepper is cut off mid-word ("Deducti") with no visible scroll cue. "Purge All Property Evidence" sits at the bottom of the money page.
- **Accessibility** 10–11 px uppercase eyebrows inside the figure strips; colour-coded left rules (meaning is also given in text).

### Calculation breakdown: `demo-claim-card-breakdown` (D M, L, P; cropped to the first card)
- "How this was worked out" expanded: mono step list (claimed, age adjustment, waiting for documents).

### Missing invoice / itemization request: `demo-missing-invoice-itemization-dialog` (D M, L, P; viewport)
- **Goal** ask the landlord for itemized invoices · **Primary** "Copy message" · **Secondary** WhatsApp, Email, "Email preview" tab.

---

## 7. Settlement, report, sharing

### Report: `demo-report-settlement` (P), `report-settlement-signed-in` (Lo) (D M, L ◐)
- **Route** `/property/:id/report` · **Goal** a printable settlement report and a message to send · **Primary** "Print or save as PDF" · **Secondary** "Copy message", "Back to deductions", sharing record, bundle download.
- **Hierarchy** top: sharing record and evidence-bundle panel; below: an A4 report folio (summary table, what the evidence shows, line-by-line assessments with photo pairs and full hashes, refund calculation, assumptions, proposed message, signature line).
- **Friction** Very long (≈6500 px in the demo at desktop). Full hashes and proof IDs repeat for every photo. The report is the main artefact, but it sits below two management panels.
- **Accessibility** Mono paragraphs at small size inside the line items; on mobile the two-column summary table wraps labels onto 2–3 lines ("Not supported by the evidence or stated assumptions").

### Export and share panel: `demo-report-export-and-share-panel` (P), `dispute-report-export-unanchored` (Lo) (D M, L; cropped)
- **Primary** "Download bundle" / "Download sample bundle" · after export, the result names the bundle "Not anchored" (local) or demonstration-signed (demo).

### Share-link management: `share-link-management-created`, `share-link-revoke-confirm` (D M, L, Lo)
- **Goal** give the landlord a read-only link and log that it was sent · **Primary** "Copy link" · **Secondary** "I shared this link", "Revoke" → "Confirm revoke".
- **Friction** The link field is narrow and truncates the URL almost immediately. The status pill "Link created. Not yet shared" is small and amber.

### Landlord-facing report: `landlord-shared-report`, `landlord-shared-report-acknowledged` (D M, L, Lo)
- **Route** `/share/:token` (no account) · **Goal** review the tenant's packet and acknowledge it · **Primary** "Acknowledge viewing this packet" · **Secondary** "About this tool", "Sign In".
- **Hierarchy** a "Shared by the tenant… Read-only" notice, the sharing record, a black acknowledge button, the packet SHA-256, then the full report.
- **Friction** The acknowledge button comes before the content it acknowledges. The explanation of what acknowledging means is in small grey text. The packet digest is shown to a landlord who likely won't use it.

---

## 8. Verify

### Verify landing: `verify-landing` (D M, L ◐, P)
- **Route** `/verify` · **Goal** check a bundle without an account · **Primary** "Choose a file" (or drop a ZIP) · **Secondary** "genuine sample", "tampered sample" text links.
- **Hierarchy** H1, privacy reassurance, a large dashed drop zone, then an OpenSSL section.
- **Friction** The sample links are small underlined text inside the drop zone, although they are the main way judges will try the page.

### Demonstration result: `verify-result-demonstration` (D M, L ◐, P)
- Amber banner "This is a demonstration bundle…", three plain-language axis lines, three axis cards (integrity amber "Demonstration only — not independently timestamped", timestamps "Demonstration timestamps only", calculation "Figures reproduced"), item list, "All checks (13)", "What this check does not show", OpenSSL help.
- **Friction** The demonstration status is stated three times (banner, pill, card text). The integrity pill wraps to two lines on desktop. Item rows are long mono lines with two pills each. The page is ≈2400 px tall.

### Unanchored result (own export): `verify-result-unanchored-own-export` (D M, L, Lo)
- Integrity amber "Intact, but not anchored", time "No independent timestamps", calculation "Figures reproduced"; the private document is not listed.

### Tampered result: `verify-result-tampered` (D M, L ◐, P)
- Rose "Changed or damaged" and a "What did not pass" list naming the changed file.

---

## 9. Privacy and deletion

### Purge dialog: `demo-privacy-purge-dialog` (P), `privacy-purge-dialog-armed` (Lo) (D M, L; viewport)
- **Goal** delete everything for a property · **Primary** "Purge evidence" (disabled until "PURGE" is typed) · **Secondary** cancel.
- **Hierarchy** title, consequence text, counts (photo files, share events) in rose figures, typed confirmation, rose destructive button.
- **Copy mismatch (observed, not changed)** The dialog says "Claims and lease details stay". Since migration 5, purge also deletes claims and saved calculations; only the property record (name, dates, deposit) stays. The wording no longer matches the behaviour.
- **Friction** The trigger "Purge All Property Evidence" lives in a "Privacy & retention" card at the bottom of the Deductions page, a surprising place for it.

---

## 10. Errors, empty and loading states (summary)

| State | File | Source | Observation |
|---|---|---|---|
| Unknown route in production | `error-unknown-route-production-cdn-404` (D M, L) | P | The CDN's plain-text "Not Found" page: no brand, no navigation. The app has its own NotFound route, but production never reaches it for unlisted paths |
| Invalid / revoked share link | `error-share-link-invalid` (D M, L) | P | **Still showed "Loading shared packet…" 3 s after load; the error message was not captured.** It may appear later; worth checking |
| Wrong password | `error-signin-wrong-password` | Lo | Inline rose alert |
| Form validation | `error-start-protect-validation` | Lo | One inline rose message above the submit button, not attached to the field |
| Upload server error | `error-document-upload-server-error` | Lo | No visible message in the captured viewport (see §3) |
| Empty dashboard | `properties-empty` | Lo | Dashed card, text links only |
| Empty move-in / deductions / documents | `protect-baseline-empty`, `audit-empty`, `evidence-documents-empty-protect-movein` | Lo | Dashed tiles and "No documents yet" |
| Loading | `loading-properties`, plus the share loading above | Lo, P | Spinner + text; no skeletons |

---

## 11. Unit 4B demo (entry and navigation)

`demo-entry-baseline` (D M, L ◐, P), plus every `demo-*` capture above.
- **Route** `/` → "Launch Live Move-Out Demo (Unit 4B)" → `/property/demo-unit-4b/baseline` · **Goal** see the whole product without an account · **Primary** follow the stepper (Move-in → Move-out → Deductions → Report & share) · **Secondary** "Exit demo", "Restart demo data".
- **Hierarchy** amber demo banner, workspace header, stepper with check marks (all steps pre-completed), content.
- **Friction** On mobile the banner takes three lines and the stepper is clipped. Every step is already ticked, so there is no sense of a starting point.

---

## Screens not captured

| Requested | Status |
|---|---|
| Demo "Evidence" step | **Does not exist**: the demo is a Protect workspace (steps: Move-in, Move-out, Deductions, Report & share). Documents in Protect are on the Move-in page and were captured locally |
| Mobile navigation menu | **Does not exist**: there is no hamburger or drawer. The header shown in `nav-header` (mobile) is the whole mobile navigation |
| Invalid share-link error message | Only the loading state was captured (see §10) |
| Upload error message | The error text was not visible in the captured viewport (see §3) |
| Real camera capture | Not possible in headless capture; file-upload capture is shown instead |
| Email verification screens | Not applicable: email verification is off in this app's auth configuration |
| Dark variants of secondary screens | Captured in light only, as scoped (dark = primary screens) |
| Print view of the report | Not captured; the report screenshot shows the on-screen folio |
| Verify "Checking … on this device" progress state | Too fast to capture without slowing the page down |
