# Задачи: уточнения по приёмке игры

**Вход:** `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`, принятая `hud-action-map.md`.
**Выполнение:** только координатор управляет задачами; все изменения, проверки и исправления делегируются. Все отмечаемые задачи имеет право изменять только отдельный назначенный task tracker по подтверждению координатора. Ветки не публиковать, не сливать. Чужие изменения, процессы, вкладки, профиль и сохранения не затрагивать. Хуки до и после каждого Spec Kit workflow проверять по `.specify/extensions.yml`; на этапе генерации файл отсутствовал.

## Формат

`[P]` означает фактически непересекающиеся файлы и отсутствие незавершённых зависимостей. `[USn]` обозначает историю. Исполнителям явно передавать владельца файлов, уведомление что они не одни и запрет отмены чужих изменений. До первой UI-правки координатор принимает карту `hud-action-map.md`; карта принята, при изменениях назначения обязательны актуализация и повторное ревью.

## Фаза 1: Подготовка

- [X] T001 Проверить состояние ветки, зависимости, Quasar/Context7 и применимость инструкции `.agents/skills/speckit-implement/SKILL.md`; зафиксировать квоту Context7 и локальную проверку API в `specs/004-acceptance-refinements/research.md`.
- [X] T002 Проверить принятую координатором полную карту действий и зафиксировать возможные изменения маршрутов в `specs/004-acceptance-refinements/hud-action-map.md`.

## Фаза 2: Основа — пауза, reset, debug и время

**Цель:** независимые критичные контракты до UI; старые сохранения и правила не меняются.
**Проверка:** атомарный reset с конкурентной вкладкой; пауза без catch-up; debug ограничения; шкала времени без прошлого.

- [X] T003 [P] Добавить unit/persistence тесты `SessionPause.state`, `SessionPause.resumeClockAt`, `ResetTransaction.expectedRevision`, `ResetTransaction.nextRevision`, `ResetTransaction.initialState` по `data-model.md` в `tests/persistence/pause-reset.test.ts`: очередь, удержанная запись, pause/resume, abort/conflict, atomic clear state+entries, reload/stale tab и overflow.
- [X] T004 [P] Добавить тесты `DebugSpeed.day`, `DebugSpeed.night`, `DebugSpeed.period`, `DebugVisit.id`, `DebugVisit.locationId`, `DebugVisit.day`, `DebugVisit.minute`, `DebugVisit.status`, `DebugVisit.result` по `data-model.md` в `tests/game-core/debug-runtime.test.ts`: day/night/both, no-number reset, invalid numbers, высокий множитель, обычный визит и отказы без изменения RNG/state.
- [X] T005 [P] Добавить тесты `TimeScaleSelection.stepMinutes`, `TimeScaleSelection.nowAbsolute`, `TimeScaleSelection.targets`, `TimeScaleSelection.targetAbsolute` по `data-model.md` в `tests/game-core/time-scale-selection.test.ts`: ближайшая строго будущая отметка, граница/полночь/сутки, configurable step и safe range.
- [X] T006 Реализовать атомарную замену состояния и журнала с `ResetTransaction.expectedRevision`, `ResetTransaction.nextRevision`, `ResetTransaction.initialState` по `data-model.md` в `src/persistence/game-repository.ts`, `src/persistence/indexed-db-repository.ts`; сохранить прежний API и revision guard.
- [X] T007 Реализовать `SessionPause.state`, `SessionPause.resumeClockAt` по `data-model.md` и сериализацию паузы/reset/commit без catch-up в `src/app/game-service.ts`; зависит от T003, T006.
- [X] T008 Реализовать `DebugSpeed.day`, `DebugSpeed.night`, `DebugSpeed.period` по `data-model.md` как сессионные overrides и bounded cooperative clock в `src/app/game-service.ts`; зависит от T004, T007.
- [X] T009 Реализовать стандартную обработку `DebugVisit.id`, `DebugVisit.locationId`, `DebugVisit.day`, `DebugVisit.minute`, `DebugVisit.status`, `DebugVisit.result` по `data-model.md` в `src/game-core/visitors.ts`, `src/game-core/day-simulation.ts`, `src/game-core/actions.ts`, `src/app/game-service.ts`; только после T008, не менять RNG/правила, commit до показа.
- [X] T010 Реализовать вычисление `TimeScaleSelection.stepMinutes`, `TimeScaleSelection.nowAbsolute`, `TimeScaleSelection.targets`, `TimeScaleSelection.targetAbsolute` по `data-model.md` в `src/game-core/time-scale-selection.ts`, `src/game-core/game-config.ts`; проверить T005 и существующий timeline.
- [X] T011 Реализовать debug-only глобальные методы и cleanup по `contracts/runtime.md` в `src/app/game-debug.ts`, `src/app/game-service.ts` и типах приложения; обеспечить отсутствие API в normal production, зависит от T008–T010.
- [X] T012 Провести независимое reviewer/game-developer ревью T006–T011 и результаты зафиксировать в `specs/004-acceptance-refinements/runtime-review.md`; при дефекте передать исправление отдельному владельцу и повторить ревью.

