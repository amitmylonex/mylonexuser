import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

// Explicit opt-in only. Real browser + HTTP + disposable PostgreSQL; Auth is a
// fixture verifier restricted to the newly seeded users, never real Supabase.
const url = process.env.SUPPLIER_TEST_DATABASE_URL
test.skip(!url, 'Requires an isolated loopback supplier test database')
test('browser and real database preserve Admin forwarding and buyer release gates', async ({ page, browser }, testInfo) => {
  const target = new URL(url!)
  if (target.hostname !== '127.0.0.1' || target.port !== '55439' || !target.pathname.endsWith('_test')) throw new Error('Disposable database required')
  const { PrismaClient } = await import('../../../mylonex_br/node_modules/@prisma/client/default.js')
  const { PrismaClient: AdminClient } = await import('../../../../MylonexAdmin/adminbr/node_modules/@prisma/client/default.js')
  const { default: Fastify } = await import('../../../mylonex_br/node_modules/fastify/fastify.js')
  const { registerBuyerAuth } = await import('../../../mylonex_br/src/modules/auth/routes.js')
  const { createSessionVerifier } = await import('../../../mylonex_br/src/modules/auth/verify-session.js')
  const { registerRfqRoutes } = await import('../../../mylonex_br/src/modules/rfqs/routes.js')
  const { registerProfileRoutes } = await import('../../../mylonex_br/src/modules/profile/profile.routes.js')
  const { seedRfqFixture } = await import('../../../mylonex_br/test/rfq-fixture.js')
  const { decideMatch } = await import('../../../../MylonexAdmin/adminbr/src/modules/rfqs/matching/match-decision.service.js')
  const { decide: reviewQuote } = await import('../../../../MylonexAdmin/adminbr/src/modules/quotes/quote.service.js')
  const db = new PrismaClient({ datasourceUrl: url }), adminDb = new AdminClient({ datasourceUrl: url })
  const app = Fastify()
  let ids: Record<string, string> = {}
  const buyerPage = await browser.newPage()
  try {
    const fixture = await seedRfqFixture(db); ids = fixture.ids
    const token = (id: string) => [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'), Buffer.from(JSON.stringify({ sub: id, exp: 4102444800 })).toString('base64url'), 'fixture'].join('.')
    const services = { db, admin: { storage: { from: () => ({}) } } as any, publicClient: () => ({ auth: { getUser: async (value: string) => {
      const id = Object.values(ids).find(id => token(id) === value)
      return { data: { user: id ? { id, email: Object.keys(ids).find(key => ids[key] === id) + '@rfq.example', email_confirmed_at: 'confirmed', app_metadata: {}, user_metadata: {} } : null }, error: null }
    } } }) } as any
    app.addHook('onRequest', async (req, reply) => {
      reply.header('Access-Control-Allow-Origin', 'http://127.0.0.1:5179')
      reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS')
      if (req.method === 'OPTIONS') return reply.code(204).send()
    })
    app.options('/*', async (_req, reply) => reply.code(204).send())
    await registerBuyerAuth(app, 'http://127.0.0.1:5179', services)
    await registerRfqRoutes(app, createSessionVerifier(services))
    await registerProfileRoutes(app, createSessionVerifier(services), 'http://127.0.0.1:5179')
    await app.listen({ host: '127.0.0.1', port: 5180 })
    async function session(page: Page, id: string, role: string) {
      await page.route('https://phone-test.invalid/**', route => route.fulfill({ json: {} }))
      await page.addInitScript(({ id, token, role }) => localStorage.setItem('mylonex-buyer-session', JSON.stringify({ access_token: token, refresh_token: 'fixture', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id, email: role + '@rfq.example', aud: 'authenticated', app_metadata: {}, user_metadata: {} } })), { id, token: token(id), role })
    }
    const headers = { Authorization: 'Bearer ' + token(ids.buyer) }
    const create = async () => {
      const result = await page.request.post('http://127.0.0.1:5180/api/v1/buyer/inquiries/from-fabric', { headers, data: {
        idempotencyKey: randomUUID(), selectedPath: 'production', fabricId: fixture.fabricId, quantity: 100, deliveryPincode: '395001', contactPhone: '+12025550123',
      } })
      expect(result.status()).toBe(201)
      return result.json()
    }
    const rfq = await create()
    const match = await db.communicationRequestMatch.findFirstOrThrow({ where: { communicationRequestId: rfq.id } })
    await session(page, ids.supplier, 'supplier')
    await page.goto('/supplier/inquiries')
    await expect(page.getByText('No production RFQs yet', { exact: true })).toBeVisible()
    await decideMatch(match.id, 'forward', ids.admin, 'Browser test explicit forwarding', adminDb)
    await page.reload()
    await page.getByRole('link').filter({ hasText: 'Fixture Twill' }).click()
    await page.getByLabel('Price per meter (INR)').fill('61.50')
    await page.getByLabel('Lead time in days').fill('7')
    await page.getByLabel('Minimum order in meters').fill('100')
    await page.getByLabel('Dispatch location').fill('Surat')
    await page.getByRole('button', { name: 'Submit for approval' }).click()
    await expect(page.getByRole('heading', { name: 'Submitted quote' })).toBeVisible()
    await page.reload()
    await expect(page.getByText('Quote Pending', { exact: true })).toBeVisible()
    const quote = await db.communicationRequestResponse.findUniqueOrThrow({ where: { requestMatchId: match.id } })
    expect(quote.status).toBe('PENDING_ADMIN_REVIEW')
    await session(buyerPage, ids.buyer, 'buyer')
    await buyerPage.goto('http://127.0.0.1:5179/buyer/inquiries/' + rfq.id)
    await expect(buyerPage.getByText('No quotes have been released yet.')).toBeVisible()
    await reviewQuote(quote.id, 'approve', {}, ids.admin, adminDb, async () => ({ state: 'DISABLED_FOR_TEST' }) as any)
    await buyerPage.reload()
    await expect(buyerPage.getByRole('heading', { name: '₹61.5 per meter' })).toBeVisible()
    const other = await page.request.get('http://127.0.0.1:5180/api/v1/supplier/inquiries/' + match.id, { headers: { Authorization: 'Bearer ' + token(ids.other) } })
    expect(other.status()).toBe(404)
    const second = await create()
    const decline = await db.communicationRequestMatch.findFirstOrThrow({ where: { communicationRequestId: second.id } })
    await decideMatch(decline.id, 'forward', ids.admin, undefined, adminDb)
    await page.goto('/supplier/inquiries/' + decline.id)
    await page.getByRole('button', { name: 'Decline inquiry' }).click()
    await page.getByLabel('Reason', { exact: true }).fill('Capacity unavailable')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Confirm decline' }).click()
    await page.reload()
    await expect(page.getByText('You declined this inquiry: Capacity unavailable')).toBeVisible()
    expect((await db.communicationRequestMatch.findUniqueOrThrow({ where: { id: decline.id } })).status).toBe('REJECTED_BY_SUPPLIER')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/supplier/inquiries')
    await expect(page.getByText('2 RFQs · Page 1 of 1')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: testInfo.outputPath('supplier-inquiries-mobile.png'), fullPage: true })
  } finally {
    await buyerPage.close(); await app.close()
    await adminDb.user.deleteMany({ where: { id: { in: Object.values(ids) } } })
    await db.$disconnect(); await adminDb.$disconnect()
  }
})
