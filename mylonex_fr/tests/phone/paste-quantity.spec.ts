import { expect, test } from '@playwright/test'
import { openBuilder, draftKey } from './fixture'

const paragraph = 'We need 2,500 metres of olive green 3/1 twill for trousers. Composition is 98% cotton and 2% elastane, fabric weight is 240 GSM, and finished width is 56 inches. Yarn count is 20s × 16s and construction is 108 × 56 EPI/PPI. Please quote for piece-dyed fabric with a peach finish. Delivery to Pune, Maharashtra, PIN 411001.'
for (const mode of ['local', 'ai', 'fallback']) {
  test(`paste paragraph applies 2500 metres through ${mode} extraction without inventing production cycle`, async ({ page }) => {
    await openBuilder(page)
    await page.route('**/api/v1/buyer/inquiries/extract-text', async route => {
      expect(route.request().postDataJSON().text).toBe(paragraph)
      if (mode === 'fallback') return route.fulfill({ status: 503, json: {} })
      const fabrics = [{ source: paragraph, fields: [{ field: 'quantity', value: '2500 m', sourcePhrases: ['2,500 metres'], interpretation: 'explicit' }], yarns: [], alternatives: [], issues: [] }]
      return route.fulfill({ json: { data: { mode: 'ai-assisted', fabrics, proposals: fabrics } } })
    })
    await page.getByRole('button', { name: 'Paste lines', exact: true }).click()
    await page.getByRole('textbox', { name: 'Your fabric list', exact: true }).fill(paragraph)
    await page.getByRole('button', { name: mode === 'local' ? 'Read lines' : 'Read requirements with AI', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Review 1 draft line', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Add 1 draft lines', exact: true }).click()
    await expect(page.getByRole('spinbutton', { name: /Quantity required/i })).toHaveValue('2500')
    await expect(page.getByRole('complementary', { name: 'Your RFQ' }).getByText('2,500 m', { exact: true })).toBeVisible()
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).lines[0].draft.productionCycle, draftKey)).toBeUndefined()
    const cycles = page.getByRole('group', { name: /Production cycle/ })
    await expect(cycles.locator('button[aria-pressed="true"]')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Send 1 inquiry', exact: true })).toBeDisabled()
    await page.reload()
    await expect(page.getByRole('spinbutton', { name: /Quantity required/i })).toHaveValue('2500')
  })
}
