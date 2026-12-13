# Project instructions

## Источник требований

- task-brief.md использовался на старте разработки и может отсутствовать в рабочей копии. Источник актуальных требований — применимая спецификация проекта. Для работы, сборки и проверок отсутствие брифа не является блокером.

## Quasar-first game interface

- Use the installed Quasar version as the primary UI system. Check its version and consult Context7 documentation before adding component APIs.
- Before changing the game UI, map every existing game action and control to its HUD or dialog destination, a concrete Quasar component or utility, and a behavior-preservation check. Have the coordinator review the map before implementing it.
- Use ready-made Quasar buttons, dialogs and their open/close/focus behavior, inputs, selects, search, tables, and other standard controls. Do not build custom equivalents where Quasar provides them.
- Use Quasar colors, typography, layout, classes, and utilities. Restrict custom CSS/rendering to the game scene, HUD composition, or a feature without a Quasar equivalent; document a concrete reason for each exception.
- Keep gameplay on one screen with no horizontal or vertical page/body scrolling. The large store scene dominates the screen; game actions, forms, journal, settings, and reports open above it in Quasar dialogs. Long dialogs may scroll internally.
- Preserve every existing operation, calculation (including forecasts), state transition, save, and game rule. Keep game-core and persistence logic intact.
- Check desktop and phone layouts, including short viewports, page overflow, reachability of all actions, Escape, keyboard focus return, rejected actions, and reload recovery. Adapt browser tests without weakening their guarantees; update visual baselines deliberately with an explanation.
- Run the standard typecheck, production build, complete Vitest and Playwright suites, and targeted HUD checks.
- To preview the built SPA, run `pnpm run build` if needed, then `pnpm run serve`. Use the project’s Quasar CLI script for manual and agent previews. Do not start a Python HTTP server or another ad hoc static server for `dist/spa`.
- Run project commands with their default settings unless the user requests otherwise. Do not add host, port, or isolation options by default. Preserve the user's tabs, profile, and saves.

## Unused code review

- Run `pnpm run knip` during dead-code audits and before removing files, exports, or dependencies. The Quasar plugin is built into Knip; check boot files, route imports, tests, and debug-only paths when reviewing findings.
- Treat Knip findings as candidates. Trace actual usage before removing anything; never run it with `--fix` or blanket-ignore findings to make the check pass.

These project implementation instructions do not replace the user's instructions or personal assistant rules.