## Фаза 3: US1 — сцена, шапка и развитие (P1)

**Независимая проверка:** wide, phone, короткая, квадратная область и настоящий zoom 200%; полное центрированное здание, стабильное дерево, доступны все действия; развитие показывает только уровень и upgrade.

- [X] T013 [P] [US1] Добавить browser/component проверки компоновки, позиционирования и иконок в `tests/browser/hud-layout.test.ts`, `tests/browser/svg-scene.test.ts`, `tests/browser/growth-flow.test.ts`: все события, keyboard/focus, small/square/zoom и единый border.
- [X] T014 [US1] Настроить единый Google Material Symbols Outlined и реальные glyphs в `quasar.config.ts`, `src/css/app.scss`, сохраняя проверку установленного Quasar и документацию исключений в `specs/004-acceptance-refinements/hud-action-map.md`.
- [X] T015 [US1] Реализовать неизменную world-композицию и contain центрированного магазина, светила/дерева/земли и замедленные 2–3× посетители с паузой фазы в `src/components/scene-background.vue`, `src/components/scene-building.vue`, `src/components/scene-customer.vue`, `src/components/svg-store-scene.vue`, `src/components/scene-presentation.ts`; зависит от T007, T013–T014.
- [X] T016 [US1] Реализовать шапку с menu/account, селектор точки и часы на сцене, выделенный open option, адаптивную QBtn rail и развитие через кассу (уточнение владельца от 2026-12-12) в `src/pages/game-page.vue`, `src/components/svg-store-scene.vue`; сохранить legacy доступ и исключить баннерный слот, после передачи файлов T015.
- [X] T017 [US1] Упростить развитие до уровня/следующего улучшения, понятной нехватки и других существующих guards в `src/components/location-growth.vue`; legacy `set-prices` перенести в совместимую торговлю `src/pages/game-page.vue`, последовательно после T016.
- [X] T018 [US1] Проверить независимо UI-карту, glyph rendering, композицию, доступность и rejected/reload в `specs/004-acceptance-refinements/hud-review.md` силами ui-designer и accessibility-tester.

## Фаза 4: US2 — товары и заказ (P1)

**Независимая проверка:** фильтры/fullset, клавиатурное открытие строки, две наценки, заказ из карточки и общего списка; резерв и расчёты сверяются после reload.

- [X] T019 [P] [US2] Добавить тесты `DeliveryDaySelection.selectedDay`, `DeliveryDaySelection.arrivalHour`, `OrderDraft.lines`, `OrderDraft.total` по `data-model.md` в `tests/browser/products.test.ts`, `tests/game-core/order-actions.test.ts`: cutoff, два пути, пустой/длинный draft, hidden rows, exact total, failure/reload/focus.
- [X] T020 [US2] Реализовать общий выбор `DeliveryDaySelection.selectedDay` и `DeliveryDaySelection.arrivalHour` по `data-model.md` через Quasar в `src/components/delivery-day-select.vue`; минимум из `earliestDeliveryDay`, без числового ввода.
- [X] T021 [US2] Реализовать dense фильтры, текстовые имена, доступную кликабельную строку и нижние кнопки заказа/автозаказа в `src/components/product-table.vue`, `src/pages/game-page.vue`; сохранить все фильтры/fullset/focus после передачи T016–T017.
- [X] T022 [US2] Реализовать bordered список показателей/остатка/поставок, поля рядом, hint, restore в append, silent autosave и outlined заказ в `src/components/product-detail.vue`; подключить T020 и сохранить commit/error/latest-write.
- [X] T023 [US2] Реализовать `OrderDraft.lines`, `OrderDraft.total` по `data-model.md` в `src/components/product-order.vue`: selection-add в `bottom-row`/`no-data`, пустая model, исключение выбранных, точный итог в `bottom`/footer, общий delivery selector T020, без потери reserve/atomic guards.
- [X] T024 [US2] Провести независимый accessibility-tester и reviewer аудит товаров/обоих заказов, записать находки и результат в `specs/004-acceptance-refinements/products-review.md`.

