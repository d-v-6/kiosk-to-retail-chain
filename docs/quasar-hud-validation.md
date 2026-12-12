# Quasar HUD implementation and validation

## Current icon convention

The acceptance update uses **Google Material Symbols Rounded** throughout the HUD and Quasar controls, with a single local font from `@quasar/extras`. The browser icon check now expects that loaded font and retains its glyph-size assertion. The SVG Material setup and validation results below describe the earlier implementation; they do not represent a new browser or production-build validation of Rounded.

## Scope and isolation

- Branch: `refactor/quasar-hud`.
- Starting commit: `3f8d94039cfec2bfb93e8497059425cb74cd5dca`.
- Worktree: `/Users/dmitrij/.codex/worktrees/45cb/kiosk-to-retail-chain`.
- No changes to `src/game-core/**`, `src/persistence/**`, or `src/app/game-service.ts`.
- No main checkout, old worktree, private brief, user preview, browser profile or saved game was modified.
- Tests use production `dist/spa` on `http://127.0.0.1:42861`, with `reuseExistingServer: false` and clean Playwright contexts. The dedicated Chromium binaries are in `/private/tmp/quasar-hud-browsers`.
- A separate temporary production preview on port `42862` was used only with a new clean Playwright context and then stopped. Vite's per-project preview lock prevents simultaneous preview processes; the user's server was never reused or stopped.

## Result

The only route is now one bounded game screen. The store scene dominates the available space; resources, point selection and six Quasar dialog launchers stay visible. Trading, point settings/growth, automation/simulation/order evidence, demand forecast/reset, period results, and searchable/paged journal remain available.

All operations continue through the existing `GameService.dispatch`. Draft values and filters remain owned by mounted components. Closing a dialog does not dispatch an action or clear its draft. The order and forecast calculations remain in the existing game-core functions.

The journal uses controlled `v-model:pagination`, `rowsNumber` and `@request`. `queryJournal` supplies exactly one page of ten rows and totals over the complete filtered result. Quasar does not slice these rows again. Keyboard tests exercise both forward and backward navigation and filter-driven reset to page one.

Deferred pagination focus recovery applies only when the disabled initiating button actually lost focus; it does not override a player's subsequent move to another control. The focus helper verifies the focused DOM element and its painted indicator together. A regression test runs four keyboard cycles between the two pages; the complete keyboard/HUD subset passed three repetitions, 24/24.

## Standard components and utilities

`QLayout`, `QHeader`, `QToolbar`, `QToolbarTitle`, `QPageContainer`, `QPage`, `QCard`, `QCardSection`, `QDialog`, `QBtn`, `QForm`, `QInput`, `QSelect`, `QTable`, `QTd`, `QList`, `QItem`, `QItemSection`, `QBadge`, `QBanner`, `QSpinner`, `QSeparator`, `v-close-popup`, `useQuasar`/Screen, palette, typography, flex/grid and spacing utilities.

The official `@quasar/extras` package supplies the SVG Material icon set; the Russian Quasar language pack labels built-in controls. No remote icon font is needed. Static badges have generic semantics; the existing polite action-status region remains the single action announcement.

Documented custom exceptions are limited to the existing state-driven store SVG, bounded HUD/scene composition, long calculation-cell wrapping, and a visually hidden live-region helper absent from the installed Quasar CSS. There is no custom dialog lifecycle, Escape handler, focus trap, button, input, select or table implementation.

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm run build` | Passed, production SPA |
| `npm test` | 148/148 passed, 24 files |
| `PLAYWRIGHT_BROWSERS_PATH=/private/tmp/quasar-hud-browsers RETAIL_TEST_PORT=42861 npm run test:browser -- --reporter=line` | 51/51 passed; original 44 plus 7 HUD tests |
| Independent installed reviewer browser subset | 13/13 passed |
| `git diff --check` | Passed |
| Diff of game-core/persistence/GameService | Empty |

The complete browser suite retains exact money/stock/profit values, period validation, journal rows and totals, independent locations, configured demand 5 and 7, historical forecast evidence, event ordering, 10,000 mixed entries, a complete 120-day snapshot, late transaction abort, storage load/read/write failures, competing tabs, delayed completion, double submission, reload, touch and real browser zoom at 200%.

## Desktop and phone evidence

| Viewport | Evidence | Verified |
| --- | --- | --- |
| 1440×900 desktop | [desktop](../screenshots/hud/desktop.png) | All six dialog launchers in viewport, scene over 30% of height, no document/body overflow |
| 390×844 phone | [phone](../screenshots/hud/phone.png) | Same layout guarantees; separate touch trading flow also passes |
| 390×568 short phone | [short phone](../screenshots/hud/phone-short.png) | Same layout guarantees; dialog drafts, internal scrolling, rejection and reload |
| 844×390 landscape/short screen | [landscape](../screenshots/hud/landscape.png) | Same layout guarantees |
| 320×568 minimum width | [minimum width](../screenshots/hud/minimum-width.png) | Same layout guarantees |

Every viewport test opens all six named modal dialogs, verifies actual DOM focus on entry, checks repeated Tab navigation cannot reach a background game control, dismisses with Escape, and asserts focus returns to the exact launcher. Standard Chromium browser-chrome Tab stops are represented by `activeElement === body`; the next Tab is verified inside the dialog. Quasar owns that behavior. Painted focus is checked in addition to actual focused-element assertions in the keyboard flow.

The long trading dialog scrolls internally on a short phone viewport while document/body dimensions and scroll coordinates remain bounded. Browser tests are Chromium-based viewport/touch checks, not a claim of testing physical phones or other browser engines.

## Visual baselines

Only the two existing trading baselines were regenerated: `trade-1440-darwin.png` and `trade-390-darwin.png`. The old long page and the new HUD were inspected. The intentional changes are a larger scene, compact resources and controls, Quasar styling, and forms/reports moved into dialogs. Both baselines are now exactly one viewport high. The same fixture and trading result remain: owner 500, point cash 500, stock 10, day 1 at 10:00. Pixel tolerance remains `maxDiffPixels: 0`; the subsequent complete run passed without `--update-snapshots`.

## Review gate

The coordinator's installed `reviewer` completed the requested Quasar-first, logic-boundary and feature-preservation review with no confirmed findings. Its independent browser subset passed 13/13. The sole frontend executor completed the implementation and standard checks. No merge, push or publication.

### SVG-only integration visual baselines

The trade screenshots were reviewed and regenerated after the SVG-only change: the previous baselines depicted the removed legacy scene. Both 1440×900 and 390×900 captures retain the same trade state and HUD, with the polished SVG kiosk replacing the old drawing. They were captured on macOS ARM with Chromium 151.0.7922.34 (Playwright browser revision 1234); the configured revision 1255 could not be downloaded because the download timed out. Visual comparisons on a different Chromium revision may differ and should be reviewed before updating these baselines again. The 320×400 layout was also inspected separately after changing the narrow, short HUD to three columns.
