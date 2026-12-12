---
description: "Задачи доработок по приёмке торговой симуляции"
---

> Уточнение владельца от 2026-12-12: селектор точки и часы остаются на сцене, шапка содержит меню и личный счёт; развитие выбранной точки доступно через кассу вместо кнопки под точкой или на фасаде. Перемотка выбирается только ползунком без отдельных кнопок уменьшения/увеличения, с отдельным подтверждением. Это заменяет только прежние описания указанных путей; остальные требования сохранены. Исторические результаты ниже не являются проверкой текущей сборки.

# Задачи: доработки по приёмке

**Вход:** [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/game-ui.md](contracts/game-ui.md), [quickstart.md](quickstart.md). Статус каждой задачи указан её отметкой ниже. Публикация и слияние не входят в задачу.

## Phase 1: Setup

- [X] T001 Проверить текущее состояние Git и пользовательских изменений, установленный Quasar и Context7 для новых API; записать источники/ограничения в `specs/003-game-acceptance/research.md`.
- [X] T002 Составить полную карту каждого действия, места, компонента Quasar и проверки сохранения поведения в `specs/003-game-acceptance/hud-action-map.md`; до UI получить ревью координатора.
- [X] T003 Поручить data-analyst определить метрики и семантику статистики/сводки, ui-designer — интерфейс и таблицы, game-developer — игровую логику; зафиксировать варианты/обоснование в `specs/003-game-acceptance/statistics-design.md`; представить результат владельцу для последующей оценки, сохраняя прежние данные и операции.

## Phase 2: Foundation — финансовая точность и совместимость

- [X] T004 Зафиксировать точность Money.amount и правила округления неделимых результатов в `specs/003-game-acceptance/data-model.md` и `specs/003-game-acceptance/research.md`, сохраняя дробные числа кредитов и отказ от округления до целого.
- [X] T005 Написать регрессии Money.amount, Game.version, старых сохранений, журнала, заказов, партий, расходов, резерва, переполнения, abort/reload и конкурентных вкладок в `tests/game-core/money-precision.test.ts` и `tests/persistence/money-migration.test.ts` (см. `data-model.md`, Money.amount и Game.version).
- [X] T006 Реализовать точную десятичную арифметику, дробные значения, валидацию и формат в `src/game-core/ledger.ts`, `src/game-core/game-state.ts`, `src/game-core/game-config.ts` и `src/persistence/indexed-db-repository.ts`; применить `data-model.md`, Money.amount и Game.version, гарантировать идемпотентную миграцию и атомарный отказ.
- [X] T007 Перевести финансовые операции, суммы заказов/партий, долги/расходы/evidence и историю в `src/game-core/`, `src/app/game-service.ts` и `src/persistence/` на контракт Money.amount из `data-model.md`; сохранить покупательную способность существующих снимков и записей.
- [X] T008 Проверить целостность атомарных действий и полную сверку денег/остатков/журнала и отказов, обновить осмысленные регрессии в `tests/game-core/` и `tests/persistence/` без ослабления гарантий.

## Phase 3: User Story 1 — точка и сцена (P1)

**Независимая проверка:** открыть две именованные точки, переключить, улучшить одну и сверить сохранения, четыре времени суток и видимость только выбранной сцены.

- [X] T009 [US1] Добавить тесты имени, стоимости, отмены, ошибок, старых имён, цвета и выбора в `tests/game-core/location-identity.test.ts` и `tests/browser/growth-flow.test.ts`.
- [X] T010 [US1] Реализовать `Location.id`, `Location.name`, `Location.palette`, `Location.level` и `Game.selectedLocationId` из `data-model.md` в `src/game-core/game-state.ts`, `src/game-core/actions.ts`, `src/game-core/location-growth.ts`, включая миграцию.
- [X] T011 [US1] Реализовать настроенные `DayPhase.boundaries` из `data-model.md` и одну выбранную точку с отличимым цветом в `src/game-core/game-config.ts`, `src/components/scene-background.vue`, `src/components/scene-building.vue`, `src/components/svg-store-scene.vue`.
- [X] T012 [US1] Реализовать общий диалог имени/стоимости и подтверждения открытия первой и последующей точки, кнопку её сводки и доступ к улучшению в `src/components/location-growth.vue` и `src/pages/game-page.vue`, используя утверждённую карту; шапка содержит QInput счёта и постоянный QSelect с шириной по содержимому и пустым состоянием, а первое открытие — белую карточку с равными отступами и стоимостью.
- [X] T013 [US1] Удалить старые сценические сводку сети и постоянный индикатор продаж, сохранить операции, проверить состояния суток/геометрию в `src/components/svg-store-scene.vue` и `tests/browser/svg-scene.test.ts`.

