# landlord.exe redesign: screenshots and checks

Local only, synthetic demo data. Nothing here was deployed or pushed.

## Folders

| Folder | What |
|---|---|
| `stage1/` | Landing and sign-in after the brand tokens (320, 390, 1440; light and dark) |
| `stage2/` | Workspace shell, stepper, capture cards, Start form (320, 390, 768, 1440; light and dark) |
| `stage3/` | Deductions receipt, Verify, move-out inspection modes, share view, A4 print (`print-a4-report.pdf`, `print-a4-report.png`) |
| `final/` | Every main screen at 320, 360, 390, 430, 768, 1024, 1280, 1440, 1920 in light and dark, plus interaction shots (move-out slider / ghost / side-by-side, Verify demonstration and tampered results, landlord share view, invalid share link, 404) at 320, 390, 768, 1440 |
| `../current-ui-audit/` | The **before** set (162 screenshots, `mobile/` and `desktop/`, light and dark) |

File names: `<width>-<theme>-<screen>.png`.

## Before and after

| Screen | Before (`current-ui-audit/<mobile or desktop>/<theme>/`) | After (`final/`) |
|---|---|---|
| Landing | `landing-full.png` | `<w>-<theme>-landing.png` |
| Sign in | `signin.png` | `<w>-<theme>-signin.png` |
| Move-in photos (demo) | `demo-entry-baseline.png` | `<w>-<theme>-baseline.png` |
| Deductions | `demo-audit-deductions.png` | `<w>-<theme>-audit.png` |
| Report | `demo-report-settlement.png` | `<w>-<theme>-report.png` |
| Ghost overlay | `demo-compare-ghost-overlay.png` | `<w>-<theme>-moveout-ghost.png` |
| Slider / side-by-side | `demo-compare-before-after-slider.png`, `demo-compare-side-by-side.png` | `<w>-<theme>-moveout-slider.png`, `-moveout-side.png` |
| Verify | `verify-result-demonstration.png`, `verify-result-tampered.png` | `<w>-<theme>-verify-demonstration.png`, `-verify-tampered.png` |
| Landlord view | `landlord-shared-report.png` | `<w>-<theme>-share-demo.png` |
| Invalid share link | `error-share-link-invalid.png` (stuck on "Loading") | `<w>-<theme>-share-invalid.png` |
| 404 | `error-unknown-route-production-cdn-404.png` (CDN page) | `<w>-<theme>-notfound.png`, `-not-found.png` (in-app route) |

Signed-in screens (My Properties, Start, property creation, uploads, purge on real data) are exercised by the Playwright suite at 390×844 and 1280×800, which also asserts no horizontal overflow.

## Scripts (not application code)

- `shoot.ts`: route screenshots with an overflow report.
- `shoot-interactions.ts`: screenshots that need clicks, and the A4 PDF.
- `a11y.ts`: axe-core WCAG 2.0/2.1/2.2 A and AA scan of 14 screens and dialogs, light and dark, 390 and 1280. Needs `npm install --no-save axe-core@4` (not a project dependency). Result in `a11y-results.txt`.
- `keyboard.ts`: tabs through five screens at 390 and 1280 and flags any stop without a visible focus indicator. Result in `keyboard-results.txt`.
