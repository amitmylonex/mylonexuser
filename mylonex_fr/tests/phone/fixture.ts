import { expect, type Page } from '@playwright/test'
export const buyerId = '00000000-0000-4000-8000-000000000010'
export const draftKey = 'mylonex-rfq-builder-v1:' + buyerId
export async function openBuilder(page: Page, phone: string | null = null, destination?: object, ready = false, lineCount = 1) {
  // Real React route and controls; all network traffic stays in local test fixtures.
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    const profile = { id: buyerId, role: 'BUYER', email: 'phone@example.test', fullName: 'Phone test', buyerProfile: { company: 'Fixture', phone } }
    if (url.pathname.endsWith('/auth/session') || url.pathname.endsWith('/me')) return route.fulfill({ json: profile })
    return route.fulfill({ json: { data: [] } })
  })
  await page.route('https://phone-test.invalid/**', route => route.fulfill({ json: {} }))
  await page.addInitScript(({ buyerId, draftKey, destination, ready, lineCount }) => {
    const token = [btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), btoa(JSON.stringify({ sub: buyerId, exp: 4102444800 })), 'fixture'].join('.')
    localStorage.setItem('mylonex-buyer-session', JSON.stringify({ access_token: token, refresh_token: 'fixture', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: buyerId, email: 'phone@example.test', app_metadata: {}, user_metadata: {}, aud: 'authenticated' } }))
    if (destination && !localStorage.getItem(draftKey)) {
      const line = { id: '00000000-0000-4000-8000-000000000011', blend: '100% Cotton',
        blendRows: [{ id: 'fibre-0', fibre: 'Cotton', percentage: '100' }],
        draft: ready ? { fabricStructure: 'woven', selectedPath: 'production', gsm: 120, weaveType: 'Poplin', width: '58 inches', fabricState: 'rfd', quantity: 3000, productionCycle: 'ready_stock', endUse: 'Shirting' } : { fabricStructure: 'woven', selectedPath: 'production' },
        colours: [], unsureColours: false, finish: '', weaveDetail: '', count: '', construction: '', warnings: [], original: '' }
      localStorage.setItem(draftKey, JSON.stringify({ lines: Array.from({ length: lineCount }, (_, i) => ({ ...line, id: '00000000-0000-4000-8000-' + String(100 + i).padStart(12, '0') })), destination, pending: null, result: null }))
    }
  }, { buyerId, draftKey, destination, ready, lineCount })
  await page.goto('/buyer/inquiries/new')
  await expect(page.getByRole('heading', { name: 'Deliver to', exact: true })).toBeVisible()
}