## Phase 4: User Story 2 — касса, цены, карточка товара (P1)

**Независимая проверка:** пополнить кассу, отредактировать будущую наценку, продать по дробной цене, сверить резерв и reload.

- [X] T014 [US2] Добавить тесты дробных цен, многократного autosave/сбоев и восстановления текущей ставки в `tests/game-core/order-actions.test.ts` и `tests/browser/products.test.ts`.
- [X] T015 [US2] Реализовать `ProductSetting.productId`, `ProductSetting.currentMarkup`, `ProductSetting.futureMarkup` из `data-model.md`, сохранение последней ставки и применение при открытии в `src/game-core/actions.ts`, `src/game-core/day-simulation.ts`.
- [X] T016 [US2] Реализовать карточку товара и заказ выбранного товара, текущую/будущую наценку с автосохранением и восстановлением текущей, спрос-прогноз и точные цены в `src/components/product-table.vue` и `src/components/product-detail.vue`.
- [X] T017 [US2] Обновить ширину кассы, доступно/резерв/итог, переводы, отмены и закрытие по commit в `src/components/cash-dialog.vue`; убрать личный счёт, длинное пояснение и отдельную доступную сумму во вложенных формах, сохранить описание направления и горизонтально распределить кнопки; кнопка кассы в `src/components/svg-store-scene.vue` показывает только доступное и штатный полупрозрачный primary hover.
- [X] T018 [US2] Проверить обе формы перевода, дробный ввод, резерв, отсутствие лишних строк, компактность/горизонтальные кнопки, ошибку и повтор, Escape/focus, после reload в `tests/browser/cash-hud.test.ts`.

## Phase 5: User Story 3 — общий заказ и таблицы (P1)

**Независимая проверка:** пустой заказ, добавление/удаление двух товаров, сумма, день, подтверждение, поиск/фильтр длинного списка и короткий экран.

- [X] T019 [US3] Добавить тесты полного набора поиска/фильтров при виртуализации, строк заказа, минимумов, конфликтов и частичных отказов в `tests/browser/products.test.ts` и `tests/game-core/order-actions.test.ts`.
- [X] T020 [US3] Реализовать `Order.lines`, `OrderLine.quantity`, `OrderLine.unitPrice`, `Order.total`, `Order.arrivalDay` согласно `data-model.md` в `src/game-core/order-actions.ts` и `src/game-core/game-state.ts` с атомарным резервом.
- [X] T021 [US3] Перестроить пустой заказ, добавление/удаление, поле количества, общий итог внизу, день поставки и confirm в `src/components/product-order.vue`.
- [X] T022 [US3] Реализовать безстраничные виртуальные таблицы и рост/внутренний scroll с поиском/фильтрацией полного набора, сеткой и доступными именами в `src/components/product-table.vue`, `src/components/product-order.vue`, `src/components/journal-table.vue`.

## Phase 6: User Story 4 — время и посещения (P1)

**Независимая проверка:** перемотать к будущей минуте и проверить покупку, отсутствие товара, устойчивую сцену и восстановление без повторов.

