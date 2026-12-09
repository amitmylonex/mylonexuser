import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { PrismaClient } from '@prisma/client';
import { createSessionVerifier } from '../src/modules/auth/verify-session.js';
import { registerProfileRoutes } from '../src/modules/profile/profile.routes.js';
import { registerRfqRoutes } from '../src/modules/rfqs/routes.js';
import { runBuyerAcknowledgement } from '../src/modules/rfqs/whatsapp/buyer-delivery.js';

const url = process.env.RFQ_TEST_DATABASE_URL;
test('authenticated saved profile preference persists across sessions and governs only new RFQs', { skip: !url }, async () => {
  assert.equal(new URL(url!).hostname, '127.0.0.1'); assert.ok(new URL(url!).pathname.endsWith('_test'));
  const db = new PrismaClient({ datasourceUrl: url }), id = randomUUID();
  const makeApp = async () => {
    const app = Fastify();
    const session = createSessionVerifier({ db,
      admin: { storage: { from: () => ({}) } },
      publicClient: () => ({ auth: { getUser: async (token: string) => ({ data: { user: token === 'fixture' ? { id, email: id + '@example.test', email_confirmed_at: 'yes' } : null }, error: null }) } }),
    } as unknown as Parameters<typeof createSessionVerifier>[0]);
    await registerProfileRoutes(app, session, 'http://localhost:5173'); await registerRfqRoutes(app, session);
    return app;
  };
  let app = await makeApp();
  const request = (method: 'GET' | 'PATCH' | 'POST', path: string, payload?: object) => app.inject({ method, url: '/api/v1' + path, headers: { authorization: 'Bearer fixture' }, payload });
  try {
    await db.user.create({ data: { id, role: 'BUYER', email: id + '@example.test', buyerProfile: { create: { phone: '+12025550123' } } } });
    assert.equal((await request('GET', '/me')).json().buyerProfile.whatsappConsent, false);
    assert.equal((await app.inject({ method: 'PATCH', url: '/api/v1/me/profile', payload: { whatsappConsent: true } })).statusCode, 401);
    for (const payload of [{ whatsappConsent: 'true' }, { whatsappConsent: true, userId: 'other-buyer' }]) {
      assert.equal((await request('PATCH', '/me/profile', payload)).statusCode, 400);
    }
    const inquiry = { fabricStructure: 'woven', materialType: 'pure', pureFiber: 'Cotton', gsm: 140, width: '58 inches',
      weaveType: 'Jacquard', fabricState: 'rfd', endUse: 'Shirting', selectedPath: 'production', quantity: 1500,
      deliveryPincode: '400001', deliveryCountry: 'India', deliveryState: 'Maharashtra', deliveryCity: 'Mumbai',
      productionCycle: 'made_to_order', contactPhone: '+919876543210', certifications: [] };
    const submit = () => request('POST', '/buyer/inquiries/batch', { idempotencyKey: randomUUID(), lines: [{ lineId: randomUUID(), inquiry }] });
    const skipped = await submit(); assert.equal(skipped.statusCode, 200, skipped.body);
    const skippedId = skipped.json().data.batchId;
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: skippedId } })).status, 'SKIPPED_NO_CONSENT');
    const enabled = await request('PATCH', '/me/profile', { whatsappConsent: true }); assert.equal(enabled.statusCode, 200, enabled.body);
    assert.equal(enabled.json().buyerProfile.whatsappConsent, true);
    await app.close(); app = await makeApp(); // New verifier/session, same persisted database.
    assert.equal((await request('GET', '/me')).json().buyerProfile.whatsappConsent, true);
    const created = await submit(); assert.equal(created.statusCode, 200, created.body);
    const job = await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: created.json().data.batchId } });
    assert.equal(job.status, 'QUEUED'); assert.equal(job.recipient, '12025550123');
    assert.equal((await request('PATCH', '/me/profile', { whatsappConsent: false })).json().buyerProfile.whatsappConsent, false);
    let sends = 0;
    await runBuyerAcknowledgement(db, job.id, async () => { sends++; return { status: 'ACCEPTED', messageId: 'fixture-only' }; });
    assert.equal(sends, 0);
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: job.id } })).status, 'SKIPPED_PREFERENCE_CHANGED');
    const disabled = await submit(); assert.equal(disabled.statusCode, 200, disabled.body);
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: disabled.json().data.batchId } })).status, 'SKIPPED_NO_CONSENT');
    await request('PATCH', '/me/profile', { whatsappConsent: true });
    await runBuyerAcknowledgement(db, skippedId, async () => { sends++; return { status: 'ACCEPTED', messageId: 'fixture-only' }; });
    assert.equal(sends, 0); // Enabling preference never requeues a historical skip.
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: skippedId } })).status, 'SKIPPED_NO_CONSENT');
    assert.equal(await db.communicationRequestMatch.count({ where: { communicationRequest: { buyerId: id }, status: 'FORWARDED_TO_SUPPLIER' } }), 0);
  } finally { await app.close(); await db.user.deleteMany({ where: { id } }); await db.$disconnect(); }
});
