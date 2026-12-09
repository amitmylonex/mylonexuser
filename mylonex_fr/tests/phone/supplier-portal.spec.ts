import { test, expect, type Page } from '@playwright/test'
const supplierId = '00000000-0000-4000-8000-000000000021', matchId = '00000000-0000-4000-8000-000000000022'
async function supplierFixture(page: Page, options: { empty?: boolean; error?: boolean; status?: string; delay?: boolean; expired?: boolean } = {}) {
  let response: object | null = null, declined = false, fail = Boolean(options.error), calls = 0
  const supplierProfile = { companyName: 'Disposable Mill', status: options.status || 'APPROVED', city: 'Surat', phone: '+12025550123', dispatchLocation: 'Surat', whatsappConsent: false }
  const account = { id: supplierId, role: 'SUPPLIER', email: 'supplier@example.invalid', fullName: 'Supplier Test', supplierProfile }
  const requirement = { id: '00000000-0000-4000-8000-000000000023', rfqNumber: 'RFQ-TEST-1', fabricName: 'Cotton Twill', quantity: 1000, deliveryPincode: '395001', status: 'approved', specifications: { gsm: '150', composition: 'Cotton' } }
  const match = () => ({ id: matchId, status: declined ? 'REJECTED_BY_SUPPLIER' : 'FORWARDED_TO_SUPPLIER', forwardedAt: '2026-12-04T10:00:00Z', communicationRequest: requirement, response, supplierRejectionReason: declined ? 'Capacity unavailable' : null })
  await page.route('https://phone-test.invalid/**', route => route.fulfill({ json: {} }))
  await page.route('**/api/v1/**', async route => {
    const req = route.request(), url = new URL(req.url()), body = req.method() === 'GET' ? null : req.postDataJSON()
    if (url.pathname.endsWith('/auth/session') || url.pathname.endsWith('/supplier/me')) return route.fulfill({ json: account })
    if (url.pathname.endsWith('/supplier/profile')) {
      if (body) Object.assign(supplierProfile, body)
      return route.fulfill({ json: body ? { message: 'Supplier profile saved.' } : account })
    }
    if (url.pathname.endsWith('/supplier/password')) return route.fulfill({ json: { message: 'Your password has been changed.' } })
    if (url.pathname.endsWith('/quote')) {
      calls++; await new Promise(resolve => setTimeout(resolve, 150))
      response = { ...body, id: 'quote', status: 'PENDING_ADMIN_REVIEW', submissionRevision: 1 }
      return route.fulfill({ status: 201, json: response })
    }
    if (url.pathname.endsWith('/decline')) { declined = true; calls++; return route.fulfill({ json: { message: 'Inquiry declined.' } }) }
    if (url.pathname.endsWith('/inquiries/' + matchId)) return route.fulfill({ json: match() })
    if (url.pathname.endsWith('/supplier/inquiries')) {
      if (options.delay) await new Promise(resolve => setTimeout(resolve, 1500))
      if (options.expired) return route.fulfill({ status: 401, json: { message: 'Sign in to continue.' } })
      if (fail) { fail = false; return route.fulfill({ status: 503, json: { message: 'Inquiry service unavailable' } }) }
      const items = options.empty || url.searchParams.get('q') ? [] : [match()]
      return route.fulfill({ json: { items, filteredTotal: items.length, page: 1, pageSize: 20, totalPages: 1, totals: { total: options.empty ? 0 : 1, pending: response || declined ? 0 : 1, responded: response ? 1 : 0, declined: declined ? 1 : 0 } } })
    }
    return route.fulfill({ json: { items: [], total: 0, totalPages: 1 } })
  })
  await page.addInitScript(({ supplierId }) => {
    const token = [btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), btoa(JSON.stringify({ sub: supplierId, exp: 4102444800 })), 'fixture'].join('.')
    localStorage.setItem('mylonex-buyer-session', JSON.stringify({ access_token: token, refresh_token: 'fixture', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: supplierId, email: 'supplier@example.invalid', app_metadata: {}, user_metadata: {}, aud: 'authenticated' } }))
  }, { supplierId })
  return { calls: () => calls }
}
test('supplier quote persists after refresh and dashboard agrees with list', async ({ page }) => {
  const state = await supplierFixture(page)
  await page.goto('/supplier/dashboard')
  await expect(page.getByText('RFQs Received', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'View Inquiries', exact: true }).click()
  await expect(page.getByText('Cotton Twill', { exact: true })).toBeVisible()
  await page.getByRole('link').filter({ hasText: 'Cotton Twill' }).click()
  await page.getByLabel('Price per meter (INR)').fill('65.50')
  await page.getByLabel('Lead time in days').fill('7')
  await page.getByLabel('Minimum order in meters').fill('100')
  await page.getByLabel('Dispatch location').fill('Surat')
  await page.getByRole('button', { name: 'Submit for approval' }).dblclick()
  await expect(page.getByRole('heading', { name: 'Submitted quote' })).toBeVisible()
  expect(state.calls()).toBe(1)
  await page.reload()
  await expect(page.getByText('Quote Pending', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0)
})
test('supplier decline persists, filters work, genuine empty and retry states are distinct', async ({ page }) => {
  const state = await supplierFixture(page, { error: true })
  await page.goto('/supplier/inquiries')
  await expect(page.getByText('Inquiry service unavailable')).toBeVisible()
  await expect(page.getByText('No production RFQs yet')).toHaveCount(0)
  await page.getByRole('button', { name: /retry|try again/i }).click()
  await page.getByRole('link').filter({ hasText: 'Cotton Twill' }).click()
  await page.getByRole('button', { name: 'Decline inquiry' }).click()
  await page.getByLabel('Reason', { exact: true }).fill('Capacity unavailable')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Confirm decline' }).click()
  await expect(page.getByText('You declined this inquiry: Capacity unavailable')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Declined', { exact: true })).toBeVisible()
  expect(state.calls()).toBe(1)
  await page.goto('/supplier/inquiries')
  await page.getByLabel('Search RFQs').fill('unmatched')
  await expect(page.getByText('No matching RFQs', { exact: true })).toBeVisible()
})
test('mobile supplier navigation, account controls and catalog/orders empty states work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await supplierFixture(page, { empty: true })
  await page.goto('/supplier/inquiries')
  await expect(page.getByText('No production RFQs yet', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Open main menu' }).click()
  await page.getByRole('link', { name: 'Account', exact: true }).click()
  await page.getByLabel('Contact name').fill('Updated Supplier')
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('Supplier profile saved.')).toBeVisible()
  await page.goto('/supplier/catalog'); await expect(page.getByText('No catalog listings yet')).toBeVisible()
  await page.goto('/supplier/orders'); await expect(page.getByText('No orders yet', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
test('pending supplier sees account status rather than an invented empty inbox', async ({ page }) => {
  await supplierFixture(page, { status: 'PENDING' })
  await page.goto('/supplier/inquiries')
  await expect(page.getByText('Your supplier account is pending approval.')).toBeVisible()
  await expect(page.getByText('No production RFQs yet')).toHaveCount(0)
})
test('inquiry loading never renders a false empty state and expired API sessions return to login', async ({ page }) => {
  await supplierFixture(page, { delay: true })
  await page.goto('/supplier/inquiries')
  await expect(page.getByText('Loading…', { exact: true })).toBeVisible()
  await expect(page.getByText('No production RFQs yet')).toHaveCount(0)
  await expect(page.getByText('Cotton Twill', { exact: true })).toBeVisible()
  await page.route('**/api/v1/supplier/inquiries**', route => route.fulfill({ status: 401, json: { message: 'Sign in to continue.' } }))
  await page.route('**/api/v1/auth/session', route => route.fulfill({ status: 401, json: { message: 'Your session expired. Please sign in again.' } }))
  await page.reload()
  await expect(page).toHaveURL(/\/auth\/login/)
})
test('Admin recovery links open the password form and do not expose tokens after verification', async ({ page }) => {
  const token = [btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), btoa(JSON.stringify({ sub: supplierId, exp: 4102444800 })), 'fixture'].join('.')
  await page.route('https://phone-test.invalid/**', route => {
    if (route.request().url().includes('/verify')) return route.fulfill({ json: { access_token: token, refresh_token: 'fixture', expires_in: 3600, token_type: 'bearer', user: { id: supplierId, email: 'supplier@example.invalid', aud: 'authenticated', app_metadata: {}, user_metadata: {} } } })
    if (route.request().url().includes('/user')) return route.fulfill({ json: { id: supplierId, email: 'supplier@example.invalid', aud: 'authenticated', app_metadata: {}, user_metadata: {} } })
    return route.fulfill({ json: {} })
  })
  await page.goto('/auth/confirm?type=recovery&token_hash=disposable-test-hash&next=/auth/reset-password')
  await expect(page.getByLabel('New password', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/auth\/reset-password$/)
  await page.getByLabel('New password', { exact: true }).fill('Disposable-password-29')
  await page.getByLabel('Confirm password', { exact: true }).fill('Disposable-password-29')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Save password', exact: true }).click()
  await expect(page.getByText('Password saved.', { exact: false })).toBeVisible()
})