- [X] T023 [US4] Добавить проверки `Game.day`, `Game.minute`, `Visit.id`, `Visit.locationId`, `Visit.day`, `Visit.minute`, `Visit.status`, `Visit.result` из `data-model.md`: границы, несколько событий, пустые полки, reload/skip, восстановление и кооперативность в `tests/game-core/time-advance.test.ts`, `tests/browser/simulation.test.ts`, `tests/browser/time-advance.test.ts`.
- [X] T024 [US4] Реализовать абсолютную перемотку к дню/минуте через одну очередь и события без повторов в `src/game-core/day-simulation.ts`, `src/game-core/actions.ts`, `src/app/game-service.ts` по `data-model.md`, Game.day и Game.minute.
- [X] T025 [US4] Реализовать селект порядковых дней с дозагрузкой и выбор времени в `src/components/time-advance-dialog.vue` и `src/pages/game-page.vue`; нулевой день, отмена и запрет перемотки назад.
- [X] T026 [US4] Диагностировать существующих покупателей и связь успешного сохранения с результатом; реализовать сохранённый результат `Visit.id`, `Visit.locationId`, `Visit.day`, `Visit.minute`, `Visit.status`, `Visit.result` из `data-model.md` в `src/game-core/visitors.ts`, `src/game-core/day-simulation.ts`, `src/game-core/game-state.ts` без утраты событий.
- [X] T027 [US4] Синхронизировать простого SVG покупателя, случайную сторону, подход/ожидание 1–2 секунды/возврат и краткое уведомление после commit в `src/components/scene-customer.vue`, `src/components/scene-presentation.ts`, `src/components/svg-store-scene.vue`, `src/pages/game-page.vue`; не воспроизводить промежуточную перемотку.

## Phase 7: User Story 5 — правила автозаказа товара (P2)

**Независимая проверка:** настроить два товара, активировать/выключить/удалить, проверить срабатывания, резервы, старые правила и reload.

- [X] T028 [US5] Добавить тесты отдельных правил, дедупликации, динамического legacy поведения, сохранения evidence и сбоев в `tests/game-core/auto-replenishment.test.ts` и `tests/browser/automation-flow.test.ts`.
- [X] T029 [US5] Реализовать `ReplenishmentRule.id`, `ReplenishmentRule.locationId`, `ReplenishmentRule.productId`, `ReplenishmentRule.hour`, `ReplenishmentRule.minimum`, `ReplenishmentRule.quantity`, `ReplenishmentRule.active`, `ReplenishmentRule.lastCheckedDay` по `data-model.md` и версионную миграцию без произвольного изменения количества старого динамического правила в `src/game-core/game-state.ts`, `src/game-core/auto-replenishment.ts`, `src/game-core/actions.ts`.
- [X] T030 [US5] Добавить таблицу правил/форму создания, active без confirm, удаление с confirm и объяснимое представление legacy правил в `src/components/order-automation.vue`; убрать пользовательское моделирование дней, сохранить внутренние операции.

## Phase 8: User Story 6 — статистика и сводка (P2)

**Независимая проверка:** после продажи и поставки открыть сводку/статистику, найти товар и точку и сверить итоги с журналом.

- [X] T031 [US6] На основе T003 реализовать предложенный дизайн статистики и сводки с последующей оценкой владельцем в `src/components/statistics-dialog.vue`, `src/components/location-growth.vue`, `src/pages/game-page.vue`; сохранить доступ к истории, фильтрам и прогнозам до согласованной замены.
- [X] T032 [US6] Адаптировать журнал и итоги к дробным суммам и новому представлению в `src/components/journal-table.vue`, `src/components/trade-ledger.vue`, `src/persistence/journal-query.ts`; проверить фильтры, историю и сверку в `tests/browser/period-journal.test.ts`.

## Final Phase: проверка и документация

