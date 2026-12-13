Independent Data Analyst review — candidate A

Evidence and scope
- No production/config/test/documentation files edited. Independent outputs live only under /tmp.
- /tmp/criteria-candidate-holdout.json: A/B/C × 10 strategies × 16 seeds1001..1016 ×30 closes, 480runs. Separate policy seeds550001+.
- /tmp/criteria-ui400.json: A, seeds2001+, 64 default +64 thoughtful +32 each mistake/early/prudent, 224runs; actual initial transfer400.
- /tmp/criteria-topup.json: B/C UI400 each3strategies×16seeds3001+; A explicit D2 transfer200 or600 ×4strategies×16seeds, 224runs. Private copied harness adds only an actual transfer action; all extra funds come from owner balance, never external injections.
- /tmp/criteria-a-tail.json: A default/thoughtful ×128 seeds4001..4128 ×30 closes, 256runs. Total independent scenario runs1184.
- Also interpreted unchanged baseline224runs and mapper A32×7×90; did not rerun these.

Metric conventions
D7 = after seven completed closes (day6); D30=day29. Empirical quantile uses sorted[floor(n*p)], clipped. OP= sales revenue minus FIFO cost of units sold minus accrued regular expenses. Cash, reserved cash, unpaid debt and stock value remain distinct. Upgrade incremental value compares matched seed thoughtful-kiosk OP and subtracts upgrade400 only after it actually occurs. Shared engine RNG means seed pairing provides reproducibility, not identical counterfactual customer draws.

Selection
A preferable to B/C for demo growth: 16seed holdout D30 med OP default/thoughtful A789.3/1291.61, B501.8/1023.71, C485.7/890.53; prudent upgrades11/16,3/16,0/16 respectively. A bad/high prices D30 OP negative16/16; random mix positive4/16. A one-mistake positive16/16 with no debt. A pricing-only OP30med1163.88 and assortment-only895.9 vs default789.3 establish both decisions matter. The random policy remains informed about mean demand and protects an expense floor; conclusions should describe randomized assortment, not every possible random shopping behavior.

Robustness at full initial funding (1000 after opening)
128 independent seeds per strategy, both default and thoughtful OP positive128/128 atD7 andD30; no debt on any day. D30 P10/median/P90: default680.6/791.5/890.7, thoughtful1119.85/1258.14/1417.31. Thoughtful wins128/128, median paired improvement471.83, minimum261.47. Zero failures128 gives one-sided95% upper failure bound about2.31% under the sampled policy/seed distribution; it does not prove all player strategies safe. Minavailable P10 default106.8/thoughtful166, so the preliminary hypothesis reserve>=one full refill+2days expenses is not met. Inventory and the actual delivery/reinvestment timeline explain survival; record this tradeoff.

Unresolved starter UI400 requirement
A initial transfer400 and no top-up is operationally unsafe: default OP30 median−899.6, positive0/64, debt64/64; thoughtful−740.28, positive0/64, debt63/64. Owner600 remains accessible, so this is cash allocation failure rather than company insolvency. B/C UI400 do not solve it (default/thoughtful/random each0/16 positive and16/16 debt). Explicit A owner top-up D2 +200 recovers thoughtful16/16 but default only8/16 positiveD30; +600 recovers default/thoughtful16/16, default13/16 positiveD7. Do not silently assume all owner money is transferred; make the funding decision understandable or verify a revised starter path. First all-funded orders cost default825/thoughtful797, plus3day kiosk expense reserve105.

Store potential vs early-upgrade cliff
A32×90 mapper evidence, independent incremental recomputation: prudent upgrades23/32 byD30, all32 byD90; median upgrade day28; true incremental recovery400 median day32/P90day35, all32 recover; no debt, final median fill97.26%. D30 incremental net median−94.52/P10−276.48 (9not yet upgraded=0), D60 +2443.32/+2144.88, D90 +5086.24/+4776.52. Early upgrade bankrupts operating cash in32/32, zero recoveries, D30 incremental net median−4744.64. This is a severe financing risk, not merely a slower ROI.

Cadence / presentation
At unchanged15real seconds per game minute, A kiosk128seeds×29warmdays per policy: median daily p50gap15s, median daily p95gap45s, P95 daily max120s. P99daily max135(default)/150(thoughtful), observed max180/165sec. Analytical queue maxwait4/4.5sec kiosk; 16seed prudent max6sec. Up to9 simultaneous presentations. Approx96.5% actual visits have no purchase, so mathematical cadence does not establish a pleasant scene. Source uses same waiting anchor,1500ms waiting phase,500ms launch spacing: browser must assess overlap and spam on actual production build. Timing model does not replace browser evidence.

SKU parameter provenance
Water5 and juice8 preserve existing game price anchors. Other costs3..25KRD form a fictional relative basket ladder; incidence and sensitivity are model assumptions informed by product role, not measured market estimates. Calibration should state this explicitly. A atpop100/default30 expects24.23928units/day, gross margin69.40206, OP34.40206 after35expenses; store flow2000 expects about74.58units/day and OP103.54 after110expenses. Product roles and analytical thresholds explain differences: water sensitivity1.8 zeroes demand at55.56%markup; bread2 at50%; coffee.6 at166.67%; tissues.5 at200%. Thoughtful markups span19..78%. Strong staple sensitivity is an intentional hypothesis; do not call it observed elasticity.

Decision
Support A over B/C subject to resolving and retesting starter cash funding, independent browser acceptance of no-purchase traffic/overlaps, and full engineering gates. There is no data basis for declaring subjective fun or unconditional acceptance yet.

Production starter-funding retest after implementation
- actual src/game-core/game-config.ts demoConfig deep-equal frozenA; hash2710809868bc18a0483b5fe68a65fe2435eadbc8411f031b8820b007d48bb7d3.
- Empty retail point cash dialog now proposes owner balance1000 as a draft; action still needs user confirmation. Existing funded points retain prior400 draft. Browser owner independently confirmed fresh owner1100→open100→owner1000/cash0; draft1000, rejected1001 without mutation, confirmed1000→owner0/cash1000.
- /tmp/criteria-production-funding.json: actual production config, seeds5001+,64default+64thoughtful+32one-mistake,30closes, initialTransfer=actualownerStart−openingCost=1000. All160runs OP positiveD7/D30, no debt on any day. D30 P10/median: default701.1/804.9; thoughtful1089.07/1269.74; one-mistake1076.23/1275.81. MinavailableP10 respectively107.8/166/114.72.
- The default400 starter blocker is closed for the revised fresh UI path. A player can still deliberately underfund a location; the prior400 results remain a valid caution about that choice. Full-funding reserve remains thin and early upgrade remains severe; neither is hidden by the draft change. Browser overlap/spam and engineering gates remain separate acceptance conditions.
- Independent scenario run total now1344; no shared production/research files changed by this analyst.
