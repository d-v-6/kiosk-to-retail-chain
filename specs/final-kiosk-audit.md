# Финальный аудит «От ларька до торговой сети»

## Продолжение приёмки: acceptance-final2

**Актуальный результат: полный gate пройден.** Typecheck и production build — PASS; Vitest — 43 файла, 593/593; полный Playwright — 194/194; отдельный debug — 6/6; целевые zoom/keyboard/HUD — 18/18. Независимые UI/accessibility проверки прошли на четырёх размерах. Красные final3 и промежуточные прогоны ниже сохранены как история и не описывают текущее состояние.

- База продолжения: `2d9996c102dadad7f081869ef2d2ae13b8a668f0` в той же выделенной копии и ветке `audit/final-kiosk`.
- Коммит проверенной реализации продолжения: **`9c4efb9c50c13bd8a1afc4763a9f33572626dda2`**, непосредственный parent — база `2d9996c102dadad7f081869ef2d2ae13b8a668f0`. Соответствие дерева прогонам сохранено в evidence `/tmp/kiosk-acceptance-final2-before.json` / `after.json`: diff SHA-256 в обоих — `62bb2c9d0e5bd689033690427c8630983cdd304335dfcc62852bbfd911c67280`; неизменный untracked helper `tests/browser/dialog-geometry.ts` — `1629b553f914eaa8d6f5f7e9042047d0242b51c3f5a2b75caf87e60f5a46c502`.
- Проверенная и восстановленная обычная production: SHA-256 index asset `37bf348242711abb78584de122aec10d286cb387e59198977de154ca77fa542d`. Независимые UI/accessibility проверяющие подтвердили именно эту сборку.

### Изменения продолжения

В `src/components/cash-dialog.vue` касса приведена к утверждённому порядку: обычные строки **Доступно → Зарезервировано → Итого**, итог жирный и последний; используются штатные QList/QItem. Две кнопки перевода сохраняют равную ширину и высоту на узком экране, текст может переноситься. Расчёты, резерв, перевод, транзакции и сохранение не изменялись.

Имена точек — пользовательские данные. Browser helpers теперь находят кассу по её `aria-labelledby="cash-dialog-title"` и региону «Касса», отдельно проверяя accessible name выбранной точки; выбор в QSelect привязан к нужному listbox/ARIA позиции и стабильному ID, а не к захардкоженному имени «Точка 1»/«Касса». Новая проверка `tests/browser/cash-hud.test.ts`, «касса относится к выбранной точке с пользовательским именем: перевод, отказ и reload не меняют другую точку», сверяет деньги и сохранение обеих точек. Сценарии товаров, zoom и клавиатуры используют разные пользовательские имена; названия диалогов/таблиц проверяются также после switch и reload. При одинаковых именах выбор по ID не допускает неоднозначного сопоставления.

Остальные browser-правки устраняют конкретные ошибочные ожидания: ожидание завершения QDialog transition и стабильных geometry frames (`tests/browser/dialog-geometry.ts`); реальный QSelect portal/virtual lifecycle и keyboard focus; включение скрытой колонки журнала перед чтением evidence; сценарий прогноза с корректной fixture; исчезновение adder при исчерпанном каталоге и восстановление после удаления; различение amount и cashDelta; точный scope aria-live; актуальная подпись открытия; фактическое расписание фаз двух визитов; responsive rail по доступной высоте. Проверки действий, сумм, отказов, focus/reload и page overflow сохранены. Для screenshot preparation закрывается реальный popup через Escape, ожидается отсутствие transient Notify/tooltip; игра и сохранение не подменяются ради изображения.

Дмитрий подтвердил существующую дугу солнца/луны по игровому времени. В FR-003 и соответствующих UI-контракте, карте, research/quickstart обновлено только устаревшее описание «примерно над магазином»; реализация сцены не менялась. Дмитрий также явно исключил **переименование уже открытой точки** из scope: эта функция не добавлялась и не имитировалась. Проверены именование при открытии, switch, cash и reload.

### Визуальные эталоны