- [X] T033 Привести подтверждения, временные Notify, закрытие форм открытия/перевода/заказа/удаления и отказ с сохранением ввода к единому контракту; автосохранение наценки и переключение active не должны закрывать экран в `src/pages/game-page.vue` и `src/components/`; проверить отсутствие устаревших success-блоков, не скрывая ошибки.
- [X] T034 Адаптировать `tests/browser/` к новому интерфейсу без ослабления вычислений, отказов, reload, keyboard и focus; покрыть desktop/phone/short, 200%, overflow, весь набор фильтров и оба порядка событий.
- [X] T035 Выполнить `pnpm run typecheck`, `pnpm run build`, полный `pnpm test`, полный `pnpm run test:browser`, targeted HUD и сценарии `specs/003-game-acceptance/quickstart.md`; зафиксировать команды, результаты и ограничения в `specs/003-game-acceptance/validation-results.md`.
- [X] T036 Проверить вертикальную колонку кнопок действий справа поверх сцены, QInput счёта и стабильную автоширину QSelect; проверить новые визуальные эталоны, обновлять только после осознанного сравнения и объяснения в `specs/003-game-acceptance/validation-results.md`; обновить `README.md` по реальному поведению.

## Dependencies & Execution Order

T001–T003 прежде UI; T004–T008 прежде операций с деньгами/сохранениями. US1 → US2 → US3 → US4 → US5 → US6 при общем владении `game-page.vue`, `game-state.ts`, `actions.ts`, `day-simulation.ts`; независимые тесты и отдельные компоненты допускают параллельность только при явном непересечении файлов и готовности контрактов. T033–T036 после интеграции всех историй. Тесты критичных контрактов пишутся до реализации соответствующего пути.

MVP: foundation + US1; демонстрировать отдельно, не считать завершением остальных историй. Каждую историю проверять по своему Independent Test; полная приёмка требует всех историй и полных suites. Data-analyst обязателен для метрик/семантики T003/T031; ui-designer отвечает за интерфейс/таблицы, game-developer и другие специалисты подключаются по компетенции. Если роль data-analyst не загружена в среде, выделить отдельного read-only исполнителя этой специализации: сначала прочитать `.codex/agents/data-analyst.toml`, не утверждать гарантированную доступность роли; если файла нет, сообщить владельцу.

## Матрица делегирования и владения

Основной агент — **только координатор**: все реализация, редактирование, проверки и исправления поручаются субагентам. Координатор рассматривает результаты и карту, управляет зависимостями и объединяет отчёты, сам не выполняет работу исполнителей. Каждому исполнителю явно указать непересекающиеся файлы и ответственность, что он не один в репозитории и не должен отменять чужие изменения. При общем файле — последовательная работа и явная передача владения; `[P]` применим только к реально независимым файлам и задачам. Если экспертная роль отсутствует в конкретной среде, использовать отдельного исполнителя соответствующей специализации, не утверждая наличие роли.

