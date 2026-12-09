import { expect, test } from '@playwright/test'
import { buyerId } from './fixture'

for (const checked of [false, true]) for (const verification of ['email', 'immediate']) {
  test(`registration consent ${checked ? 'checked' : 'unchecked'} persists through ${verification} to Profile`, async ({ page }) => {
    let saved = false, submitted: Record<string, unknown> | undefined
    const user = { id: buyerId, email: 'registration@example.test', email_confirmed_at: '2026-12-04T00:00:00Z', app_metadata: {}, user_metadata: {}, aud: 'authenticated' }
    const accessToken = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'), Buffer.from(JSON.stringify({ sub: buyerId, exp: 4102444800 })).toString('base64url'), 'fixture'].join('.')
    const profile = () => ({ id: buyerId, email: user.email, fullName: 'Registration Fixture', role: 'BUYER', avatarUrl: null,
      createdAt: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T00:00:00Z',
      buyerProfile: { company: 'Fixture', phone: '+919876543210', whatsappConsent: saved, updatedAt: '2026-12-04T00:00:00Z' } })
    await page.route('https://phone-test.invalid/**', route => route.fulfill({ json: user }))
    await page.route('**/api/v1/**', async route => {
      const url = new URL(route.request().url())
      if (url.pathname.endsWith('/buyer/signup')) {
        submitted = route.request().postDataJSON(); saved = submitted!.whatsappConsent as boolean
        return route.fulfill({ status: verification === 'email' ? 202 : 201, json: verification === 'email' ? { status: 'confirmation_required' }
          : { status: 'signed_in', accessToken, refreshToken: 'fixture-refresh' } })
      }
      if (url.pathname.endsWith('/buyer/inquiries')) return route.fulfill({ json: { items: [], totals: { awaiting: 0, quoted: 0 } } })
      return route.fulfill({ json: profile() })
    })
    await page.goto('/auth/signup')
    const checkbox = page.getByRole('checkbox', { name: 'Send me inquiry confirmations and updates from MyloNex on WhatsApp.', exact: true })
    await expect(checkbox).not.toBeChecked(); await expect(checkbox).not.toHaveAttribute('required')
    await expect(page.getByText('You can change this anytime in Profile.', { exact: true })).toBeVisible()
    expect(await checkbox.evaluate(el => !!(document.querySelector('input[name="phone"]')!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
    await page.getByRole('textbox', { name: 'Full name', exact: true }).fill('Registration Fixture')
    await page.getByRole('textbox', { name: 'Company name', exact: true }).fill('Fixture')
    await page.getByRole('textbox', { name: 'Phone number', exact: true }).fill('+919876543210')
    await page.getByRole('textbox', { name: 'Company email address', exact: true }).fill(user.email)
    await page.getByLabel('Password', { exact: true }).fill('fixture-password')
    await page.getByRole('checkbox', { name: /I agree to the/ }).check()
    if (checked) await checkbox.check()
    await page.getByRole('button', { name: 'Create account', exact: true }).click()
    if (verification === 'email') {
      await expect(page.getByRole('heading', { name: 'Check your email', exact: true })).toBeVisible()
      expect(submitted?.whatsappConsent).toBe(checked)
      await page.goto('/auth/callback#' + new URLSearchParams({ access_token: accessToken, refresh_token: 'fixture-refresh', type: 'signup' }))
    }
    await expect(page).toHaveURL(/\/buyer\/dashboard$/)
    expect(submitted?.whatsappConsent).toBe(checked)
    expect(submitted).not.toHaveProperty('whatsappConsentAt'); expect(submitted).not.toHaveProperty('whatsappConsentSource')
    await page.goto('/buyer/profile')
    const preference = page.getByRole('region', { name: 'WhatsApp notifications', exact: true }).getByRole('checkbox')
    await expect(preference).toBeChecked({ checked })
    await page.reload(); await expect(preference).toBeChecked({ checked })
  })
}
