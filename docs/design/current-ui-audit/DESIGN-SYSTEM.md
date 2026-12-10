# Current design system (ClearDeposit V2, as deployed)

Inventory of what exists today, taken from source (`src/index.css`, `src/components/**`, `.kiro/steering/DESIGN.md`) and the screenshots in this folder. Descriptive only; nothing here is a proposal. Usage counts are occurrences in `src/**/*.tsx`.

Stated direction (DESIGN.md): "Warm Editorial Fintech + Cryptographic Ledger": warm paper, crisp ink, hairline rules, figures that line up; evidence presented like a notarised ledger.

## Typography

| Role | Family | Weights | Where |
|---|---|---|---|
| UI text and headings | Plus Jakarta Sans (self-hosted, `@fontsource`, latin subset) | 500 (body default), 600, 700 | Everything except figures |
| Figures | JetBrains Mono (self-hosted) | 400, 500 | Money, SHA-256, UTC times, EXIF dates, proof IDs, tier labels on capture cards; `.figure` class (mono + `tabular-nums slashed-zero`, `-0.01em`) |

- Body weight is 500 with `ss01` on; headings `letter-spacing: -0.015em` (display H1 `-0.025em`).
- Size scale in use: `text-sm` 128, `text-xs` 77, `text-[11px]` 37, `text-base` 15, `text-lg` 12, `text-2xl` 10, `text-xl` 6, `text-[15px]` 6, `text-[13px]` 6, `text-[10.5px]` 4, `text-[12.5px]` 4, `text-[28px]` 2, `text-3xl` 1, `text-5xl` 1 (landing H1, `lg:text-[3.4rem]`).
- `.eyebrow`: 11px, 600, `0.06em` tracking, uppercase, ink-3. Used above figures and section titles ("PROPERTY WORKSPACE", "1 · SUMMARY").
- Observation: there are many one-off pixel sizes (11, 10.5, 12.5, 13, 15, 28 px) beside the Tailwind scale; the 10.5–11 px sizes appear on pills, photo captions and eyebrows.

## Colour tokens

Defined as CSS variables in `src/index.css`, exposed to Tailwind through `@theme inline`. Light on `:root`, dark on `.dark` (screen only; print is always light).

