import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { PrismaClient } from '@prisma/client';
import { registerRfqRoutes } from '../src/modules/rfqs/routes.js';
import { createSessionVerifier } from '../src/modules/auth/verify-session.js';
import { registerWhatsAppWebhook } from '../src/modules/rfqs/whatsapp/inbound.js';
import { recordBuyerDelivery, buyerTemplate, normalizeBuyerPhone, runBuyerAcknowledgement, sendBuyerTemplate, startBuyerDeliveryWorker } from '../src/modules/rfqs/whatsapp/buyer-delivery.js';
import { enqueueBuyerAcknowledgement } from '../src/modules/rfqs/buyer-acknowledgement.js';

const url = process.env.RFQ_TEST_DATABASE_URL;
test('normal RFQ endpoints queue one buyer receipt, independently of matching and supplier approval', { skip: !url }, async () => {
  assert.equal(new URL(url!).hostname, '127.0.0.1');
  assert.ok(new URL(url!).pathname.endsWith('_test'));
  const db = new PrismaClient({ datasourceUrl: url }), app = Fastify();
  const buyerId = randomUUID(), supplierId = randomUUID();
  const savedEnv = { ...process.env };
  try {
    await db.user.create({ data: { id: buyerId, role: 'BUYER', email: buyerId + '@example.test',
      buyerProfile: { create: { phone: '+12025550123', whatsappConsent: true } } } });
    await db.user.create({ data: { id: supplierId, role: 'SUPPLIER', email: supplierId + '@example.test',
      supplierProfile: { create: { companyName: 'Ack Fixture Mill', status: 'APPROVED' } } } });
    await registerRfqRoutes(app, createSessionVerifier({ db, publicClient: () => ({ auth: { getUser: async () => ({
      data: { user: { id: buyerId, email: buyerId + '@example.test', email_confirmed_at: 'yes' } }, error: null,
    }) } }) } as unknown as Parameters<typeof createSessionVerifier>[0]));
    await registerWhatsAppWebhook(app, db);
    const call = (path: string, payload?: object) => app.inject({ url: '/api/v1' + path,
      method: payload ? 'POST' : 'GET', headers: { authorization: 'Bearer fixture' }, payload });
    const inquiry = { fabricStructure: 'woven', materialType: 'pure', pureFiber: 'Hemp', customFabricName: 'Ack fixture',
      gsm: 140, width: '58 inches', weaveType: 'Jacquard', fabricState: 'dyed', colorInfo: 'Navy', dyeMethod: 'piece_dyed',
      dyeColorType: 'reactive', endUse: 'Shirting', selectedPath: 'production', quantity: 1500,
      deliveryPincode: '400001', deliveryCountry: 'India', deliveryState: 'Maharashtra', deliveryCity: 'Mumbai',
      productionCycle: 'made_to_order', contactPhone: '+91 98765 43210', certifications: [] };
    const batch = (count: number) => ({ idempotencyKey: randomUUID(), lines: Array.from({ length: count }, () => ({ lineId: randomUUID(), inquiry })) });
    const one = batch(1);
    const concurrent = await Promise.all([call('/buyer/inquiries/batch', one), call('/buyer/inquiries/batch', one)]);
    assert.equal(concurrent[0].statusCode, 200, concurrent[0].body);
    assert.deepEqual(concurrent[0].json(), concurrent[1].json());
    const receipt = concurrent[0].json().data;
    const job = await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: receipt.batchId } });
    assert.equal((await db.communicationRequest.findUniqueOrThrow({ where: { id: receipt.lines[0].inquiryId } })).contactPhone, '+919876543210');
    assert.equal(job.status, 'QUEUED'); assert.equal(job.recipient, '12025550123');
    assert.deepEqual(job.rfqNumbers, [receipt.lines[0].rfqNumber]);
    assert.equal(await db.buyerAcknowledgement.count({ where: { buyerId } }), 1);
    const overseas = batch(1);
    overseas.lines[0].inquiry = { ...inquiry, contactPhone: '+44 20 7946 0018' };
    const overseasResponse = await call('/buyer/inquiries/batch', overseas);
    assert.equal(overseasResponse.statusCode, 200, overseasResponse.body);
    const overseasRfq = await db.communicationRequest.findUniqueOrThrow({ where: { id: overseasResponse.json().data.lines[0].inquiryId } });
    assert.equal(overseasRfq.contactPhone, '+442079460018');
    assert.equal((overseasRfq.specPayload as { data: { deliveryCountry: string } }).data.deliveryCountry, 'India');
    const listed = (await call('/buyer/inquiries')).json().items.find((row: { id: string }) => row.id === receipt.lines[0].inquiryId);
    assert.equal(listed.status, 'pending'); assert.equal(listed.matchCount, 0); assert.equal(listed.quoteCount, 0); assert.equal(listed.forwardedCount, 0);
    const many = await call('/buyer/inquiries/batch', batch(2)); assert.equal(many.statusCode, 200, many.body);
    const savedContacts = await db.communicationRequest.findMany({ where: { id: { in: many.json().data.lines.map((line: { inquiryId: string }) => line.inquiryId) } }, select: { contactPhone: true } });
    assert.deepEqual(savedContacts.map(row => row.contactPhone), ['+919876543210', '+919876543210']);
    const manyJob = await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: many.json().data.batchId } });
    process.env.WHATSAPP_TEMPLATE_NAME = 'fixture_buyer_ack';
    assert.match(buyerTemplate(manyJob).components[0].parameters[0].text, /^2 inquiries: RFQ-/);
    assert.deepEqual(manyJob.rfqNumbers, many.json().data.lines.map((line: { rfqNumber: string }) => line.rfqNumber));
    let sends = 0;
    await Promise.all([runBuyerAcknowledgement(db, job.id, async () => { sends++; return { status: 'ACCEPTED', messageId: 'fixture-' + job.id }; }),
      runBuyerAcknowledgement(db, job.id, async () => { sends++; return { status: 'ACCEPTED', messageId: 'fixture-' + job.id }; })]);
    assert.equal(sends, 1);
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: job.id } })).status, 'ACCEPTED');
    // A provider timeout is never retried, even by a second worker invocation.
    await runBuyerAcknowledgement(db, manyJob.id, async () => { sends++; throw new Error('timeout'); });
    await runBuyerAcknowledgement(db, manyJob.id, async () => { sends++; return { status: 'FAILED', code: 'UNEXPECTED' }; });
    assert.equal(sends, 2);
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: manyJob.id } })).status, 'UNCERTAIN');
    // Signed callback reconciles an uncertain send by opaque job ID, including response-loss races.
    process.env.WHATSAPP_ENABLED = 'true'; process.env.WHATSAPP_APP_SECRET = 'fixture-secret'; process.env.WHATSAPP_PHONE_NUMBER_ID = 'fixture-phone';
    const body = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: 'fixture-phone' },
      statuses: [{ id: 'fixture-message-' + manyJob.id, status: 'delivered', timestamp: '1796313600', biz_opaque_callback_data: manyJob.id }] } }] }] });
    const webhook = await app.inject({ method: 'POST', url: '/api/v1/whatsapp/webhook', payload: body,
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'fixture-secret').update(body).digest('hex') } });
    assert.equal(webhook.statusCode, 200, webhook.body);
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: manyJob.id } })).status, 'DELIVERED');
    await recordBuyerDelivery(db, { id: 'fixture-message-' + manyJob.id, status: 'sent' });
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: manyJob.id } })).status, 'DELIVERED');
    const before = await db.buyerAcknowledgement.count({ where: { buyerId } });
    const rollbackRfq = 'ROLLBACK-' + randomUUID();
    await assert.rejects(db.$transaction(async tx => {
      await tx.communicationRequest.create({ data: { buyerId, rfqNumber: rollbackRfq, buyerMessage: 'fixture', fabricName: 'fixture',
        quantity: 100, deliveryPincode: '400001', autoRoutedTo: 'ADMIN', routingReason: 'fixture', anonymizedBuyerReference: 'fixture', specPayload: {} } });
      await enqueueBuyerAcknowledgement(tx, randomUUID(), buyerId, [rollbackRfq]);
      throw new Error('rollback');
    }));
    assert.equal(await db.communicationRequest.count({ where: { rfqNumber: rollbackRfq } }), 0);
    assert.equal(await db.buyerAcknowledgement.count({ where: { buyerId } }), before);
    const invalid = batch(2); invalid.lines[1].inquiry = { ...inquiry, quantity: -1 };
    assert.equal((await call('/buyer/inquiries/batch', invalid)).statusCode, 400);
    assert.equal(await db.buyerAcknowledgement.count({ where: { buyerId } }), before);
    for (const [data, expected] of [[{ whatsappConsent: false }, 'SKIPPED_NO_CONSENT'], [{ whatsappConsent: true, phone: null }, 'SKIPPED_INVALID_PHONE']] as const) {
      await db.buyerProfile.update({ where: { userId: buyerId }, data });
      const response = await call('/buyer/inquiries/batch', batch(1));
      assert.equal(response.statusCode, 200, response.body);
      assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: response.json().data.batchId } })).status, expected);
    }
    await db.buyerProfile.update({ where: { userId: buyerId }, data: { phone: '+12025550123', whatsappConsent: true } });
    const failure = await call('/buyer/inquiries/batch', batch(1));
    await runBuyerAcknowledgement(db, failure.json().data.batchId, async () => ({ status: 'FAILED', code: 'FIXTURE_REJECTED' }));
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: failure.json().data.batchId } })).status, 'FAILED');
    assert.equal((await call('/buyer/inquiries/' + failure.json().data.lines[0].inquiryId)).json().status, 'pending');
    const retryResponse = await call('/buyer/inquiries/batch', batch(1));
    const retryId = retryResponse.json().data.batchId;
    let attempts = 0;
    for (let i = 0; i < 4; i++) {
      await db.buyerAcknowledgement.updateMany({ where: { id: retryId, status: 'QUEUED' }, data: { nextAttemptAt: new Date(0) } });
      await runBuyerAcknowledgement(db, retryId, async () => { attempts++; return { status: 'RETRY', code: '429' }; });
    }
    assert.equal(attempts, 3);
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: retryId } })).status, 'FAILED');
    const revoked = await call('/buyer/inquiries/batch', batch(1));
    await db.buyerProfile.update({ where: { userId: buyerId }, data: { whatsappConsent: false } });
    await runBuyerAcknowledgement(db, revoked.json().data.batchId, async () => { assert.fail('Revoked consent must not send'); });
    assert.equal((await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: revoked.json().data.batchId } })).status, 'SKIPPED_PREFERENCE_CHANGED');
    await db.buyerProfile.update({ where: { userId: buyerId }, data: { whatsappConsent: true } });
    const supplier = await db.supplierProfile.findUniqueOrThrow({ where: { userId: supplierId } });
    const fabric = await db.supplierCatalog.create({ data: { supplierId: supplier.id, fabricName: 'Ack Fabric', gsm: 140, widthInches: 58,
      weaveType: 'twill', productionCycle: 'made_to_order', minimumOrderQuantity: 100, pricePerMeter: 50 } });
    const quick = { idempotencyKey: randomUUID(), selectedPath: 'production', fabricId: fabric.id, quantity: 100, deliveryPincode: '400001', contactPhone: '+12025550123' };
    const quickResponses = await Promise.all([call('/buyer/inquiries/from-fabric', quick), call('/buyer/inquiries/from-fabric', quick)]);
    assert.equal(quickResponses[0].statusCode, 201, quickResponses[0].body); assert.deepEqual(quickResponses[0].json(), quickResponses[1].json());
    assert.equal(await db.buyerAcknowledgement.count({ where: { id: quickResponses[0].json().id } }), 1);
    assert.equal(await db.communicationRequestMatch.count({ where: { communicationRequest: { buyerId }, status: 'FORWARDED_TO_SUPPLIER' } }), 0);
    const matches = await db.communicationRequestMatch.findMany({ where: { communicationRequest: { buyerId } }, select: { id: true } });
    assert.equal(await db.whatsAppWebhookEvent.count({ where: { id: { in: matches.map(match => 'outbound:supplier-rfq:' + match.id) } } }), 0);
  } finally {
    process.env = savedEnv;
    await app.close(); await db.user.deleteMany({ where: { id: { in: [buyerId, supplierId] } } }); await db.$disconnect();
  }
});

