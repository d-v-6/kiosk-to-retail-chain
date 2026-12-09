import type { RouteRecordRaw } from 'vue-router'
const routes: RouteRecordRaw[] = [{ path: '/', component: () => import('../pages/game-page.vue') }]
export default routes
