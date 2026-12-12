# Runtime и persistence: контракт

## Пауза и сброс

- Переиспользуемая пауза сериализуется с clock/dispatch. До подтверждения paused начатый commit завершается; новые игровые действия и debug-визит не выполняются, а меню, подтверждение и reset допустимы.
- В paused заморожены clock и сценическая очередь/фаза с сохранением оставшейся длительности. Resume не начисляет время паузы и не пересоздаёт/повторяет визиты. Отмена допустима до commit; после его начала транзакция завершается атомарно.
- После отдельного подтверждения reset проверяет revision и атомарно очищает entries вместе с заменой state на initial с монотонной ревизией. Cancel ничего не записывает; failure/abort/conflict сохраняет обе старые записи и published snapshot; устаревшая вкладка не может записать прежнюю игру. Reset не должен применяться к пользовательским данным тестовым инструментом.

## Debug

- Глобальные методы экспортируются только при `import.meta.env.QUASAR_DEBUG`; обычная production-сборка не предоставляет интерфейс. Названия/типы должны быть документированы с примерами и корректной очисткой при unmount.
- `setTimeScale(value?, period?)`: см. `DebugSpeed.day`, `DebugSpeed.night`, `DebugSpeed.period` в [data-model.md](../data-model.md). Незаданный/non-number возвращает конфигурационную скорость для выбранного периода; отсутствие period — оба. Число — именно множитель скорости. Ошибочные числовые значения не мутируют overrides. Смена/сброс скоростей не возобновляет паузу, не меняет `GameState` или баланс, корректно учитывает границу смены скорости.
- `addCustomer()`: см. `DebugVisit.id`, `DebugVisit.locationId`, `DebugVisit.day`, `DebugVisit.minute`, `DebugVisit.status`, `DebugVisit.result` в [data-model.md](../data-model.md). Выбранная точка, current moment, обычный случайный визит, немедленный стандартный pipeline и commit-before-presentation. Отказ вне торговли, в паузе, без точки или при ошибке записи не меняет state/RNG/journal.

## Время и доставка

- См. `TimeScaleSelection.stepMinutes`, `TimeScaleSelection.nowAbsolute`, `TimeScaleSelection.targets`, `TimeScaleSelection.targetAbsolute` в [data-model.md](../data-model.md). Значение компонента — строго будущая абсолютная цель в пределах 1440 минут. До запуска подтверждением повторно проверяется актуальность цели и безопасный диапазон; `advance-to` и event order остаются общими с обычными часами.
- См. `DeliveryDaySelection.selectedDay` и `DeliveryDaySelection.arrivalHour` в [data-model.md](../data-model.md). В обоих путях заказа допускаются только значения не раньше актуального `earliestDeliveryDay`; core по-прежнему проверяет границу при commit и резервирует сумму атомарно.

## Совместимость и проверка

Все существующие действия и legacy операции доступны из назначения в карте действий; старые сохранения открываются без миграционной потери. Суммы, FIFO, прогнозы, результаты визитов, журнал и popularity не меняются из-за визуального редизайна. Проверить одновременные события, cutoff, double click, ошибки транзакции, reload и две вкладки; новый UI не должен менять игровые формулы.
