# Quasar-first HUD: reviewed implementation map

## Current icon convention

The acceptance update uses one icon family: **Google Material Symbols Rounded**. `quasar.config.ts` selects `material-symbols-rounded` for both extras and Quasar's icon set; explicit controls use `sym_r_` names, and the icon boot maps bare names to that same family. The installed extras package supplies the local font. This replaces the original SVG Material configuration recorded below; historical review results are unchanged.

## Baseline and documentation

- Isolated checkout: `/Users/dmitrij/.codex/worktrees/45cb/kiosk-to-retail-chain`.
- Local branch: `refactor/quasar-hud`; starting commit: `3f8d94039cfec2bfb93e8497059425cb74cd5dca`.
- The root `AGENTS.md` was absent; the implementation instructions were added before product changes. No existing instructions were removed.
- `npm ci` installed the lockfile unchanged. Installed packages: Quasar `2.36.0`, `@quasar/app-vite` `3.10.4`, Vue `3.5.47`. Implementation adds official `@quasar/extras` `2.1.0` and configures the standard SVG Material icon set (no external font request) and Russian language pack.
- Context7 resolved `/websites/quasar_dev`. Requested version `2.36.0` is not indexed; Context7 explicitly served current documentation. Dialog API was additionally checked against `node_modules/quasar/dist/api/QDialog.json` in the installed package.
- Documentation consulted: [QDialog](https://quasar.dev/vue-components/dialog), [QTable](https://quasar.dev/vue-components/table), [QInput](https://quasar.dev/vue-components/input), [QSelect](https://quasar.dev/vue-components/select), [QPage](https://quasar.dev/layout/page), [layout headers and footers](https://quasar.dev/layout/header-and-footer), [accessibility](https://quasar.dev/options/accessibility).

## Screen and ownership

The only route remains `/`. A viewport-height Quasar layout contains the header (selected point and day/time), four compact financial/stock indicators, the dominant store scene, and six HUD destinations: **Торговля**, **Настройки**, **Автозаказ**, **Прогноз**, **Итоги**, **Журнал**. Before opening the first point, its opening control and cost appear over the empty scene. No long forms or tables appear in the page.

Each destination opens a named `QDialog` using its `v-model`; standard dismissal, modal focus containment, focus return, and body-scroll prevention belong to Quasar. No custom popup, Escape handler, focus trap, or manual scroll locking. Close controls use `QBtn` and `v-close-popup`. Long content uses a bounded `QCardSection` with Quasar `scroll`; a header and close control stay available. On narrow or short viewports dialogs can maximize via Quasar responsive state. Labels and headings remain Russian.

`game-page.vue` retains the sole `GameService`, loaded state, `busy`, action dispatch, feedback, and existing core computations. Child components continue emitting existing `Action` objects. Dialogs are placed inside their owning components so the component and its draft/filter state stay mounted while its dialog closes; page-owned trade/report drafts likewise remain page-owned. No action is dispatched merely by opening or closing a dialog. The selected location remains persisted by the existing `select-location` action.

## Action/control map — coordinator review required before UI implementation

| Existing game action and control | Destination | Concrete Quasar component/utility | Preservation checks |
| --- | --- | --- | --- |
| Initial load, loading text, storage error and retry | Full-screen initial scene/HUD | `QLayout`, `QPageContainer`, `QPage`, `QSpinner`, `QBanner`, `QBtn` | Existing storage-open failure/retry test; visible error, no perpetual loading, successful retry restores saved data |
| `open`: first-point button, opening cost, empty cash | Empty-scene opening overlay | `QBtn`, `QCard`, `QCardSection`, `QBanner` | Existing trade/growth tests: owner charged once, zero point cash, success/error feedback; first keyboard control remains opening button |
| Owner balance, point cash, available/reserved money, tea stock | Compact HUD indicators | `QCard`, Quasar typography/palette/flex classes | Keep `owner`, `cash`, `available`, `reserved`, `stock` test IDs and exact values through trading, rejection, selection and reload |
| `select-location`: point selector and level names | Header HUD | `QSelect` with existing ID values and descriptor-derived labels | Growth and independent cash tests; selected location persists on reload; keyboard selection and feedback; switching refreshes relevant draft values |
| `transfer` in/out: amount, help, deposit and withdrawal | **Торговля** dialog | `QForm`, numeric `QInput`, `QBtn`, feedback `QBanner` | Transfer amount constraints, available-money protection, one write despite double click/Enter, refusal leaves totals and journal unchanged, retry and reload |
| `order`: tea quantity, arrival day, total and deficit | **Торговля** dialog | `QForm`, numeric `QInput`, `QBtn`, `QBanner` | Preserve earliest-delivery calculation, editable values and visible deficit, order reserve/arrival, boundary-day tests and insufficient-funds feedback |
| `start-trading`: start trading day | **Торговля** dialog | `QBtn`, `QBanner` | Existing trading-hours/keyboard tests: only shown before trading, enables sale at correct time, focuses sale quantity within dialog |
| `sell`: tea quantity, stock help, sell button and trading-hours refusal | **Торговля** dialog | `QForm`, numeric `QInput`, `QBtn`, `QBanner` | Preserve disabled hours, FIFO results, demand signal, insufficient-stock refusal, visible error and invalid-field focus, scene status, reload |
| `next-day`: next-day explanation and button | **Торговля** dialog | `QBtn`, `QBanner`, `QSeparator` | Delivery received in morning, day/hour exact, automatic checks/order ordering/expenses unchanged; keyboard operation remains possible |
| `open`: another point; `upgrade`: cost, eligibility reason; point count and unpaid accruals | **Настройки** dialog in `location-growth.vue` | `QBtn`, `QBanner`, `QList`/`QItem`, typography | Existing growth/descriptor tests: names, descriptions, conditions, costs from config, independent points, protected reserves, scene changes; focus stays in current dialog |
| `set-prices`: purchase/sale prices and save | **Настройки** dialog | `QForm`, numeric `QInput`, `QBtn`, `QBanner` | Existing price tests and positive integer constraints; selected-point prices retained after selection/reload; future costs use correct prices |
| `configure-auto`: time, minimum, enable/disable, saved status | **Автозаказ** dialog in `order-automation.vue` | `QForm`, `QInput type=time`, numeric `QInput`, `QBtn`, `QBadge`, `QBanner` | Existing automation/cutoff/event-order tests; disabling uses saved values even when draft fields invalid; rule and last-check behavior survive reload |
| `simulate`: number of days and customers | **Автозаказ** dialog | `QForm`, numeric `QInput`, `QBtn`, `QBanner` | Cooperative async simulation, blocked double submission, late storage abort preserves previous snapshot+journal, exact simulation totals and 120-day data |
| Order history: source, point/product, quantity, amount, arrival, status, reason/calculation | **Автозаказ** dialog | `QTable` with typed columns, wrapping detail cell and existing `orderExplanation` | Exact order rows, status, forecast evidence and historical 6/8/10 explanation; legacy fallback/manual inapplicability; persisted after future days/reset/reload |
| Current/previous/initial forecast, input days, reset note, arrival preview and proposed automatic quantity | **Прогноз** dialog in `demand-explanation.vue` | `QCardSection`, `QTable`, Quasar typography/palette | Existing demand-reset and starting-demand config tests; all preview quantities and explanations still computed by existing functions; tables preserve reset-day exclusion |
| `reset-demand`: reset forecast button and outcome | **Прогноз** dialog | `QBtn`, `QBanner` | Forecast reset preserves orders, history, reserves and saved data; three subsequent full days recompute correctly |
| Period start/end fields, validation, revenue/cost/accrual/profit, cash movement and owner opening investment | **Итоги** dialog | numeric `QInput`, `QBanner`, `QList`/`QItem`, `QSeparator`, typography | Existing period-journal test: exact totals and test IDs, invalid interval shows dashes and errors, corrected range recomputes, owner opening excluded from point cash movement |
| Product search, stock/price rows, location/kind/day filters | **Журнал** dialog in `journal-table.vue` | `QInput`, `QSelect`, `QList`/`QItem` | Existing search normalization/empty state tests; selected filter constrains products and entries, stock HUD unaffected; all existing operation kinds retained |
| Operation rows: day, location, kind, amount, money, product, stock delta, detail; total count/cash/stock; previous/next page | **Журнал** dialog | `QTable` with controlled `v-model:pagination`, `rowsNumber`/`@request` pagination over existing `queryJournal`; `QBtn` pagination slot if explicit labels needed | Preserve page size 10, descending order, full filtered totals, filter resets page, keyboard pagination, 10,000 mixed records, exact row content; no second client-side slice |
| Pending/success/error feedback and repeated live announcements | Same dialog as initiated action plus existing live region | `QBanner`, `QSpinner`; Quasar `sr-only` utility | Local pending/error/success feedback remains associated with inputs; retain one exact polite status announcement; domain errors focus relevant field, storage/conflict errors preserve initiator and committed state |
| Scene level/name/description/status, building, empty state and sale/delivery outcome | Dominant central scene | Existing SVG; Quasar typography, `QChip`/`QBadge`, palette and layout classes | Existing descriptor/scene tests and two viewport screenshots; correct point, level, latest sale/delivery, and failure status; accessible SVG name |

## Allowed custom rendering/CSS exceptions

1. **Existing store-scene SVG:** Quasar does not provide the domain-specific kiosk/store/purchaser illustration. Keep state-driven geometry and accessible name; scale the scene into the available viewport.
2. **HUD spatial composition and viewport sizing:** a small scoped CSS layer may define the scene's flex/grid area, `min-height: 0`, `100dvh` fallback and low-height breakpoints. Quasar layout/spacing/typography/color utilities cover standard styling. The exception serves the required unscrollable game composition, not button/form/dialog styling.
3. **Long evidence and table text wrapping:** specific cell wrapping/width constraints preserve readable calculation explanations inside a bounded dialog; table rendering and controls remain `QTable`.

4. **Visually hidden live-region text:** the installed Quasar CSS has no screen-reader-only utility. A minimal `.sr-only` helper keeps existing polite announcements available without adding text to the bounded scene. It implements no control or dialog behavior.

No bespoke standard-control styling or dialog lifecycle implementation is planned. Remove the old global native-control/theme rules that would override Quasar.

## Acceptance evidence and test adaptation

- Keep `src/game-core/**`, `src/persistence/**` and `src/app/game-service.ts` unchanged. The only modified source boundaries are UI components and Quasar styling/configuration if needed.
- Adapt all existing browser flows to open the corresponding HUD dialog and use Quasar select options. Preserve all numeric, persisted-data, concurrency, refusal, historical evidence, journal, touch and keyboard assertions. Restore logical target focus after successful actions when former page targets now sit in another closed dialog.
- Explicitly check Esc dismissal, focus entering/staying/returning, draft retention after dismiss/reopen, internal dialog scroll, and no document/body horizontal or vertical overflow before/after each dialog.
- Viewports: desktop `1440×900`, phone touch `390×844`, short phone `390×568`, landscape/short desktop `844×390`, minimum-width/short layout `320×568`. Keep the existing real browser zoom 200% scenario, adapted to dialogs.
- Capture intentional new start/trade screenshots for the existing visual baselines; compare old and new artifacts and record the reason (scene dominates, HUD replaces long page, dialog forms). Keep exact pixel comparison; do not broaden thresholds.
- Run `pnpm run typecheck`, `pnpm run build`, complete `pnpm test` and complete `pnpm run test:browser`, plus HUD-specific tests. Use the project commands with their default settings unless the user requests otherwise.
- After implementation, the coordinator requests the installed `reviewer` only for Quasar-first compliance, logic boundaries and feature preservation. This sole executor fixes confirmed findings and reruns the standard checks, then creates the local HUD commit. No QA Expert, merge, push or publication.

## Review gate

Status: **approved by coordinator before UI implementation**. Coverage of actions, logic boundaries and checks accepted; special implementation attention requested for QTable pagination, focus return and short-screen overflow.
