---
inclusion: fileMatch
fileMatchPattern: "src/**/*.{tsx,css}"
---

# landlord.exe design system: Rebellious Editorial Fintech, receipt-inspired

Product name **landlord.exe** (`src/lib/brand.ts`). Tagline "Let's debug your deposit." Secondary "Evidence over excuses."
The landing page may be expressive. The signed-in workspace is calm. Landlord reports, privacy controls, deletion, security, verification warnings and financial disclosures are professional and neutral, with no humour. Money summaries look like a receipt; evidence (photos, hashes, timestamps) reads like a ledger, never like marketing.

## Tokens (defined in `src/index.css`)

| Token | Light | Dark | Use |
|---|---|---|---|
| Paper (`bg-paper`) | `#F5F4EF` | `#121211` | Page canvas |
| Sheet (`bg-sheet`, `.surface`) | `#FFFFFF` | `#1C1C1A` | Cards, dialogs, report folio |
| Desk (`bg-desk`) | `#EBE9E1` | `#0A0A09` | Behind the report sheet |
| Ink / Ink 2 / Ink 3 | `#151515` / `#3D3C38` / `#5C5A53` | `#F2F1EC` / `#D3D1C9` / `#A8A59B` | Text. Ink 3 on paper is 6.27:1 |
| Hairline (`border-hairline`) | `#DEDBD1` | `#2E2D29` | Decorative dividers only (not a control boundary) |
| Strong (`border-strong`) | `#B9B5A8` | `#45433E` | Outline buttons, dashed drop zones |
| Field (`border-field`) | `#8E8A7D` | `#77746B` | Input borders; 3.14:1 on sheet, meets the 3:1 control rule |
| Lime (`bg-lime`, `bg-signal`) | `#C5F84B` | `#C5F84B` | Brand accent and primary-action fill. Always with charcoal text (`text-on-lime`, 14.7:1) |
| Lime ink (`text-lime-ink`) | `#3F6212` | `#C5F84B` | When lime must be text on a light surface |
| Obsidian / Snow | `#151515` / `#F5F4EF` | same | Fixed in both themes: photo bezel and text on it |
| Ring (`ring-ring`) | `#151515` | `#C5F84B` | Focus ring |

- **Lime is never text on a light surface** (1.13:1) and **never a status colour**. Light-theme primary buttons are charcoal; dark-theme primary buttons are lime with charcoal text. The landing call to action is lime in both themes.
- Status colour lives in pills (`ToneBadge`) only: emerald = stands or verified, amber = needs attention or self-reported, rose = disputed, changed or failed, slate/zinc = neutral. Dark mode remaps the 50–300 tints and 700–950 text shades, so pills need no `dark:` classes.
- Shadows: only `--shadow-receipt` (the receipt slip) and `--shadow-pop` (dialogs). Everything else is a sheet with a hairline.
- Radius: 8px controls, 12–16px cards, 20px the photo stage.

## Type

- **Plus Jakarta Sans** for headings and body. Headings 600–700 with negative tracking.
- **JetBrains Mono** for every figure: money, SHA-256 digests, timestamps, EXIF dates, proof IDs, receipt labels. Use `.figure` (mono + `tabular-nums`). Never set money in the sans face.
- `.eyebrow` for small uppercase labels. The wordmark (`Wordmark` in `src/components/BrandMark.tsx`) sets `.exe` in mono on a lime chip.

## Components and patterns

