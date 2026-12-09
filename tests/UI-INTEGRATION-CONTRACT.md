# Интеграционный контракт для UI Fixer

Ядро не меняет идентификаторы двух типов уровня: `kiosk | store`. Третьего уровня нет.

- `levelDescriptor(config, level)` из `src/game-core/game-config.ts`: `{name, description, scene:'kiosk'|'store', customerMultiplier, expenses}`. `config.levels` — частичные overrides. По умолчанию существующие названия/баланс сохранены.
- `levelTransition(config, from)` возвращает `{to,cost,minimumCompletedDays?}|null`. `config.transitions` переопределяет/отключает переход; default kiosk→store с прежним `upgradeCost`.
- `transitionEligibility(state, config)` из `location-growth.ts`: `{allowed,reason,transition,from}` — чистая проекция для доступности/пояснения кнопки, без изменения состояния.
- Новая точка по-прежнему всегда kiosk; `openingLevel` не добавлялся.
- UI должен использовать действующую конфигурацию сервиса/fixture, а не постоянно `demoConfig`, для имени/описания/scene/стоимости и доступности перехода.

Поиск: `normalizeSearchTerm(value)` и `matchesSearchTerm(normalizedTerm, values)` экспортированы из `src/persistence/search-term.ts`. Минимальная замена в `journal-table.vue`:

```ts
import { normalizeSearchTerm, matchesSearchTerm } from '../persistence/search-term'
const products = computed(() => {
  const term = normalizeSearchTerm(search.value)
  return (props.state.locations ?? []).filter(loc =>
    (!location.value || loc.id === location.value) &&
    matchesSearchTerm(term, ['Чай', 'ларёк'])
  )
})
```

Сохранённый auto order теперь имеет необязательный `forecast: AutoOrderForecastEvidence`, версия 1, из `forecast-evidence.ts`. Внутри — источник `initial|average`, точные `{day,sold,unfulfilled,total}` завершённых дней, reset boundary и входы решения, включая stock/inbound/demand/projected/minimum/quantity/unitPrice. `explanation` остаётся сохранённой строкой и уже содержит эти данные для существующего UI. `orderExplanation(order)` отдаёт сохранённую строку, затем форматирует сохранённую структуру, а для старого заказа без данных прямо сообщает недоступность; текущая история не выдаётся за старый источник.

Тест `closure-behavior.test.ts` «UI-контракт общего поиска…» должен оставаться строгим: до интеграции он падает на товаре при `'  ЧАЙ  '`, журнал уже находит поставку. Ядро и тестовый исполнитель не меняют занятые UI-файлы. Интеграция описателей/scene/условий уровня тоже должна проверяться UI-тестом на модифицированной конфигурации после соответствующего подключения.
