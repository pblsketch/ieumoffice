import { expect, test, type Page } from '@playwright/test'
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
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mdapp.aiPanelOpen'))).toBe('1')

  await page.reload()
  await expect(page.locator('.doc-editor')).toBeVisible()
  await expect(page.locator('.ai-dock')).not.toHaveClass(/collapsed/)
})

/** 예전 열쇠(mdapp.showAi)를 첫 불러오기에만 심는다. openSource 보다 먼저 불러야 먼저 돈다. */
async function seedLegacy(page: Page, value: '0' | '1'): Promise<void> {
  await page.addInitScript((v) => {
    if (sessionStorage.getItem('test:legacy')) return
    sessionStorage.setItem('test:legacy', '1')
    localStorage.setItem('mdapp.showAi', v)
  }, value)
}

test('an existing user whose old key was auto-saved as "1" also starts collapsed once', async ({
  page,
}) => {
  // 예전 구현은 처음 그릴 때 '1' 을 저장했으므로 '1' 은 직접 펼친 기록으로 볼 수 없다
  await seedLegacy(page, '1')
  await openSource(page, false, false, text, null)
  await expect(page.locator('.ai-dock')).toHaveClass(/collapsed/)
  expect(await page.evaluate(() => localStorage.getItem('mdapp.showAi'))).toBeNull()

  // 한 번 펼치면 새 열쇠에 기억하고, 다음 문서는 펼친 채 시작한다
  await page.locator('.ai-rail').click()
  await expect(page.locator('.ai-dock')).not.toHaveClass(/collapsed/)
  await page.reload()
  await expect(page.locator('.doc-editor')).toBeVisible()
  await expect(page.locator('.ai-dock')).not.toHaveClass(/collapsed/)
})

test('an old "0" (the user closed it) carries over to the new key', async ({ page }) => {
  await seedLegacy(page, '0')
  await openSource(page, false, false, text, null)
  await expect(page.locator('.ai-dock')).toHaveClass(/collapsed/)
  expect(await page.evaluate(() => localStorage.getItem('mdapp.aiPanelOpen'))).toBe('0')
  expect(await page.evaluate(() => localStorage.getItem('mdapp.showAi'))).toBeNull()
})

/** 좁은 창: 가로 넘침이 없고, 띠가 한 줄을 지키며, 보이는 AI 단추는 가려지지 않고 눌릴 크기다. */
async function narrowLayout(page: Page) {
  return page.evaluate(() => {
    const band = document.querySelector('.ribbon-body')!
    const tabs = document.querySelector('.ribbon-tabs')!.getBoundingClientRect()
    const rect = band.getBoundingClientRect()
    const targets = [...document.querySelectorAll<HTMLElement>('.ribbon .rb-big.ai-entry, .ai-rail')]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => {
        const r = el.getBoundingClientRect()
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return {
          w: Math.round(r.width),
          h: Math.round(r.height),
          inView: r.left >= 0 && r.right <= window.innerWidth + 0.5,
          reachable: !!hit && el.contains(hit),
        }
      })
    return {
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      bandOverflow: band.scrollWidth - band.clientWidth,
      bandHeight: Math.round(rect.height),
      bandFollowsTabs: Math.round(rect.top) === Math.round(tabs.bottom),
      compact: document.querySelectorAll('.ribbon .rb-big.ai-entry.compact').length,
      targets,
    }
  })
}

for (const open of [false, true]) {
  test(`at the 720px minimum width the band stays one row (panel ${open ? 'open' : 'collapsed'})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 720, height: 900 })
    await openSource(page, false, false, text, open ? '1' : null)
    const dock = expect(page.locator('.ai-dock'))
    if (open) await dock.not.toHaveClass(/collapsed/)
    else await dock.toHaveClass(/collapsed/)
    const layout = await narrowLayout(page)
    expect(layout.pageOverflow).toBeLessThanOrEqual(0)
    expect(layout.bandOverflow).toBeLessThanOrEqual(0)
    expect(layout.bandHeight).toBeLessThanOrEqual(40)
    expect(layout.bandFollowsTabs).toBe(true)
    // 폭이 모자라면 AI 단추가 이름을 감춘다(compact)
    expect(layout.compact).toBeGreaterThan(0)
    expect(layout.targets.length).toBeGreaterThan(0)
    for (const target of layout.targets) {
      expect(target.inView).toBe(true)
      expect(target.reachable).toBe(true)
      expect(target.w).toBeGreaterThanOrEqual(24)
      expect(target.h).toBeGreaterThanOrEqual(24)
    }
  })
}