test('Meta adapter maps saved references and treats transport/5xx as uncertain', async () => {
  const env = { ...process.env }, originalFetch = globalThis.fetch;
  try {
    Object.assign(process.env, { WHATSAPP_ACCESS_TOKEN: 'fixture-token', WHATSAPP_PHONE_NUMBER_ID: 'fixture-phone',
      WHATSAPP_GRAPH_API_VERSION: 'v27.0', WHATSAPP_TEMPLATE_NAME: 'fixture_buyer_ack', WHATSAPP_TEMPLATE_LANGUAGE: 'en' });
    const job = { id: randomUUID(), rfqNumbers: ['RFQ-fixture-1'], recipient: '12025550123' } as Parameters<typeof sendBuyerTemplate>[0];
    globalThis.fetch = async (_url, init) => {
      const payload = JSON.parse(init?.body as string); assert.equal(payload.template.components[0].parameters[0].text, 'RFQ-fixture-1');
      assert.equal(payload.biz_opaque_callback_data, job.id); assert.equal(payload.to, job.recipient);
      return Response.json({ messages: [{ id: 'fixture-wamid' }] });
    };
    assert.deepEqual(await sendBuyerTemplate(job), { status: 'ACCEPTED', messageId: 'fixture-wamid' });
    for (const [status, expected] of [[400, 'FAILED'], [429, 'RETRY'], [500, 'UNCERTAIN']] as const) {
      globalThis.fetch = async () => Response.json({ error: { code: 123 } }, { status });
      assert.equal((await sendBuyerTemplate(job)).status, expected);
    }
    globalThis.fetch = async () => { throw new Error('timeout'); };
    assert.equal((await sendBuyerTemplate(job)).status, 'UNCERTAIN');
    process.env.WHATSAPP_TEMPLATE_NAME = 'hello_world'; assert.equal((await sendBuyerTemplate(job)).status, 'FAILED');
    process.env.WHATSAPP_TEMPLATE_NAME = 'fixture_buyer_ack';
    const large = buyerTemplate({ rfqNumbers: Array.from({ length: 200 }, (_, i) => 'RFQ-20261204-' + String(i).padStart(4, '0')) }).components[0].parameters[0].text;
    assert.ok(large.length < 1024); assert.match(large, /^200 inquiries:/); assert.match(large, /more/);
    assert.equal(normalizeBuyerPhone('9876543210'), '919876543210'); assert.equal(normalizeBuyerPhone(null), null);
  } finally { process.env = env; globalThis.fetch = originalFetch; }
});

test('worker starts when enabled and closes cleanly', async () => {
  const original = process.env.WHATSAPP_ENABLED, app = Fastify(); let polls = 0;
  try {
    process.env.WHATSAPP_ENABLED = 'true';
    startBuyerDeliveryWorker(app, { buyerAcknowledgement: { findMany: async () => { polls++; return []; } } } as unknown as PrismaClient);
    await new Promise(resolve => setTimeout(resolve, 1100)); assert.ok(polls > 0);
    await app.close(); const count = polls;
    await new Promise(resolve => setTimeout(resolve, 1100)); assert.equal(polls, count);
  } finally { if (original === undefined) delete process.env.WHATSAPP_ENABLED; else process.env.WHATSAPP_ENABLED = original; await app.close(); }
});
