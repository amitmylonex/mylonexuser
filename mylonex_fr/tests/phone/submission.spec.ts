import { expect, test, type Page } from '@playwright/test'
import { buyerId, draftKey, openBuilder } from './fixture'

const destination = { deliveryCountry: 'India', deliveryState: 'Maharashtra', deliveryCity: 'Mumbai', deliveryPincode: '400001', contactPhone: '+919876543210' }
const batchId = '00000000-0000-4000-8000-000000000020'
const inquiryId = '00000000-0000-4000-8000-000000000030'
function result(body: { lines: { lineId: string }[] }) {
  return { batchId, lines: body.lines.map((line, i) => ({ lineId: line.lineId, inquiryId: inquiryId.slice(0, -2) + String(30 + i), rfqNumber: 'RFQ-fixture-' + (i + 1) })),
    dispatch: { claimed: body.lines.length, completed: body.lines.length, failed: 0 } }
}
async function prepare(page: Page) { await openBuilder(page, null, destination, true) }

test('slow save locks the form, suppresses duplicates, focuses success and highlights saved inquiries', async ({ page }) => {
  await prepare(page)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let requests = 0
  await page.route('**/api/v1/buyer/inquiries/batch', async route => {
    requests++; await gate; await route.fulfill({ json: { data: result(route.request().postDataJSON()) } })
  })
  const send = page.getByRole('button', { name: 'Send 1 inquiry', exact: true })
  const sendElement = await send.elementHandle()
  await send.click()
  await expect(page.getByRole('dialog', { name: 'Submitting your RFQ…' })).toBeVisible()
  await sendElement!.dispatchEvent('click')
  await expect(page.locator('input[aria-label="Contact phone number"]')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').screenshot({ path: 'test-results/rfq-submission-loading.png' })
  release()
  const success = page.getByRole('dialog', { name: 'Your RFQ is submitted' })
  await expect(success).toBeVisible()
  await expect(success.getByRole('link', { name: 'View inquiries', exact: true })).toBeFocused()
  await expect(success.getByText('RFQ-fixture-1', { exact: true })).toBeVisible()
  expect(requests).toBe(1)
  await success.screenshot({ path: 'test-results/rfq-submission-success.png' })
  await page.reload()
  await expect(success).toBeVisible()
  expect(requests).toBe(1)
  const row = { id: inquiryId, rfqNumber: 'RFQ-fixture-1', fabricName: 'Fixture Cotton', status: 'pending', createdAt: new Date().toISOString(), quantity: 100,
    deliveryPincode: '400001', matchCount: 0, quoteCount: 0, forwardedCount: 0, isFabricQuickRfq: false }
  await page.route('**/api/v1/buyer/inquiries?*', async route => {
    const focused = new URL(route.request().url()).searchParams.has('submission')
    await route.fulfill({ json: { items: focused ? [row] : [], filteredTotal: focused ? 1 : 0, page: 1, pageSize: focused ? 200 : 20,
      totals: { total: 50, withQuotes: 0, withoutQuotes: 50, awaiting: 50, quoted: 0, closed: 0, quick: 0 } } })
  })
  await success.getByRole('link', { name: 'View inquiries', exact: true }).click()
  await expect(page).toHaveURL(/\/buyer\/inquiries$/)
  await expect(page.getByRole('heading', { name: 'Your RFQ submission was saved' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Newly submitted inquiries' }).getByText('Under Review', { exact: true })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search by RFQ ID or fabric name' }).fill('other')
  await expect(page.getByRole('list', { name: 'Newly submitted inquiries' }).getByRole('link', { name: 'RFQ-fixture-1' })).toBeVisible()
})

test('a lost response retries the original payload and key; validation errors restore editing', async ({ page }) => {
  await prepare(page)
  const bodies: unknown[] = []
  await page.route('**/api/v1/buyer/inquiries/batch', async route => {
    bodies.push(route.request().postDataJSON())
    if (bodies.length === 1) return route.abort('failed')
    return route.fulfill({ json: { data: result(route.request().postDataJSON()) } })
  })
  await page.getByRole('button', { name: 'Send 1 inquiry', exact: true }).click()
  const retry = page.getByRole('button', { name: 'Retry safely / check result', exact: true })
  await expect(retry).toBeEnabled()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await retry.click()
  await expect(page.getByRole('dialog', { name: 'Your RFQ is submitted' })).toBeVisible()
  expect(bodies[0]).toEqual(bodies[1])
  await page.getByRole('button', { name: 'Create another RFQ', exact: true }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  expect(JSON.parse(await page.evaluate(key => localStorage.getItem(key)!, draftKey)).pending).toBeNull()
})

test('confirmed save survives localStorage failure using a session receipt on mobile with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce' })
  await prepare(page)
  await page.route('**/api/v1/buyer/inquiries/batch', async route => {
    await page.evaluate(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function(key, value) { if (this === localStorage) throw new Error('fixture storage full'); return original.call(this, key, value) }
    })
    await route.fulfill({ json: { data: result(route.request().postDataJSON()) } })
  })
  await page.getByRole('button', { name: 'Send 1 inquiry', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Your RFQ is submitted' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'View inquiries', exact: true })).toBeVisible()
  expect(await page.evaluate(id => !!sessionStorage.getItem('mylonex-rfq-receipt:' + id), buyerId)).toBe(true)
  expect(await page.locator('.rfq-submission-dialog').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('validation rejection leaves the saved draft editable with its error', async ({ page }) => {
  await prepare(page)
  await page.route('**/api/v1/buyer/inquiries/batch', route => route.fulfill({ status: 400, json: { error: { message: 'Review delivery details.' } } }))
  await page.getByRole('button', { name: 'Send 1 inquiry', exact: true }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Contact phone number' })).toBeEditable()
  await expect(page.getByRole('alert').filter({ hasText: 'Review delivery details.' })).toBeVisible()
})

test('a larger batch shows all saved references in a keyboard-scrollable success dialog', async ({ page }) => {
  await openBuilder(page, null, destination, true, 25)
  await page.route('**/api/v1/buyer/inquiries/batch', route => route.fulfill({ json: { data: result(route.request().postDataJSON()) } }))
  await page.getByRole('button', { name: 'Send 25 inquiries', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '25 inquiries submitted' })).toBeVisible()
  const references = page.getByRole('list', { name: 'Saved RFQ references' })
  await expect(references.getByRole('listitem')).toHaveCount(25)
  expect(await references.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await references.focus(); await page.keyboard.press('End')
  await expect(page.getByRole('link', { name: 'View inquiries', exact: true })).toHaveAttribute('href', '/buyer/inquiries')
})

test('failure of both browser stores still shows saved success and requires persisting before navigation', async ({ page }) => {
  await prepare(page)
  await page.route('**/api/v1/buyer/inquiries/batch', async route => {
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('fixture storage unavailable') } })
    await route.fulfill({ json: { data: result(route.request().postDataJSON()) } })
  })
  await page.getByRole('button', { name: 'Send 1 inquiry', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Your RFQ is submitted' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry saving confirmation', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'View inquiries', exact: true })).toHaveCount(0)
})
