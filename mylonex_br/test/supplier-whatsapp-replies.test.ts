import test from 'node:test';
import assert from 'node:assert/strict';
import { processFlowReply } from '../src/modules/rfqs/whatsapp/inbound.js';
import { createSupplierQuoteFlowToken } from '../src/modules/rfqs/whatsapp/whatsapp-flow-token.js';
import { runSupplierReply, supplierPhone } from '../src/modules/rfqs/whatsapp/supplier-replies.js';

test('invalid verified Flow submission queues exactly one fresh form and does not save a quote', async () => {
  const original = process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_APP_SECRET = 'test-signing-key';
  try {
    const jobs: any[] = []; const seen = new Set(); let quoted = false;
    const tx: any = { whatsAppWebhookEvent: {
      createMany: async ({ data }: any) => { const row = data[0]; if (seen.has(row.id)) return { count: 0 }; seen.add(row.id); jobs.push(row); return { count: 1 }; },
      update: async () => {},
    }, communicationRequestMatch: { findFirst: async () => ({ supplier: { phone: '9876543210', phoneCountryCode: '+91' }, communicationRequest: { quantity: 100, rfqNumber: 'RFQ-20261209-0001' } }) },
    communicationRequestResponse: { create: async () => { quoted = true; } } };
    const db: any = { $transaction: async (fn: any) => fn(tx) };
    const message = { id: 'incoming', from: '919876543210', type: 'interactive', interactive: { nfm_reply: {
      flow_token: createSupplierQuoteFlowToken('match', 'supplier', 'request'), response_json: { price_per_m: '10', price_validity: 'forever' },
    } } };
    assert.equal(await processFlowReply(db, message), false);
    assert.equal(await processFlowReply(db, message), false);
    assert.equal(quoted, false);
    const replies = jobs.filter(j => j.eventType === 'supplier-reply');
    assert.equal(replies.length, 1);
    assert.equal(JSON.parse(replies[0].error).correction, true);
    assert.match(JSON.parse(replies[0].error).text, /was not saved/);
    assert.equal(await processFlowReply(db, { ...message, id: 'spoof', from: '12025550123' }), false);
    assert.equal(jobs.filter(j => j.eventType === 'supplier-reply').length, 1);
  } finally { if (original === undefined) delete process.env.WHATSAPP_APP_SECRET; else process.env.WHATSAPP_APP_SECRET = original; }
});

test('reply worker claims once, sends correction with signed Flow, and preserves original invitation', async () => {
  const keys = ['WHATSAPP_ACCESS_TOKEN','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_GRAPH_API_VERSION','WHATSAPP_SUPPLIER_RFQ_TEMPLATE','WHATSAPP_SUPPLIER_RFQ_FLOW_BUTTON_INDEX','WHATSAPP_APP_SECRET'];
  const previous = keys.map(k => process.env[k]);
  Object.assign(process.env, { WHATSAPP_ACCESS_TOKEN: 'test', WHATSAPP_PHONE_NUMBER_ID: '123', WHATSAPP_GRAPH_API_VERSION: 'v27.0', WHATSAPP_SUPPLIER_RFQ_TEMPLATE: 'rfq_new_enquiry', WHATSAPP_SUPPLIER_RFQ_FLOW_BUTTON_INDEX: '2', WHATSAPP_APP_SECRET: 'test' });
  try {
    const job = { status: 'QUEUED', createdAt: new Date(), error: JSON.stringify({ matchId: 'match', text: 'Correct your quote', correction: true }) };
    const match = { id: 'match', supplierId: 'supplier', communicationRequestId: 'request', quoteDeadlineAt: new Date(Date.now() + 3600000), response: null,
      supplier: { companyName: 'Mill', phone: '+919876543210' }, communicationRequest: { rfqNumber: 'RFQ-20261209-0001', fabricName: 'Cotton', quantity: 1000, status: 'approved' } };
    const db: any = { whatsAppWebhookEvent: { findFirst: async () => job.status === 'QUEUED' ? job : null,
      updateMany: async ({ data }: any) => { Object.assign(job, data); return { count: 1 }; } }, communicationRequestMatch: { findFirst: async () => match } };
    const sent: any[] = [];
    const send: any = async (_url: string, request: any) => { sent.push(JSON.parse(request.body)); return { ok: true, json: async () => ({ messages: [{ id: 'accepted' }] }) }; };
    await runSupplierReply(db, 'job', send); await runSupplierReply(db, 'job', send);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].template.components[1].parameters[0].action.flow_token.startsWith('v1.'), true);
    assert.equal(job.status, 'PROCESSED');
  } finally { keys.forEach((k, i) => { if (previous[i] === undefined) delete process.env[k]; else process.env[k] = previous[i]; }); }
});
test('supplier phone normalization accepts recorded India country labels', () => {
  assert.equal(supplierPhone('9876543210', 'India'), '919876543210');
  assert.equal(supplierPhone('+12025550123'), '12025550123');
});
