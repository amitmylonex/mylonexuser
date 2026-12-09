import { expect, test, type BrowserContext, type Route } from '@playwright/test'
import { buyerId, openBuilder } from './fixture'

function profileFixture() {
  let enabled = false, failSave = false
  const writes: unknown[] = []
  const profile = () => ({ id: buyerId, role: 'BUYER', email: 'phone@example.test', fullName: 'Phone test',
    createdAt: '2026-11-23T00:00:00Z', updatedAt: '2026-12-04T00:00:00Z', avatarUrl: null,
    buyerProfile: { company: 'Fixture', phone: '+12025550123', whatsappConsent: enabled, updatedAt: '2026-12-04T00:00:00Z' } })
  const handler = async (route: Route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/me/profile')) {
      expect(route.request().method()).toBe('PATCH')
      expect(route.request().headers().authorization).toMatch(/^Bearer /)
      const body = route.request().postDataJSON(); writes.push(body)
      expect(Object.keys(body)).toEqual(['whatsappConsent'])
      if (failSave) return route.fulfill({ status: 503, json: { message: 'Fixture save failure' } })
      enabled = body.whatsappConsent
    }
    if (url.pathname.endsWith('/buyer/inquiries')) return route.fulfill({ json: { items: [], totals: { awaiting: 0, quoted: 0 } } })
    return route.fulfill({ json: profile() })
  }
  return { handler, writes, isEnabled: () => enabled, fail: () => { failSave = true } }
}

test('profile visibly enables/disables the existing preference, surviving refresh and a fresh login', async ({ page, browser }) => {
  const server = profileFixture()
  await openBuilder(page)
  await page.route('**/api/v1/**', server.handler)
  await page.goto('/buyer/profile')
  const section = page.getByRole('region', { name: 'WhatsApp notifications', exact: true })
  const checkbox = section.getByRole('checkbox', { name: 'Send me inquiry confirmations and updates on WhatsApp.', exact: true })
  await expect(section).toBeVisible(); await expect(checkbox).not.toBeChecked()
  await expect(section.getByText('Destination mobile number', { exact: true })).toBeVisible()
  expect(server.writes).toHaveLength(0)
  await checkbox.check(); expect(server.isEnabled()).toBe(false)
  await section.getByRole('button', { name: 'Save WhatsApp preference', exact: true }).click()
  await expect(section.getByRole('status')).toHaveText('Your WhatsApp notification preference has been saved.')
  await page.reload(); await expect(checkbox).toBeChecked()
  await page.getByRole('navigation', { name: 'Profile sections' }).getByRole('button', { name: 'Edit profile', exact: true }).click()
  await expect(checkbox).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Send me inquiry confirmations and updates on WhatsApp.', exact: true })).toHaveCount(1)
  const fresh: BrowserContext = await browser.newContext()
  try {
    await fresh.route('**/api/v1/**', server.handler)
    await fresh.route('https://phone-test.invalid/**', async route => {
      const user = { id: buyerId, email: 'phone@example.test', app_metadata: {}, user_metadata: {}, aud: 'authenticated', email_confirmed_at: '2026-11-23T00:00:00Z' }
      const token = [Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url'), Buffer.from(JSON.stringify({ sub: buyerId, exp: 4102444800 })).toString('base64url'), 'fixture'].join('.')
      await route.fulfill({ json: { access_token: token, refresh_token: 'fixture', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user } })
    })
    const loginPage = await fresh.newPage()
    await loginPage.goto('/auth/login')
    await loginPage.getByRole('textbox', { name: 'Email address', exact: true }).fill('phone@example.test')
    await loginPage.getByLabel('Password', { exact: true }).fill('fixture-password')
    await loginPage.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(loginPage).toHaveURL(/\/buyer\/dashboard$/)
    await loginPage.goto('/buyer/profile')
    const freshSection = loginPage.getByRole('region', { name: 'WhatsApp notifications', exact: true })
    await expect(freshSection.getByRole('checkbox')).toBeChecked()
    await freshSection.getByRole('checkbox').uncheck()
    await freshSection.getByRole('button', { name: 'Save WhatsApp preference', exact: true }).click()
    await expect(freshSection.getByRole('status')).toBeVisible()
    await loginPage.reload(); await expect(freshSection.getByRole('checkbox')).not.toBeChecked()
    expect(server.writes).toEqual([{ whatsappConsent: true }, { whatsappConsent: false }])
  } finally { await fresh.close() }
})

test('a failed preference save stays unsaved and reload restores the actual saved value', async ({ page }) => {
  const server = profileFixture(); server.fail()
  await openBuilder(page); await page.route('**/api/v1/**', server.handler); await page.goto('/buyer/profile')
  const section = page.getByRole('region', { name: 'WhatsApp notifications', exact: true })
  await section.getByRole('checkbox').check()
  await section.getByRole('button', { name: 'Save WhatsApp preference', exact: true }).click()
  await expect(section.getByRole('alert')).toContainText('could not be confirmed')
  expect(server.isEnabled()).toBe(false)
  await expect(section.getByText('Notifications off', { exact: true })).toBeVisible()
  await page.reload(); await expect(section.getByRole('checkbox')).not.toBeChecked()
})