Anti UI Slop Reviewer `/root/visual_acceptance` индивидуально просмотрел все шесть actual PNG в `/tmp/kiosk-acceptance-visual-target-artifacts`, подтвердил конкретные изменения HUD/scene/solar относительно старых эталонов. Только после этого обновлены ровно шесть файлов: `trade-1440-darwin.png`, `trade-390-darwin.png`, `retail-hud-1440x900-darwin.png`, `retail-hud-390x844-darwin.png`, `retail-hud-320x400-darwin.png`, `retail-hud-568x320-darwin.png`. Независимый reviewer повторно просмотрел все шесть. Отдельный строгий повтор — 6/6 PASS (`/tmp/kiosk-acceptance-visual-reviewed.log`); оба screenshot assertions в `tests/browser/visual-regression.test.ts` сохранили **`maxDiffPixels: 0`**. Финальный полный прогон ниже также выполнялся без обновления эталонов.

### Финальные команды и evidence

Все команды — штатные проектные scripts без изменения host/port/workers/config. Chromium webServer использует `pnpm run serve --port 4173`, `http://127.0.0.1:4173`; пользовательские вкладки/сохранения не использовались как fixture.

| Команда | Результат | Лог |
|---|---|---|
| `pnpm run typecheck` | PASS | `/tmp/kiosk-acceptance-final2-typecheck.log` |
| `pnpm run build` | PASS, обычная SPA | `/tmp/kiosk-acceptance-final2-build.log` |
| `pnpm test` | 43 файла, 593/593 PASS | `/tmp/kiosk-acceptance-final2-vitest.log` |
| `pnpm run test:browser` | 194/194 PASS, 3.8 min; без update-snapshots | `/tmp/kiosk-acceptance-final2-playwright.log`, `/tmp/kiosk-acceptance-final2-playwright-artifacts` |
| `pnpm run build --debug` | PASS | `/tmp/kiosk-acceptance-final2-debug-build.log` |
| `RETAIL_DEBUG_BUILD=1 pnpm run test:browser tests/browser/debug-tools.test.ts` | 6/6 PASS | `/tmp/kiosk-acceptance-final2-debug.log`, `/tmp/kiosk-acceptance-final2-debug-artifacts` |
| `pnpm run build` после debug | PASS, восстановлена обычная production | `/tmp/kiosk-acceptance-final2-production-restore.log` |
| `pnpm run test:browser tests/browser/browser-zoom.test.ts tests/browser/keyboard-controls.test.ts tests/browser/hud-layout.test.ts` | 18/18 PASS, 1.3 min | `/tmp/kiosk-acceptance-final2-targeted.log` |
| `pnpm run test:browser tests/browser/visual-regression.test.ts` | 6/6 PASS, strict maxDiffPixels 0 | `/tmp/kiosk-acceptance-visual-reviewed.log` |

UI/UX и accessibility независимо подтвердили production SHA `37bf348…` на **1440×900, 390×500, 568×320, 320×400**: именованные точки, касса с правильным порядком/итогом, переводы и отказ записи с draft/alert, keyboard/видимый focus/caret, Escape/refocus, внутренние длинные диалоги, отсутствие page overflow, reload. UI evidence — `/tmp/kiosk-ui-final-results.json`. Физического телефона, системной экранной клавиатуры и настоящего screen reader не было; эмуляция не выдаётся за эти проверки.

Успешный gate относится к проверенному scope и сборке. Прежние ограничения диапазона Node, Context7 quota и P3 huge-day/performance ниже не устранялись этими UI/test исправлениями и сохраняются как остаточные риски. Реализация зафиксирована локально в `9c4efb9c50c13bd8a1afc4763a9f33572626dda2`; перед отдельной фиксацией этого отчёта Git показывал только изменение отчёта. Отчёт фиксируется отдельным последующим локальным коммитом. Push/merge не выполняются.

---

## История первого этапа аудита (final3; заменена результатом продолжения выше)

