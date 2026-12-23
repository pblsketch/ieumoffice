import { expect, test } from '@playwright/test'
import { openSource } from './helpers'

/**
 * A first document shows its body first (올킷 report AKR-20261215-01): the AI
 * panel waits on its rail, the toolbar is two short rows (quick access + one
 * band with the AI entries as small buttons), and one press opens the panel,
 * which the next load remembers.
 */
const text = '# Minutes\n\nThe body comes first.\n\n- one\n- two\n'

test.use({ viewport: { width: 1100, height: 1500 } })

test('a first document opens with the AI panel collapsed and the body under two short rows', async ({
  page,
}) => {
  await openSource(page, false, false, text, null)
  await expect(page.locator('.ai-dock')).toHaveClass(/collapsed/)

  const layout = await page.evaluate(() => {
    const rect = (sel: string) => document.querySelector(sel)!.getBoundingClientRect()
    const tabs = rect('.ribbon-tabs')
    const band = rect('.ribbon-body')
    const dock = rect('.ai-dock')
    const firstBlock = document.querySelector('.ProseMirror > *')!.getBoundingClientRect()
    const entries = [...document.querySelectorAll('.ribbon .rb-big.ai-entry')].map(
      (el) => el.getBoundingClientRect().height,
    )
    return {
      bandFollowsTabs: Math.round(band.top) === Math.round(tabs.bottom),
      ribbonBottom: Math.round(band.bottom),
      bodyShare: (window.innerWidth - dock.width) / window.innerWidth,
      firstBlockTop: Math.round(firstBlock.top),
      entries,
    }
  })
  // two rows: the band sits right under the quick-access row and nothing wraps below it
  expect(layout.bandFollowsTabs).toBe(true)
  expect(layout.ribbonBottom).toBeLessThanOrEqual(82)
  expect(layout.firstBlockTop).toBeLessThanOrEqual(130)
  expect(layout.bodyShare).toBeGreaterThanOrEqual(0.7)
  expect(layout.entries.length).toBe(5)
  for (const h of layout.entries) expect(h).toBeLessThanOrEqual(26)
})

test('one press opens the panel and the next load remembers it', async ({ page }) => {
  await openSource(page, false, false, text, null)
  await page.locator('.ribbon .rb-big.ai-entry').first().click()
  await expect(page.locator('.ai-dock')).not.toHaveClass(/collapsed/)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mdapp.showAi'))).toBe('1')

  await page.reload()
  await expect(page.locator('.doc-editor')).toBeVisible()
  await expect(page.locator('.ai-dock')).not.toHaveClass(/collapsed/)
})
