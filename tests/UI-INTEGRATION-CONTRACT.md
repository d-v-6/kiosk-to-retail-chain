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

Сохранённый auto order теперь имеет необязательный `forecast: AutoOrderForecastEvidence`, версия 1, из `forecast-evidence.ts`. Внутри — источник `initial|average`, точные `{day,sold,unfulfilled,total}` завершённых дней, reset boundary и входы решения, включая stock/inbound/demand/projected/minimum/quantity/unitPrice. `explanation` остаётся сохранённой строкой и уже содержит эти данные для существующего UI. `orderExplanation(order)` для `source:'auto'` отдаёт сохранённую строку, затем форматирует сохранённую структуру, а для legacy auto без обоих полей прямо сообщает недоступность. Для `source:'manual'` прогноз автопополнения неприменим: helper возвращает «Для ручного заказа прогноз автопополнения неприменим», а не называет новый ручной заказ старым. Текущая история не выдаётся за старый источник.

Тест `closure-behavior.test.ts` «UI-контракт общего поиска…» должен оставаться строгим: до интеграции он падает на товаре при `'  ЧАЙ  '`, журнал уже находит поставку. Ядро и тестовый исполнитель не меняют занятые UI-файлы. Интеграция описателей/scene/условий уровня тоже должна проверяться UI-тестом на модифицированной конфигурации после соответствующего подключения.

## Три незакрытых UI-контракта

Все три контракта остаются **PENDING**, не `skip/fixme` и не ожидаемо зелёными проверками.

1. «UI-контракт общего поиска…» до подключения общей нормализации падает на отсутствующей товарной строке для `'  ЧАЙ  '`. Проверка журнала перед этим уже проходит.
2. «UI-контракт описателей…» в текущем UI останавливается на первом assert имени: ожидается «Киоск», показывается «Ларёк». Последующие asserts описания, scene, условия двух дней, стоимости50, нового имени «Маркет» и потока3 **ещё не исполнены** в этом падающем E2E. Их нельзя объявлять проверенными через UI на основании зелёных тестов ядра. После интеграции нужен весь сценарий до конца.

3. «UI-контракт объяснения…» требует применять `orderExplanation` к legacy auto без `explanation`/`forecast`, вместо «—». Для manual прогноз автопополнения неприменим; это отдельный текст helper, а не fallback о старом auto. До интеграции тест останавливается на auto fallback; последующий manual assert ещё не выполнен в UI. Строгий тест добавлен без изменения общих UI-файлов.