## Фаза 5: US3 — управление автозаказом (P2)

**Независимая проверка:** создать, переключить и удалить правило с отказами и reload; legacy динамика и evidence сохраняются.

- [X] T025 [P] [US3] Адаптировать и расширить проверки правил, виртуальных таблиц и двух состояний `bottom`/`no-data` в `tests/browser/automation-flow.test.ts` без ослабления экономических проверок.
- [X] T026 [US3] Реализовать dense Add с иконкой, QTable title/bottom/no-data, вторую колонку активности и удалить separator перед журналом в `src/components/order-automation.vue`; обеспечить legacy вход в `src/pages/game-page.vue` после T021.
- [X] T027 [US3] Провести независимое review действий/keyboard/focus/legacy evidence в `specs/004-acceptance-refinements/automation-review.md`.

## Фаза 6: US4 — перемотка (P1)

**Независимая проверка:** 09:37 → 10:00…09:30 следующего дня, фактическое исполнение по кнопке, полночь, event-order и abort.

- [X] T028 [P] [US4] Добавить browser проверки шкалы, клавиатурных стрелок ползунка, показанной цели, stale времени, отказов и короткого viewport в `tests/browser/time-advance.test.ts`.
- [X] T029 [US4] Реализовать ползунок без отдельных кнопок -/+ и подтверждение по `TimeScaleSelection.stepMinutes`, `TimeScaleSelection.nowAbsolute`, `TimeScaleSelection.targets`, `TimeScaleSelection.targetAbsolute` в `data-model.md` и `src/components/time-advance-dialog.vue`; сохранить немедленный `advance-to`, commit/abort и focus; после T010.
- [X] T030 [US4] Независимо проверить полный timeline, доступность QSlider, focus и отказ в `specs/004-acceptance-refinements/time-review.md`.

## Фаза 7: US5 — меню, пауза и перезапуск (P1)

**Независимая проверка:** меню замораживает часы и анимацию, resume без catch-up; cancel reset ничего не меняет; confirm атомарно очищает историю, stale tab и write errors безопасны.

- [X] T031 [P] [US5] Добавить browser проверки меню, paused animation, подтверждения/отмены, atomic failure/reload и двух вкладок в `tests/browser/pause-reset.test.ts`.
- [X] T032 [US5] Реализовать меню/диалог reset с `SessionPause.state`, `SessionPause.resumeClockAt` и `ResetTransaction.expectedRevision`, `ResetTransaction.nextRevision`, `ResetTransaction.initialState` по `data-model.md` в `src/components/game-menu.vue`, `src/pages/game-page.vue`; сохранить фокус и один Notify, зависит от T006–T007 и передачи страницы T026.
- [X] T033 [US5] Связать `SessionPause.state` и `SessionPause.resumeClockAt` по `data-model.md` с сохранением оставшейся длительности и очереди анимации в `src/components/svg-store-scene.vue`, `src/components/scene-customer.vue`; после T015 и передачи файлов.
- [X] T034 [US5] Независимо проверить transactional reset/revision, pause clock/scene и failure/reload в `specs/004-acceptance-refinements/pause-reset-review.md`.

## Фаза 8: US6 — отладочные методы (P2)

**Независимая проверка:** API только при debug/dev; скорость day/night/both и возврат, случайный визит сейчас, отказ ночью/при паузе, отсутствие API в normal production.

