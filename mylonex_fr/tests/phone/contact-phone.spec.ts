import { expect, test } from '@playwright/test'

import { openBuilder } from './fixture'

test('blank India default, international paste, invalid number, keyboard country selection and reload', async ({ page }) => {
  await openBuilder(page)
  const phone = page.getByRole('textbox', { name: 'Contact phone number' })
  await expect(page.getByRole('button', { name: 'Contact phone country: India +91' })).toBeVisible()
  await expect(phone).toHaveValue('')
  await phone.fill('9876543210')
  await expect(phone).toHaveValue('9876543210')
  await expect(phone).toHaveAttribute('aria-invalid', 'false')
  await phone.fill('+919876543210')
  await expect(phone).toHaveValue('9876543210')
  await page.getByRole('button', { name: 'Contact phone country: India +91' }).click()
  const search = page.getByRole('combobox', { name: 'Search phone countries or calling codes' })
  await search.fill('United Kingdom'); await search.press('Enter')
  await expect(page.getByRole('button', { name: 'Contact phone country: United Kingdom +44' })).toBeVisible()
  await phone.fill('20'); await expect(phone).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText('Enter a valid number for United Kingdom (+44).')).toBeVisible()
  await phone.fill('2079460018'); await expect(phone).toHaveAttribute('aria-invalid', 'false')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Contact phone country: United Kingdom +44' })).toBeVisible()
  await expect(phone).toHaveValue('2079460018')
  await page.getByRole('button', { name: 'Contact phone country: United Kingdom +44' }).click()
  await search.fill('+1'); await expect(page.getByRole('option', { name: 'Canada +1', exact: true })).toBeVisible(); await search.press('ArrowDown'); await search.press('Escape')
  await expect(page.getByRole('button', { name: 'Contact phone country: United Kingdom +44' })).toBeFocused()
})

test('profile prefill splits international number, mobile layout and shared-code draft country survive reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openBuilder(page, '+442079460018')
  await expect(page.getByRole('button', { name: 'Contact phone country: United Kingdom +44' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Contact phone number' })).toHaveValue('2079460018')
  await page.getByRole('button', { name: 'Contact phone country: United Kingdom +44' }).click()
  const search = page.getByRole('combobox', { name: 'Search phone countries or calling codes' })
  await search.fill('Canada'); await search.press('Enter')
  await page.getByRole('textbox', { name: 'Contact phone number' }).fill('4165550123')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Contact phone country: Canada +1' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Contact phone number' })).toHaveValue('4165550123')
  await page.locator('.phone-field').screenshot({ path: 'test-results/contact-phone-mobile.png' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('saved international draft submits one prefix on every line through the normal RFQ form', async ({ page }) => {
  await openBuilder(page, '+12025550123', { deliveryCountry: 'India', deliveryState: 'Maharashtra', deliveryCity: 'Mumbai', deliveryPincode: '400001', contactPhone: '+442079460018' }, true)
  const phone = page.getByRole('textbox', { name: 'Contact phone number' })
  await expect(phone).toHaveValue('2079460018')
  await phone.fill('+919876543210')
  await page.getByRole('button', { name: 'Duplicate line 1', exact: true }).click()
  const submitted = new Promise<Record<string, unknown>>(resolve => {
    page.route('**/api/v1/buyer/inquiries/batch', async route => {
      const body = route.request().postDataJSON()
      resolve(body)
      await route.fulfill({ json: { data: { batchId: '00000000-0000-4000-8000-000000000020', lines: body.lines.map((line: { lineId: string }, index: number) => ({ lineId: line.lineId, inquiryId: '00000000-0000-4000-8000-' + String(index + 30).padStart(12, '0'), rfqNumber: 'RFQ-fixture-' + index })), dispatch: { claimed: body.lines.length, completed: body.lines.length, failed: 0 } } } })
    })
  })
  await page.getByRole('button', { name: 'Send 2 inquiries', exact: true }).click()
  const body = await submitted as { lines: { inquiry: { contactPhone: string; deliveryCountry: string } }[] }
  expect(body.lines.map(line => line.inquiry.contactPhone)).toEqual(['+919876543210', '+919876543210'])
  expect(body.lines[0].inquiry.deliveryCountry).toBe('India')
  await expect(page.getByRole('heading', { name: '2 inquiries submitted', exact: true })).toBeVisible()
})