Дата: 12 декабря 2026. **Итоговый gate final3 не пройден:** типизация, production, 593 Vitest и отдельный debug прошли; полный Playwright — 142 PASS / 51 FAIL. Независимые visual/accessibility проверки final3 прошли в четырёх viewport; результаты привязаны к коммиту реализации `465f23c340e3d0d4e2dd4513b3c4267f3775ea3b`. Успешная приёмка не заявляется.

## Область и воспроизводимость

- Выделенная рабочая копия: `/Users/dmitrij/.codex/worktrees/99a1/kiosk-to-retail-chain`.
- Исходная чистая база: `92714434c2aab32784e5253cf8cba26153c68ce5`, совпадала с main при старте. Ветка: `audit/final-kiosk`.
- Итоговый коммит реализации: `465f23c340e3d0d4e2dd4513b3c4267f3775ea3b`, непосредственный parent — исходный `92714434c2aab32784e5253cf8cba26153c68ce5`. Результаты final3 относятся к этому дереву реализации; отчёт фиксируется отдельным последующим локальным коммитом.
- Основания: действующие `AGENTS.md`, `specs/001-retail-game`–`004-acceptance-refinements`, фактические исходники, независимые сообщения исполнителей и журналы команд.
- Никакие merge, push или публикация в рамках аудита не требуются. Пользовательские вкладки, профиль и сохранения не являются тестовыми данными.

Координатор проверил Git и создал ветку; чтение, проверки, исправления и отчёт делегированы. Доступны проектные роли architect-reviewer, code-reviewer, code-mapper, dependency-manager, refactoring-specialist, reviewer, game-developer, qa-expert, test-automator, ui-ux-tester, accessibility-tester, performance-engineer и anti-ui-slop-reviewer. Само наличие профиля не считается выполненной проверкой.

Фактическое окружение preflight: Node 24.21.0, pnpm 11.28.12 (соответствует packageManager), Quasar 2.36.0, Vitest 5.1.2, Playwright 1.65.2, Knip 6.55.0. `pnpm install --frozen-lockfile` завершился exit 0 после узкой эскалации; первоначальный доступ к registry завершался ENOTFOUND. Доступ к файлам/specs/AGENTS и рабочей копии позволил выполнить проверки и точечные изменения.

UI/UX, accessibility и visual проверяющие каждый запускали собственный Chromium. Первоначальные ограничения включали EPERM при listen либо `bootstrap ... MachPort permission denied`; использовались индивидуальные узкие разрешения, а не разрешение координатора вместо проверки агента. Первая практическая UI-проба открыла production SPA и создала точку, но её assertion заголовка кассы упал. Это подтверждает доступ к браузеру и игре, а не зелёный сценарий кассы.

## Подтверждённые изменения

| Проблема | Изменение | Проверка |
|---|---|---|
| Пауза теряла дробную часть уже прошедшего активного времени | `src/app/game-service.ts`: отдельное поколение учёта времени, сохранение elapsed/progress при pause/resume; отменённое до save моделирование возвращает сегменты; успешный reset очищает учёт | Восемь регрессий в `tests/persistence/pause-reset.test.ts`, включая границу commit |
| Начало окна спроса новой retail-точки использовало legacy `tradeStart` | `src/game-core/location-growth.ts`: используется `tradingHours(config).start`, общий источник расписания | Восемь регрессий `tests/game-core/demand-opening-time.test.ts` |
| Подтверждение удаления правила не показывало товар и точку | `src/components/order-automation.vue`: контекст фиксируется при открытии; заголовок согласован, контекст виден в подтверждении | Согласованные локаторы в двух dialog browser-тестах; итоговый браузерный статус ниже |
| У трёх действий compact HUD отсутствовали подсказки | Штатные QTooltip для кассы, товаров и статистики | Независимая визуальная проверка final3 PASS в четырёх viewport |
| В пустом общем заказе исчезал итог | `src/components/product-order.vue`: убран `hide-bottom` для пустого набора, сохранён штатный QTable | Итог 0 и empty→rows должны подтверждаться отдельным сценарием |
| Option открытия и quantity input расходились с presentation-контрактами | Primary-выделение option открытия, borderless quantity input (final3) | Независимые final3 visual/accessibility повторы PASS, в том числе ввод количества 2→10; общий gate красный |
| Debug timing-тест зависел от выполнения autosave и часов | Адаптация `tests/browser/debug-tools.test.ts` | Итоговый отдельный debug-прогон 6/6 PASS; промежуточный отказ сохранён в таблице |

