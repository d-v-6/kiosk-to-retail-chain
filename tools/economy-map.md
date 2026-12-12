# Economy research map

Research started from `cf4d2636c57b0ca4d788c2f2e2291d12c3309d55`. No production setting was changed for the initial baseline.

| Parameter / state | Actual retail behaviour | Boundary / caution |
| --- | --- | --- |
| `ownerStart`, `openingCost` | `newGame` creates owner funds; `openLocation` deducts opening from owner. New point has **zero cash and inventory**. | Transfer is an internal movement, never revenue. UI suggests transferring 400, while baseline deliberately transfers all remaining funds. Both paths need separate assessment. |
| `upgradeCost`, `transitions` | Eligibility checks available point cash, minimum completed days if configured; payment is capex. Level changes immediately. | Default is exactly kiosk → store. Current day's expenses use previous level; new expenses start next day. Current day's already scheduled visitors are not rebuilt after upgrade. |
| `products[].basePrice` | Supplier order unit cost, snapshotted into order lines; price with markup is current configured base price times markup. FIFO sales COGS uses saved lot prices. | Existing lots/orders retain their saved acquisition prices. Water=5 and juice=8 remain candidate anchors. |
| `products[].demand`, `priceSensitivity` | Each actual visit independently rolls each configured product row, including empty stock: `clamp(demand*(1-sensitivity*markup/100),0,1)`. | There is no single basket-choice roll or spending cap. Adding catalog rows can multiply basket demand unless incidence is normalised. Empty stock produces unfulfilled demand, never fake sales. |
| `maxUnitsPerProduct` | On a successful SKU roll, desired units are uniform integers 1..max; default 1. | It changes mean basket and consumption of the shared random sequence. Candidates retain 1. |
| `currentMarkup`, `futureMarkup` | Edits change future value; opening copies future to current. | Same-day price/cash/history remains unchanged. Candidates retain this rule. |
| `customersPerDay[level]` | At opening, `round(base * popularity/100 * uniform(1-variation,1+variation))` actual visits are scheduled. | Ordinary retail does **not** use `storeCustomerMultiplier`. Uniform random placement is on integer minutes start+1 through end−1. |
| `visitorVariation` | One daily random multiplicative count perturbation per point. | Purchase and expense draws share the saved LCG with visitor scheduling. Same starting seed is paired but not full common random numbers between differing strategies. |
| `popularity` | Closing adjusts toward `clamp(100+(referenceMarkup-demandWeightedMeanMarkup)*influence,min,max)` by adjustmentRate. | Includes every configured product row even when stock is empty. Stockouts and conversion do not themselves affect popularity. |
| `time.dayRealSecondsPerHour` | Standard clock uses 900 seconds per game hour, or 15 seconds per game minute. 09–18 retail day lasts 8,100 seconds (135 real minutes). | Candidates keep the clock unchanged. Default10/20 visits cannot provide a lively scene at this speed. |
| `scenePresentation.customerStartIntervalMs` | Actual committed completed visits enter presentation queue with starts spaced by 500ms; each ordinary animation lasts 4,500ms. | It cannot create demand, change visit timing, debit stock, or make sales. Many same-minute visits can overlap visually; analytical queue estimates need browser confirmation. |
| `cutoffHour`, `minimumDeliveryDays` | Orders on/before cutoff arrive current day+minimum; later orders add one more day. Reservation protects their full snapshotted total immediately. | Cutoff equality is accepted. Candidates retain 18:00 cutoff and minimum1. First new-game stock arrives day1, leaving day0 empty. |
| `arrivalHour` | Used by legacy `next-day`/day-step target. | Retail actual receipt happens at `retail.time.startMinute` in `advanceMinutes`. Candidate opening and legacy arrival remain aligned at 09:00. |
| `reserved`, `cash` | Order creation reserves without spending. Delivery deducts reserve and cash and adds lots atomically. | Available=cash−reserved. Planned orders are not inventory or COGS; do not subtract reservations twice in net worth. |
| `expenses`, `levels[].expenses` | Closing accrues level rules; unpaid debts remain and are paid oldest-first when available cash suffices. Expense period is relative to level start. | Accrued expense belongs in operating profit even if unpaid. Expenses never force negative cash. |
| `startingDemand`, `purchasePrice`, `salePrice` | Legacy tea forecast, orders and manual tea sales; tea may remain in migrated saves. | Fresh retail has no tea lots/history/orders; real retail visits do not invent tea demand. Retail SKU forecast does not use `startingDemand`. |
| `tradeStart`, `tradeEnd` | Legacy fallback. | Retail uses minute boundaries instead. |
| `storeCustomerMultiplier`, level `customerMultiplier` | Legacy / controlled simulation (`simulate` action) customer counts. | Ordinary retail uses customersPerDay directly. Research uses ordinary `advanceMinutes`, never controlled `simulate`. |
| `random` callback | Legacy expense path / direct close. | Ordinary retail closing explicitly supplies saved `randomValue(state)`; config `random` cannot replace its LCG. |
| `timeScaleStepMinutes`, `dayPhase` | UI time controls / lighting phases. | No direct retail-economic effect. Not tuned. |