- Refine existing components (`src/components/ui/*`, `Receipt`, `ReceiptLine`, `SummaryBar`, `PhotoStage`); do not add a second component library.
- `.receipt` + `.receipt-rule`: the receipt slip with a perforated bottom edge (mask) and dashed rules. Print removes the mask.
- Money is presentation only: components read `AssessmentTotals` from the engine and format with `formatMoney`/`refundText`; they never add, subtract or round.
- Photo labels ("Move-in", "Move-out", ghost opacity) go in the `PhotoStage` header above the image, and the mode buttons below it. Nothing but alignment guides is drawn on a photo.
- Errors from an action appear where the action happened (`ActionError` inside the dialog, with a retry), not only as a page banner. `mutate()` returns `{ ok: false, error }`.
- Timestamp copy: only promise an independent (RFC 3161) timestamp when `useTimestampingAvailable()` is true. The demo is always false.
- Capture actions are named "Take a new photo", "Import older photos", "Add supporting documents". The provenance classes and labels underneath are unchanged.
- Hashes and token details sit behind a "Technical details" disclosure.

## Layout rules

- Mobile first; zero horizontal overflow at 320–1920px. `npm run smoke` and the e2e suite check 390px. Grids declare `grid-cols-1` at the base; text children get `min-w-0`.
- Workspace shell: `max-w-7xl`, sidebar (property facts + vertical stepper) from `lg`; on phones the stepper is an equal-width four-tab grid using the `short` labels.
- Touch targets: buttons are at least 44×44px on coarse pointers (`pointer-coarse:` in `button.tsx`); phone-only controls use `h-11 sm:h-9`. The sticky header respects `env(safe-area-inset-top)`.
- Horizontal strips (room tabs) scroll inside themselves with `.scroll-strip`.
- Motion: 150ms transitions, `--ease-out`; `prefers-reduced-motion` disables transitions and animations globally.

## Copy contracts (do not change without updating tests)

- Provenance labels come from `src/lib/provenance.ts`; assessment labels from `src/lib/audit/v2/describe.ts`; the landlord status from `src/lib/share.ts`; brand strings from `src/lib/brand.ts`. Do not retype them.
- Exact strings that tests assert include: `No acknowledgement recorded. Link shared by tenant (self-logged, UTC)`, `SHA-256 + RFC 3161 token`, `SHA-256 + TSA (simulated)`, `SHA-256 + hash chain`, `Retroactive / Self-Reported EXIF`, `Try the live demo`, `Your landlord's maths isn't mathing.`, `Take a new photo`, `Import older photos`, `Save photo`, `No rentals yet`, `Demonstration only — not independently timestamped` and `Intact, but not anchored` (overall status, `verify-overall-status`), `Files match the supplied fingerprints` / `Changed or damaged` (file integrity), `Figures reproduced`.
- Demonstration timestamps are worded as "demonstration token time … (simulated)" via `src/lib/verify/present.ts`. Only a verified production token may say "existed by". The demo report and `verify.txt` say demo evidence is synthetic and browser-local.
- Keep `data-testid` attributes stable; `scripts/smoke.mjs`, `scripts/prod-e2e.ts`, `tests/e2e/*` and `src/test/*` depend on them.
- "Error 404: Supporting invoice not found." only where an invoice is really missing. Never call a deduction fraud. Reports say the figures are arithmetic, not legal advice.

## Preserved legacy identifiers (intentionally still "ClearDeposit")

Renaming any of these would break saved data, existing bundles, links or verification, so they stay:
`cleardeposit-theme` (localStorage key), the schemas `cleardeposit.bundle/1`, `cleardeposit.audit-input/2`, `cleardeposit.verification/1`, the `cleardeposit-bundle-*.zip` file name, the bundle `generator.name` and text inside bundles (`verify.txt`, sharing note), `/trust/cleardeposit-demonstration-root.pem`, the anchor "ClearDeposit Demonstration Authority (test only)", the proof-ID prefix `HP`, the npm package name, database identifiers, API routes and AWS resource names.

## Dark theme

- Light, system (default) and dark via `ThemeToggle`, saved under `cleardeposit-theme`. `src/lib/theme.ts` owns the logic; the inline script in `index.html` applies it before first paint. Keep them in sync.
- Use the semantic tokens; do not hard-code light zinc shades (50–300) on surfaces that must flip.
- Dark is screen-only. Printing always uses the light palette (A4, 14mm margins).