Баланс, FIFO, прогноз, schema и существующие операции намеренно не заменялись. Массовое удаление по Knip и обновление зависимостей не выполнялись. UI-карта всех операций передана координатору до точечных правок; controls остаются Quasar. Исключения ограничены SVG-сценой, HUD-композицией, bounded scrolling таблиц/диалогов, доступным именем native table и keyboard activation строки.

## Команды и результаты

Команды выполнялись исполнителями в выделенной копии. Playwright использует Chromium и проектный webServer `pnpm run serve --port 4173`, URL `http://127.0.0.1:4173`, без подмены проекта ad hoc сервером. При отказах песочницы разрешение на конкретную команду и фактический запуск должны учитываться отдельно для каждого браузерного проверяющего.

| Этап | Команда | Фактический результат | Evidence |
|---|---|---|---|
| Исходная типизация | `pnpm run typecheck` | PASS по сообщению владельца baseline | `/tmp/kiosk-types.log` |
| Исходная production SPA | `pnpm run build` | PASS | `/tmp/kiosk-baseline-production-build.log` |
| Исходный Vitest | `pnpm test` | 42 файла, 577 PASS | `/tmp/kiosk-unit.log` |
| Исходный полный браузер | `pnpm run test:browser` | 120 PASS, 73 FAIL | `/tmp/kiosk-baseline-playwright-approved.log` |
| Финальная типизация, текущий прогон | `pnpm run typecheck` | PASS по сообщению владельца gate | `/tmp/kiosk-final-typecheck.log` |
| Финальная обычная production SPA, текущий прогон | `pnpm run build` | PASS | `/tmp/kiosk-final-production-build.log` |
| Финальный Vitest, текущий прогон | `pnpm test` | 43 файла, 593 PASS | `/tmp/kiosk-final-vitest.log` |
| Целевые HUD/save/products | `pnpm run test:browser tests/browser/hud-layout.test.ts tests/browser/cash-hud.test.ts tests/browser/closure-behavior.test.ts tests/browser/pause-reset.test.ts tests/browser/audit-behavior.test.ts tests/browser/products.test.ts` | 49 PASS, 30 FAIL; exit 1 | `/tmp/kiosk-final-targeted-playwright.log` |
| Полный браузер до обновления тестовых ожиданий по решению владельца | `pnpm run test:browser` | 123 PASS, 70 FAIL из 193; итоговый gate не пройден | `/tmp/kiosk-final-full-playwright.log`, `/tmp/kiosk-final-full-artifacts` |
| Повтор типизации после согласования ожиданий (final2) | `pnpm run typecheck` | PASS по сообщению владельца gate | `/tmp/kiosk-final2-typecheck.log` |
| Повтор обычной production SPA (final2) | `pnpm run build` | PASS | `/tmp/kiosk-final2-production-build.log` |
| Повтор Vitest (final2) | `pnpm test` | 43 файла, 593 PASS | `/tmp/kiosk-final2-vitest.log` |
| Повтор целевых HUD/save/products (final2) | Тот же список шести файлов целевого прогона выше | 55 PASS, 24 FAIL; exit 1 | `/tmp/kiosk-final2-targeted-playwright.log` |
| Повтор полного браузера после согласования ожиданий (final2) | `pnpm run test:browser` | 143 PASS, 50 FAIL из 193; exit 1 | `/tmp/kiosk-final2-full-playwright.log`, `/tmp/kiosk-final2-full-artifacts` |
| Первый debug браузер | `pnpm run build --debug`, затем debug-tools с `RETAIL_DEBUG_BUILD=1` | 5 PASS, 1 FAIL: timing assertion высокой скорости | `/tmp/kiosk-audit-debug-build.log`, `/tmp/kiosk-audit-debug-playwright.log` |
| Повтор debug после адаптации | `RETAIL_DEBUG_BUILD=1 pnpm run test:browser tests/browser/debug-tools.test.ts` | 5 PASS, 1 FAIL; сценарий высокой скорости: actual day 0, minute 540, revision 4 | `/tmp/kiosk-final-debug-playwright.log` |
| Восстановление обычной production после debug | `pnpm run build` | PASS по сообщению владельца | `/tmp/kiosk-audit-production-restore.log` |
| Итоговый debug-повтор (final2) | `pnpm run build --debug`, затем `RETAIL_DEBUG_BUILD=1 pnpm run test:browser tests/browser/debug-tools.test.ts` | 6/6 PASS; обычная production после него восстановлена | `/tmp/kiosk-final2-debug-build.log`, `/tmp/kiosk-final2-debug-playwright.log`, `/tmp/kiosk-final2-production-restore.log`, `/tmp/kiosk-final2-debug-artifacts` |
| Финальная типизация (final3) | `pnpm run typecheck` | PASS | `/tmp/kiosk-final3-typecheck.log` |
| Финальная обычная SPA (final3) | `pnpm run build` | PASS | `/tmp/kiosk-final3-production-build.log` |
| Финальный Vitest (final3) | `pnpm test` | 43 файла, 593 PASS | `/tmp/kiosk-final3-vitest.log` |
| Финальные целевые HUD/save/products (final3) | Тот же список шести файлов целевого прогона выше | 55 PASS, 24 FAIL; exit 1 | `/tmp/kiosk-final3-targeted-playwright.log` |
| Финальный полный браузер (final3) | `pnpm run test:browser` | 142 PASS, 51 FAIL из 193; exit 1 | `/tmp/kiosk-final3-full-playwright.log` |
| Финальный отдельный debug (final3) | `pnpm run build --debug`, затем `RETAIL_DEBUG_BUILD=1 pnpm run test:browser tests/browser/debug-tools.test.ts` | 6/6 PASS | `/tmp/kiosk-final3-debug-build.log`, `/tmp/kiosk-final3-debug-playwright.log` |
| Финальное восстановление production (final3) | `pnpm run build` | PASS | `/tmp/kiosk-final3-production-restore.log` |
| Knip | `pnpm run knip` | exit 1, findings рассматриваются как кандидаты; ненужные зависимости не подтверждены | Сообщение dependency-manager |

