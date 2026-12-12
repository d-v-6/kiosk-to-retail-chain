import { defineBoot } from '#q-app'

export default defineBoot(({ app }) => {
  // Bare Material names already used by the app share the same Symbols Rounded font
  // as Quasar's prefixed internal icons; no legacy icon font is required.
  app.config.globalProperties.$q.iconMapFn = (name: string) => {
    if (name === 'none' || name.startsWith('sym_') || !/^[a-z][a-z0-9_]*$/.test(name)) return
    return { icon: `sym_r_${name}` }
  }
})
