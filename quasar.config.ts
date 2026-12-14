import { defineConfig } from '#q-app'

declare const process: { env: Record<string, string | undefined> }

export default defineConfig(() => ({
  boot: ['icons'],
  extras: ['material-symbols-rounded'],
  build: {
    publicPath: process.env.PAGES_BASE_PATH ?? '/',
    typescript: { strict: true }
  },
  framework: {
    iconSet: 'material-symbols-rounded',
    lang: 'ru',
    plugins: ['Notify'],
    config: { brand: { primary: '#00695c', secondary: '#455a64' } }
  }
}))