Исторический baseline имеет существенное ограничение: SPA построена из исходного `9271443`, но два тестовых локатора изменялись во время полного прогона. Поэтому 73 отказа нельзя объявить воспроизводимым чистым baseline тестового дерева или автоматически приписать исправлениям. Текущие красные результаты также не маскируются зелёной типизацией/Vitest. Визуальные эталоны не разрешено обновлять для получения зелёного gate.

Независимый разбор test-automator классифицировал 50 отказов final2 следующим образом. Это анализ evidence; он не превращает упавшие тесты в PASS и не заменяет исправление/повтор.

| Категория | Количество | Подтверждённое объяснение |
|---|---:|---|
| Устаревшие или ошибочные тестовые ожидания | 29 | 17 — прежний заголовок кассы; 2 — QSelect virtual/portal; 1 — скрытая колонка подробностей журнала; 1 — forecast fixture с нулевым потоком покупателей; 4 — ожидание adder после исчерпания каталога; 2 — смешение amount и cashDelta/sign; 1 — scope aria-live; 1 — прежняя подпись открытия с ellipsis |
| Нарушения presentation-контрактов | 4 | Две причины: option открытия не имеет требуемого primary-выделения (1); quantity input outlined вместо borderless (3, существующие O02 карт 003/004) |
| Неопределённые, требуют проверки | 17 | 5 — geometry/enter transition; 1 — responsive row/column на 320×400; 1 — visitor phase/queue; 2 — scroll chaining до wheel; 1 — малая погрешность SVG float; 1 — reduced motion с отклонением 0.167 SVG units; 6 — pixel snapshots |

