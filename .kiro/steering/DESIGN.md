---
inclusion: fileMatch
fileMatchPattern: "src/**/*.{tsx,css}"
---

# ClearDeposit design system: Warm Editorial Fintech + Cryptographic Ledger

The app should read like a well-set financial statement: warm paper, crisp ink, hairline rules, and figures that line up. Evidence (photos, hashes, timestamps) is presented like a notarised ledger, never like marketing.

## Tokens (defined in `src/index.css`)

| Token | Value | Tailwind | Use |
|---|---|---|---|
| Paper | `#FAFAFA` | `bg-paper` | Page canvas |
| Sheet | `#FFFFFF` | `bg-sheet`, `.surface` | Elevated cards, dialogs, the report folio |
| Ink | `#0E0E0E` | `text-ink` | Headings and primary text |
| Ink 2 / 3 | `#3F3F46` / `#52525B` | `text-ink-2`, `text-ink-3` | Body and secondary text (both pass WCAG AA on white and paper) |
| Hairline | `#E4E4E7` | `border-hairline` | Every border, 1px solid |
| Obsidian | `#18181B` | `bg-obsidian`, `Button` default | Primary buttons, the photo-inspection bezel |
| Signal | `#F04E23` | `text-signal`, `bg-signal` | Sparingly: the active step, alignment guides, focus on the photo stage. Never for status. |

Status colour is semantic and only used in pills (`ToneBadge`): emerald = stands or verified, amber = needs attention or self-reported, rose = disputed or rejected, zinc = neutral.

## Type

- **Plus Jakarta Sans** 500/600/700 for all UI text and headings. Headings are 600–700 with negative tracking (`-0.025em` on display, `-0.015em` elsewhere).
- **JetBrains Mono** 400/500 for every figure: money (`₹1,20,000`), SHA-256 digests, RFC 3161 times, EXIF dates, proof IDs. Use the `.figure` class (mono + `tabular-nums`). Never set money in the sans face.
- Small uppercase labels above figures use `.eyebrow`.

## Surfaces and motion

- No drop shadows. Elevation is a white sheet with a 1px hairline on paper. Dialogs and sheets use the same hairline.
- Radius: 8px controls, 12–16px cards, 20px the photo stage.
- Transitions are 150ms ease (the Tailwind default is set in the theme). Respect `prefers-reduced-motion`.

## Layout rules

- Mobile first. Every screen must have zero horizontal page overflow at 390×844; `npm run smoke` enforces it. Grids always declare `grid-cols-1` at the base, and flex/grid children that hold text get `min-w-0`.
- Horizontal strips (room tabs, the workspace stepper) scroll inside themselves with `.scroll-strip`.
- Photos are inspected inside the dark obsidian bezel so contrast is true; the rest of the workspace stays on paper.

## Copy contracts (do not change without updating tests)

- Provenance labels come from `src/lib/provenance.ts`; outcome labels from `src/lib/audit/labels.ts`; the landlord status from `src/lib/share.ts`.
- Exact strings that tests assert: `Unacknowledged — Notice Sent & Logged (UTC)`, `Verified SHA-256 + TSA`, `SHA-256 + TSA (simulated)`, `Retroactive / Self-Reported EXIF`, `Launch Live Move-Out Demo (Unit 4B)`, `Sign In / My Properties`, and the tagline in `src/lib/brand.ts`.
- Keep `data-testid` attributes stable; `scripts/smoke.mjs` and `src/test/*` depend on them.