| Задача | Роль исполнителя и владение | Зависимости и приёмка |
|---|---|---|
| T001 | explorer, только чтение; research.md обновляет worker | Старт; координатор принимает отчёт |
| T002 | ui-designer, `hud-action-map.md` | T001; координатор обязательно проверяет до UI |
| T003 | data-analyst read-only — метрики; ui-designer — дизайн, game-developer — игровая логика; один назначенный writer владеет `statistics-design.md` | T001; независимая оценка владельца позже, не замена существующих данных |
| T004 | game-developer, `data-model.md`, `research.md` | T001; reviewer проверяет контракты денег |
| T005 | test-automator, `money-precision.test.ts`, `money-migration.test.ts` | T004; тесты до кода |
| T006 | worker, `ledger.ts`, `game-state.ts`, `game-config.ts`, `indexed-db-repository.ts` | T005; reviewer проверяет миграцию |
| T007 | game-developer, `src/game-core/`, `game-service.ts`, `src/persistence/` | T006; передача общих файлов от T006; reviewer проверяет сохранность |
| T008 | test-automator, `tests/game-core/`, `tests/persistence/` | T007; tester не ослабляет гарантии, reviewer принимает |
| T009 | test-automator, `location-identity.test.ts`, `growth-flow.test.ts` | T008; до T010 |
| T010 | game-developer, `game-state.ts`, `actions.ts`, `location-growth.ts` | T009; последовательное владение после T007 |
| T011 | frontend-developer, `game-config.ts`, `scene-background.vue`, `scene-building.vue`, `svg-store-scene.vue` | T002, T010; reviewer проверяет границы суток и сцену |
| T012 | frontend-developer, `location-growth.vue`, `game-page.vue` | T003, T010–T011; последовательное владение |
| T013 | frontend-developer, `svg-store-scene.vue`, `svg-scene.test.ts` | T011–T012; тесты и исполнение принимаются независимым reviewer |
| T014 | test-automator, `order-actions.test.ts`, `products.test.ts` | T008; до T015 |
| T015 | game-developer, `actions.ts`, `day-simulation.ts` | T014 и передача после T010 |
| T016 | frontend-developer, `product-table.vue`, `product-detail.vue` | T002, T015; независимый accessibility-tester проверяет |
| T017 | frontend-developer, `cash-dialog.vue`, `svg-store-scene.vue` | T002, T013; последовательная передача сцены |
| T018 | test-automator, `cash-hud.test.ts` | T017; независимая проверка и отчёт |
| T019 | test-automator, `products.test.ts`, `order-actions.test.ts` | T018, передача от T014 |
| T020 | game-developer, `order-actions.ts`, `game-state.ts` | T019; после T015 |
| T021 | frontend-developer, `product-order.vue` | T020; accessibility-tester проверяет |
| T022 | frontend-developer, `product-table.vue`, `product-order.vue`, `journal-table.vue` | T016, T021; последовательная передача |
| T023 | test-automator, `time-advance.test.ts` и browser simulation/time-advance tests | T008; до T024, без пересечения с T019 |
| T024 | game-developer, `day-simulation.ts`, `actions.ts`, `game-service.ts` | T023 и передача от T015/T020; reviewer проверяет атомарность |
| T025 | frontend-developer, `time-advance-dialog.vue`, `game-page.vue` | T024 и передача page после T012 |
| T026 | game-developer, `visitors.ts`, `day-simulation.ts`, `game-state.ts` | T024; после передачи общих файлов |
| T027 | frontend-developer, `scene-customer.vue`, `scene-presentation.ts`, `svg-store-scene.vue`, `game-page.vue` | T025–T026; передача сцены после T017, browser-debugger проверяет визиты |
| T028 | test-automator, `auto-replenishment.test.ts`, `automation-flow.test.ts` | T008; до T029 |
| T029 | game-developer, `game-state.ts`, `auto-replenishment.ts`, `actions.ts` | T026, T028; reviewer проверяет legacy и миграцию |
| T030 | frontend-developer, `order-automation.vue` | T029; независимый test-automator проверяет |
| T031 | frontend-developer, `statistics-dialog.vue`, `location-growth.vue`, `game-page.vue` | T003, T027, T030; data-analyst и ui-designer рецензируют; общие файлы передаются последовательно |
| T032 | frontend-developer, `journal-table.vue`, `trade-ledger.vue`, `journal-query.ts`, `period-journal.test.ts` | T022, T031; независимый reviewer сверяет журнал |
| T033 | frontend-developer, `game-page.vue`, `src/components/` | T012–T032; передать все общие файлы, reviewer проверяет исключения автосохранения |
| T034 | test-automator, `tests/browser/` | T033; не пересекаться с другими тестировщиками, accessibility-tester проверяет фокус и доступность |
| T035 | qa-expert, только выполнение проверок и `validation-results.md` | T034; никаких исправлений без отдельного исполнителя; координатор принимает результаты |
| T036 | worker, `README.md`, визуальные baseline и `validation-results.md` | T035; reviewer независимо сравнивает baseline до обновления, затем повторная проверка |

**Исправления:** при дефекте координатор назначает отдельного владельца конкретных файлов, затем независимого проверяющего; не вносит исправление самостоятельно. Для T003/T031, если data-analyst отсутствует в списке ролей, специальный read-only исполнитель сначала изучает `.codex/agents/data-analyst.toml` и выполняет эту экспертизу; writer и UI-дизайнер не подменяют аналитика.