Шесть визуальных несовпадений связаны с согласованным владельцем размещением HUD, но независимая приёмка всех pixel-различий не завершена. Они не объявлены исправленными и эталоны не обновлялись. Аналогично малая геометрическая разница не даёт разрешения расширять tolerance без проверки. В final2 проходят шесть HUD fits, три growth/refined-сценария и исправленный debug high-speed сценарий; это не закрывает оставшиеся 50 отказов.

**Final3 — отдельный результат:** 142 PASS / 51 FAIL; подробная разбивка 29/4/17 выше относится только к final2 и не должна механически переноситься на final3. Между прогонами refined header прошёл, keyboard-сценарий дал перемежающийся отказ, а dialog-table geometry — отказ. Это демонстрирует необходимость отдельной проверки геометрии/таймингов, а не основание объявлять их исправленными повтором. Итоговый browser gate не пройден.

Обычная production-сборка проверяет отсутствие debug API; она не покрывает debug-сценарии. После отдельной debug-фазы обязательны восстановление обычной сборки и проверка её отсутствующего `window.gameDebug`.

После debug-повтора владелец подтвердил восстановленную обычную production: assets `index-br2yTMD4` / `game-page-D7mYbTv5`; SHA-256 index asset: `58baf53d1413e227e077242db1c92e2a11a3807304efb225c715b9de307713ec`. Это идентификатор сборки, а не утверждение её полного браузерного PASS.

Итоговый debug final2 завершился 6/6 PASS; затем снова восстановлена production с теми же assets/hash. По сообщению владельца хеши src/tests до и после проверок совпадают; эта же production идентифицирована независимыми visual/accessibility проверяющими.

Final3 завершил debug 6/6 PASS и восстановление обычной production. SHA-256 index asset final3: `c3c2baf85fd218ac160ad1afc51f10419ab4db34d61b9731561a943c88176965`; именно этот build независимо подтверждён visual/accessibility проверяющими в четырёх viewport.

## Независимая проверка и ограничения

Трассировка требований к существующим проверкам (наличие теста не означает текущий PASS):

| Требования → риск | Owning path | Проверки → остающаяся граница |
|---|---|---|
| 001 FR-001–007/013 → деньги, FIFO, identity | actions → owner/trade/order/location-growth → ledger | acceptance-contracts, money/trade/growth, cash-hud → отдельно классифицировать текущие browser failures |
| 001 FR-010/011 → окно спроса, cutoff, incoming, reset | auto-replenishment, demand-adaptation, forecast-evidence, delivery-date | product-forecast, auto-event-order, adaptation-recovery → legacy и retail отдельно |
| 001 FR-015 → долг, расходы, день upgrade | day-simulation → regular-expenses | expenses, closure-contracts, prepared-reconciliation → расходы не смешивать с переводами/вложениями |
| 001 FR-008/009, 003 статистика → полная выборка | journal-query, reports, period-summary, journal-table | journal-contracts, period-journal, audit-behavior → P3 huge-day и real-browser performance |
| 004 FR-001–022/031/033 → reachability, виртуальные таблицы, focus | game-page, scene, dialogs, products, automation | hud-layout, keyboard-controls, browser-zoom, products, dialog-table-layout → uncertain geometry и pixel diffs |
| 004 FR-023–025 → stale target, midnight, abort | time-scale-selection, time-advance-dialog → advanceToSteps | time-advance, service contracts → только ползунок по решению владельца |
| 004 FR-026/027, 001 FR-012 → pause, reset, reload | GameService queue → IndexedDbRepository | pause-reset, game-clock, legacy-fixtures, audit-behavior → browser title/queue ожидания классифицировать отдельно |
| 004 FR-028–030 → production gate, debug side effects | installGameDebug → обычный dispatch/commit | game-debug, debug-runtime, отдельный debug-tools → сохранять разделение обычной и debug-сборки |

