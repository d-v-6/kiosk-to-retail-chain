import { defineConfig } from '#q-app'
export default defineConfig(() => ({ build: { typescript: { strict: true } }, framework: { iconSet: 'svg-material-icons', lang: 'ru', plugins: [], config: { brand: { primary: '#00695c', secondary: '#455a64' } } } }))