| Token | Light | Dark | Use |
|---|---|---|---|
| `paper` | #FAFAFA | #0C0C0D | Page canvas |
| `sheet` | #FFFFFF | #151517 | Cards, dialogs, report folio (`.surface`) |
| `desk` | #F4F4F5 | #050506 | Recessed areas behind the report |
| `ink` | #0E0E0E | #F4F4F5 | Headings, primary text |
| `ink-2` | #3F3F46 | #D4D4D8 | Body |
| `ink-3` | #52525B | #A1A1AA | Secondary text, eyebrows |
| `hairline` | #E4E4E7 | #27272A | Every 1px border |
| `strong` | #D4D4D8 | #3F3F46 | Hover border, dashed drop zones |
| `signal` | #F04E23 | #FF6A3D | Active step number, alignment guides, opacity slider fill, landing eyebrow dot. "Never for status" |
| `obsidian` / `snow` | #18181B / #FAFAFA | same | Photo-inspection bezel and text on it; fixed in both themes |
| `primary` | #18181B | #FAFAFA | Primary buttons (inverts in dark) |
| `destructive` | #BE123C | #FB7185 | Destructive variant |
| shadcn aliases | `background`, `foreground`, `card`, `popover`, `secondary`, `muted`, `accent`, `border`, `input`, `ring` (#71717A / #A1A1AA), `chart-1..5`, `sidebar-*` | | Library components |

Status colour (pills only, `ToneBadge` in `src/components/badges.tsx`): emerald = supported/verified, amber = needs attention or self-reported, rose = disputed/failed, slate (`muted` + `ink-2`) = neutral. In dark mode the emerald/amber/rose 50–300 tints are remapped to deep washes and 700–950 to light text, so pills need no `dark:` classes.

## Spacing

Tailwind 4px scale. Most used: `gap-2` 62, `gap-1.5` 55, `gap-3` 50, `mt-2` 41, `mt-0.5` 34, `gap-1` 33, `px-4` 26, `p-4` 25, `mt-1` 24, `gap-4` 23, `mt-4` 16, `px-6` 16. Page gutters `px-4 sm:px-6`. Content widths: `max-w-6xl` (app shell, 1152px) 9, `max-w-2xl` 8, `max-w-md` 7, `max-w-sm` 5, `max-w-3xl` 4 (Verify), `max-w-xl` 4. The layout is dense: most spacing is 4–12px.

## Buttons (`src/components/ui/button.tsx`, base-ui + cva)

| Variant | Look |
|---|---|
| `default` | Obsidian fill, snow text (inverts in dark), hover 85% |
| `outline` | Sheet fill, hairline border, hover `strong` border + muted fill |
| `secondary` | Muted fill |
| `ghost` | Transparent, hover muted |
| `destructive` | 10% destructive tint, destructive text (no solid red) |
| `link` | Underline on hover |

Sizes: `xs` h-6, `sm` h-8, `default` h-9, `lg` h-11; icon sizes 6/7/8/9. Radius `rounded-lg` (8px). Focus: 2px ink ring with paper offset. Pressed: `translate-y-px`. Disabled: 50% opacity. Icons 16px by default.

## Cards and surfaces

- `.surface`: sheet background, 1px hairline, `radius-xl` (14px). No shadow.
- Claim cards: surface with a coloured left rule by status, nested "MISSING FOR THIS CHARGE" amber panel, a three-column figure strip (claimed / supported / waiting or not supported), collapsible "How this was worked out", thumbnail pair.
- Evidence card: photo on top with an obsidian proof-ID chip, title, provenance pill, small definition list, collapsible "Proof details".
- Capture choice cards: Tier 1 solid, Tier 2 with a dashed amber border.
- Report folio: white sheet on `desk`, printable A4.
- Dark "Next" call-out band (obsidian) at the end of steps.

## Forms

Native-feeling inputs (`ui/input`, `ui/textarea`, `ui/native-select`), h-9/h-10, hairline border, 8px radius, labels above (`ui/label`), helper text in ink-3. Money inputs are plain numbers with the currency in the label ("Security deposit paid (₹)"). Dates use the native date picker. Validation uses native `required` plus inline `role="alert"` text in rose. File inputs are native ("Choose File").

## Radii

`--radius` 0.5rem (8px); derived `sm` 4.8, `md` 6.4, `lg` 8, `xl` 11.2, `2xl` 14.4, `3xl` 17.6, `4xl` 20.8 px. Usage: `rounded-lg` 38, `rounded-xl` 34, `rounded-md` 19, `rounded-full` 11 (pills, step dots), `rounded-2xl` 6, `rounded-[20px]` 2 (photo stage).

## Shadows

Deliberately none ("No drop shadows. Elevation is a white sheet with a 1px hairline"). Only 4 occurrences in the codebase (`shadow`, `shadow-md` in library defaults, `shadow-none`).

## Iconography

lucide-react, 54 distinct icons, mostly 16px (`size-4`) and 14px (`size-3.5`), stroke style. Examples: ShieldCheck (brand and Tier 1), History (Tier 2), Link2 (hash chain), Scale (dispute), Camera, Layers (ghost), Columns2, SlidersHorizontal, FileArchive, Terminal, Trash2, Lock, Sun/Monitor/Moon (theme), Loader2 (spinner, 18 uses). Brand mark: shield in an obsidian rounded square (`BrandMark.tsx`).

## Navigation

- `SiteHeader`: logo + wordmark left; right: three-way theme toggle (light / system / dark icon segmented control), "Sign In" or "My Properties" + "Sign out". On mobile the text labels collapse to icons. No hamburger menu; there is no other global navigation.
- Property workspace (`PropertyLayout`, `WorkspaceStepper`): numbered stepper, Protect = Move-in, Move-out, Deductions, Report & share; Dispute = Deductions, Evidence, Report & share. Active step: signal-coloured number in a bordered pill; done steps: check mark. On mobile it is a horizontal `.scroll-strip` with the scrollbar hidden.
- Room tabs (`ui/tabs`) inside Move-in and Move-out, also horizontally scrollable.
- Demo banner (amber strip) with "Exit demo".
- Landing: three entry cards ("Where are you?": Protect, Dispute, Verify).

## Responsive breakpoints

Tailwind defaults: `sm` 640 (112 uses), `md` 768 (22), `lg` 1024 (16); no `xl`/`2xl`. Mobile-first; every grid declares `grid-cols-1` at base. Zero horizontal overflow at 390×844 is enforced by `npm run smoke`.

## Motion

Default transition 150ms ease (theme setting). Used for colours (18), transform (4, accordion chevrons), opacity (4). `animate-spin` on loaders (18), `animate-in/out` on dialogs (tw-animate-css). `prefers-reduced-motion` disables all transitions and animations. No page transitions, no skeleton loaders.

## Reusable components

UI primitives (`src/components/ui`, shadcn on base-ui): alert, alert-dialog, badge, button, card, dialog, input, label, native-select, select, separator, sheet, slider, tabs, textarea.

Product components (`src/components`): SiteHeader, ThemeToggle, BrandMark, PropertyLayout, WorkspaceStepper, SummaryBar (sticky deposit/claimed/supported/refund strip), ToneBadge / ProvenanceBadge / StatusBadge (`badges.tsx`), EvidenceCard, ProofLines, PhotoStage, InspectionStage, CompareSlider, GhostCapture, LiveCaptureDialog, RetroImportDialog, DocumentsPanel, ClaimCard, ClaimDialog, ItemizationDialog, ReportView, ExportPanel, ShareStatusBar, PrivacyBanner, PrivacyCard, PurgeDialog, AuthProvider, WorkspaceProvider.

Pages (`src/pages`): Landing, SignIn, Properties, Start (protect/dispute), Baseline, MoveOut, Evidence, Audit, Report, Share, Verify; plus an in-app NotFound route.

## Copy contracts that constrain a redesign

DESIGN.md lists strings tests assert (provenance labels from `src/lib/provenance.ts`, assessment labels from `src/lib/audit/v2/describe.ts`, share labels from `src/lib/share.ts`, `Launch Live Move-Out Demo (Unit 4B)`, `Sign In / My Properties`, the tagline in `src/lib/brand.ts`) and stable `data-testid` attributes used by `scripts/smoke.mjs` and `src/test/*`. Project rule 4 requires Tier 1 and Tier 2 evidence to never look alike.
