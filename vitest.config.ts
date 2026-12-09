import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['tests/game-core/**/*.test.ts', 'tests/persistence/**/*.test.ts', 'tests/components/**/*.test.ts'] } })
