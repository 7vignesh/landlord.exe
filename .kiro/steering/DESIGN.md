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

- Provenance labels come from `src/lib/provenance.ts`; assessment labels from `src/lib/audit/v2/describe.ts`; the landlord status from `src/lib/share.ts`.
- Exact strings that tests assert: `No acknowledgement recorded. Link shared by tenant (self-logged, UTC)`, `SHA-256 + RFC 3161 token`, `SHA-256 + TSA (simulated)`, `Retroactive / Self-Reported EXIF`, `Launch Live Move-Out Demo (Unit 4B)`, `Sign In / My Properties`, the share labels in `src/lib/share.ts`, the assessment labels in `src/lib/audit/v2/describe.ts`, and the tagline in `src/lib/brand.ts`.
- Keep `data-testid` attributes stable; `scripts/smoke.mjs` and `src/test/*` depend on them.

## Dark theme

- Light, system (default) and dark, chosen with `ThemeToggle` in the header and saved under `cleardeposit-theme` in `localStorage`. "System" follows the OS live.
- `src/lib/theme.ts` owns the logic; the inline script in `index.html` applies the saved theme before first paint so dark never flashes light. Keep the two in sync.
- Use the semantic tokens (`paper`, `sheet`, `desk`, `ink`, `ink-2`, `ink-3`, `hairline`, `strong`, `signal`, `primary`, `muted`); they flip under `.dark`. Do not hard-code light zinc shades (50–300) or `text-paper` on surfaces that must flip.
- Dark values: paper `#0C0C0D`, sheet `#151517`, desk `#050506`, ink `#F4F4F5`, ink-2 `#D4D4D8`, ink-3 `#A1A1AA`, hairline `#27272A`, signal `#FF6A3D`; primary buttons invert to `#FAFAFA` on `#18181B` text.
- `obsidian` (`#18181B`) and `snow` (`#FAFAFA`) are fixed in both themes: the photo bezel, labels on photos, and the Step 04 card. Text on obsidian is always `text-snow`.
- Status colour: in dark mode the emerald, amber and rose tints (50–300) become deep washes and their text shades (700–950) become light, so pills need no `dark:` classes. Shades 400–600 are untouched; use those (with `text-white`) for solid status buttons.
- Dark is screen-only. Printing always uses the light palette.
- `npm run smoke` checks the OS-dark path on every screen and the toggle (persist, reload, print stays light).