Трассировка подтверждает единый путь UI → GameService queue → clone/apply/validate → IndexedDB transaction → публикация UI. Clock, debug customer и ручные команды используют общую границу commit. IndexedDB сохраняет state и entries атомарно с revision guard; reset очищает историю и заменяет state в одной транзакции. Чтение кода не считается браузерным прохождением этих сценариев.

Accessibility и visual проверяющие повторно проверили production final2 с SHA-256 index asset `58baf53d1413e227e077242db1c92e2a11a3807304efb225c715b9de307713ec`, включая исправление пустого общего заказа, в четырёх viewport. После исправлений primary option и borderless quantity оба проверяющих повторили сценарии на final3 SHA `c3c2baf85fd218ac160ad1afc51f10419ab4db34d61b9731561a943c88176965`: PASS в четырёх viewport. Visual проверил primary option, ввод количества 2→10, empty total, tooltip, Escape/refocus и reload; accessibility — видимый focus/caret, alert/aria-describedby и сохранённый draft при ошибке, keyboard/Escape/reload и отсутствие page overflow. Эти целевые проверки не являются приёмкой шести полного pixel snapshot diff. Не проверялись физическое устройство, системная экранная клавиатура и настоящий screen reader; Chromium viewport/touch/keyboard эмуляция не заменяет их.

Решение владельца от 2026-12-12: текущий интерфейс правильный. Селектор точки и часы остаются на сцене, развитие выбранной точки доступно через кассу; перемотка выбирается только ползунком без отдельных кнопок уменьшения/увеличения. Точечно согласованы соответствующие spec/контракты/карты; исторические отчёты помечены как относящиеся к прежним ожиданиям. Этот выбор не является заявлением прохождения остальных браузерных проверок.

Установленный Quasar — 2.36.0. Context7 текущего аудита вернул `quota exceeded`; версии и официальная документация Quasar сверены исполнителями. Это не является успешным получением документации через Context7. Фактический набор иконок — Symbols Rounded. Историческая HUD-карта упоминает Outlined и read-only QInput счёта, но текущая реализация использует Rounded и QCard; эти описания не являются основанием для обратного редизайна.

## Остаточные риски

- **P3 performance:** `src/components/statistics-dialog.vue:31` формирует `Array.from` длиной до максимального дня истории/состояния + 1; на очень большом day возникает RangeError. Это подтверждённая граница масштабирования; исправление и регрессия в текущем gate не заявлены.
- Репрезентативный CPU/fake IndexedDB замер: 8 точек × 120 дней, 30 608 entries, медиана 1 106 ms. Это не браузерное измерение реальной IndexedDB, рендера или пользовательской задержки и не доказательство выполнения SLA.
- Совместимость окружения: собственный engines допускает Node `>=24 <25`, тогда как одна зависимость требует минимум 24.11. Проверку всего заявленного диапазона Node 24 нельзя выводить из успешной установки на одной версии; массовые изменения версий ради preflight не выполнялись.
- Knip-кандидаты не удалены без трассировки реального использования. Quasar boot/router, lazy route, тесты и debug compile path учитываются как самостоятельные entry paths.
- Полные браузерные и целевые проверки остаются красными/незавершёнными до классификации отказов и подтверждённого повтора. Аудит не имеет статуса успешного финального gate.

## Завершение

Полный final3 gate остаётся красным: 51 отказ, целевой прогон — 24 отказа. Debug final3 — 6/6 PASS, обычная production восстановлена. Классификация final2 сохранена выше как история; неопределённые отказы требуют проверки. Presentation-причины исправлены в final3 и независимо подтверждены visual/accessibility проверяющими. Реализация и согласованные описания зафиксированы в `465f23c340e3d0d4e2dd4513b3c4267f3775ea3b`; перед фиксацией этого отчёта Git показывал только новый файл отчёта. Отчёт фиксируется отдельным локальным коммитом в `audit/final-kiosk`. Успешный общий gate не заявляется; дальнейшее закрытие отказов требует проверки без ослабления утверждений, exclusions или автоматического принятия baseline.