- [X] T035 [P] [US6] Добавить проверки debug/production сборок и commit-before-presentation для `DebugSpeed.day`, `DebugSpeed.night`, `DebugSpeed.period`, `DebugVisit.id`, `DebugVisit.locationId`, `DebugVisit.day`, `DebugVisit.minute`, `DebugVisit.status`, `DebugVisit.result` по `data-model.md` в `tests/browser/debug-tools.test.ts`.
- [X] T036 [US6] Подключить debug-only lifecycle и методы `DebugSpeed.day`, `DebugSpeed.night`, `DebugSpeed.period`, `DebugVisit.id`, `DebugVisit.locationId`, `DebugVisit.day`, `DebugVisit.minute`, `DebugVisit.status`, `DebugVisit.result` по `data-model.md` в `src/pages/game-page.vue`, `src/app/game-debug.ts`; вернуть обычный production build после debug проверки и сохранить паузу, после T011/T032.
- [X] T037 [US6] Независимо проверить debug gating, invalid values, состояние и RNG при отказе в `specs/004-acceptance-refinements/debug-review.md`.

## Фаза 9: Интеграция и приёмка

- [X] T038 Передать все общие файлы frontend-developer последовательно и сверить `src/pages/game-page.vue`, `src/components/` с `specs/004-acceptance-refinements/hud-action-map.md`, сохранить все существующие действия и исключения.
- [X] T039 Адаптировать `tests/browser/` к финальным UI без ослабления state/economy/rejection/reload/keyboard/focus, проверить короткие/квадратные viewport и настоящий zoom 200%.
- [X] T040 Запустить стандартные `pnpm run typecheck`, `pnpm run build`, полный `pnpm test`, полный `pnpm run test:browser`, targeted HUD и `specs/004-acceptance-refinements/quickstart.md`; результаты и ограничения зафиксировать в `specs/004-acceptance-refinements/validation-results.md` отдельным QA-исполнителем.
- [X] T041 Независимо сравнить визуальные baseline и согласовать только оправданные обновления `tests/browser/visual-regression.test.ts-snapshots/`, объяснить их в `specs/004-acceptance-refinements/validation-results.md`, затем повторить строгую проверку без update.
- [X] T042 Обновить `README.md` по реальному поведению и debug API; независимо проверить документацию и соответствие `specs/004-acceptance-refinements/spec.md`, `plan.md`, `tasks.md`, фактическому коду и результатам.
- [X] T043 Повторить необходимые полные и targeted проверки после исправлений и обновления baseline, финализировать `specs/004-acceptance-refinements/validation-results.md`; проверить post-implement hooks и отсутствие незавершённых задач.

## Зависимости и выполнение

- T001–T002 обязательны до любых UI. T003–T005 могут выполняться параллельно, поскольку файлы не пересекаются; T006→T007→T008→T009→T011 сериализуют service, T010 может выполняться параллельно T006–T009 при отдельном владельце и передаче конфигурации.
- T012 — gate перед интеграцией меню/debug. UI-волны US1→US2→US3→US4→US5→US6 упорядочены там, где пересекаются `game-page.vue`, сцена и таблицы; тесты `[P]` допускаются только после фактического подтверждения отсутствия конфликта файлов и незавершённых зависимостей.
- При любых изменениях `game-page.vue`, `product-order.vue`, `svg-store-scene.vue`, `game-service.ts`, `game-state.ts`, `day-simulation.ts`, `tests/browser/` общие файлы передавать строго последовательно. Сначала тесты критического контракта, затем реализация и независимое ревью; после исправления повторить только обоснованные проверки.
- Роли: coordinator — только распределение/ревью карты/приёмка; game-developer — правила/pause/debug/timeline; frontend-developer — Quasar UI; ui-designer — карта и дизайн; test-automator — тесты; accessibility-tester — keyboard/focus/phone; reviewer — атомарность, совместимость и baseline; qa-expert — T040/T043; отдельный task tracker — исключительно отметки этой задачи.
- MVP — US1 после базовых контрактов; обязательный результат включает все шесть историй и проверки T038–T043. Никаких публикаций/слияния без отдельного поручения.