## Forecast / save contracts

`initialProductForecast` = configured base visitors for level × current product purchase probability; it currently omits actual popularity and expected units>1. Candidates leave maxUnits1. After three eligible completed days, forecast uses the mean sold+unfulfilled of those days, including zero days. Forecast reset and order evidence snapshot rules remain intact. Setting new prices/flow does not rewrite existing forecast or order evidence.

Existing saves keep cash, reservations, lots, orders, markups, popularity, event cursor and RNG. On the next action, `initializeProducts` adds missing catalog rows with empty stock and initial markup; existing IDs are preserved. Existing completed visits are not replayed by scene selection/reload. Candidate IDs retain water and juice, so no old product is removed.

## Reproducible research

The checked-in `economy-research-summary.json` retains both frozen configurations. Extract its `baseline.config` into a temporary JSON file to replay the original balance; extract `selected.config` for candidate A. Using `-` after implementation instead uses the **current** production demo, which is now candidate A.

`node --import ./tools/register-typescript.mjs tools/economy-baseline.ts /tmp/original-baseline-config.json /tmp/economy-baseline.json 32 90`

Initial baseline: 32 seeds ×7 policies ×90 days. `day=0` is the first completed closing; elapsed completed days=`day+1`. The daily0 empty-inventory expense is retained in total profit and beginner runway. For each day, research asserts exact ledger identity:

`owner + cash + FIFO inventory cost − unpaid accrued costs − initial capital = operating profit − opening capex − upgrade capex`.

Operating profit is sales revenue−FIFO COGS−**accrued** expenses. Money calculations use production arithmetic. Run data records cash, reservations, debt, inventory cost, visit outcomes, requested/sold/lost units, baskets, per-SKU results and real-time minute gaps including opening/closing edges. Gaps use unique arrival minutes; simultaneous arrivals are separately counted. Presentation queue estimates use actual scheduled visit minutes, standard clock rate, configured500ms starts, and the production4500ms lifecycle. Queue estimates do not establish visual readability or subjective enjoyment.

`thoughtful` jointly chooses static product markups to maximise the expected first30-day gross margin including popularity drift and replenishes proportionally to expected SKU demand. `default` uses30% and equal SKU quantities; the combined effect is intentional. `markup-only` and `assortment-only` isolate these effects. `random-buying` is a fixed random assortment with sensible daily reorder timing and a three-day expense floor, rather than a claim about all random human behaviour. Its policy RNG is independent from engine RNG. `one-mistake` ties an extra25% of initial available funds in the slowest-demand third on the first purchase, then follows thoughtful ordering. `early-upgrade` upgrades before the first purchase; `prudent-upgrade` waits at least7 days and retains funds for three current-level refills plus three store-expense days. All policy actions and exact order lines are recorded.

`paybackDay` is first recovery of capex invested **at that time**. Use `totalInvestmentPaybackDay` for recovery of final total capex after the final upgrade. `postUpgradeOperatingRecoveryDay` is standalone post-upgrade OP recovery, not incremental ROI. Incremental upgrade return must compare with the matching thoughtful kiosk path and subtract upgrade capex.

Context7 documentation lookup for the research-only native Node runner was attempted; the service returned a monthly-quota error. The runner was verified against installed Node24 without new dependencies. Production bundler imports remain unchanged.
