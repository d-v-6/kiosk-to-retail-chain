import { expect, type Locator } from '@playwright/test'

/** Visibility can precede the end of QDialog's scale transition. Wait for its
 * lifecycle and stable bounds before comparing rendered rects to client sizes. */
export async function waitForDialogGeometry(target:Locator):Promise<void> {
  await expect(target).toBeVisible()
  await expect.poll(() => target.evaluate(async element => {
    function snapshot():string | null {
      const dialog = element.closest('.q-dialog')
      const inner = element.closest('.q-dialog__inner')
      if (!dialog || !inner || dialog.querySelector('[class*="-enter-active"], [class*="-leave-active"], .q-dialog__inner--animating') || getComputedStyle(inner).transform !== 'none') return null
      const geometry = [inner, element, element.querySelector('table')].filter((value):value is Element => value !== null).map(value => {
        const bounds = value.getBoundingClientRect()
        return [bounds.x, bounds.y, bounds.width, bounds.height, value.clientWidth, value.clientHeight, value.scrollWidth, value.scrollHeight]
      })
      return geometry.every(value => value[2]! > 0 && value[3]! > 0) ? JSON.stringify(geometry) : null
    }
    let previous = snapshot()
    if (previous === null) return false
    // Sample consecutive rendered frames, rather than adding a full poll
    // interval to every settled dialog in a long interaction scenario.
    for (let frame=0; frame<2; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      const current = snapshot()
      if (current === null || current !== previous) return false
      previous = current
    }
    return true
  })).toBe(true)
}
