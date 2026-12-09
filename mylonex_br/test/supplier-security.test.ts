import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { BuyerAccessError } from '../src/modules/auth/access-error.js';
import { registerRfqRoutes } from '../src/modules/rfqs/routes.js';
import { registerSupplierAccountRoutes } from '../src/modules/suppliers/account.routes.js';
import { registerSupplierWorkspace } from '../src/modules/suppliers/workspace.routes.js';
import { privateRequirementText, requireSupplier, supplierFilter } from '../src/modules/suppliers/inquiries.js';
const id = '00000000-0000-4000-8000-000000000001';
test('every supplier API rejects missing sessions and buyer identities before data access', async () => {
  for (const role of ['missing', 'BUYER']) {
    const app = Fastify();
    const session: any = { applicationUser: async () => {
      if (role === 'missing') throw new BuyerAccessError(401, 'Sign in to continue.');
      return { account: { id, role }, db: new Proxy({}, { get() { throw new Error('Unauthorized database access'); } }) };
    } };
    await registerRfqRoutes(app, session);
    await registerSupplierAccountRoutes(app, session, 'http://localhost:5173');
    await registerSupplierWorkspace(app, session);
    try {
      for (const [method, path] of [['GET', '/supplier/inquiries'], ['GET', `/supplier/inquiries/${id}`], ['POST', `/supplier/inquiries/${id}/quote`], ['POST', `/supplier/inquiries/${id}/decline`], ['GET', '/supplier/profile'], ['PATCH', '/supplier/profile'], ['POST', '/supplier/password'], ['GET', '/supplier/catalog'], ['PATCH', `/supplier/catalog/${id}`], ['GET', '/supplier/orders'], ['POST', `/supplier/orders/${id}/status`]]) {
        const result = await app.inject({ method: method as any, url: '/api/v1' + path, ...(method !== 'GET' ? { payload: {} } : {}) });
        assert.equal(result.statusCode, role === 'missing' ? 401 : 403, `${method} ${path}`);
      }
    } finally { await app.close(); }
  }
});
test('supplier visibility is ownership-scoped, explicitly forwarded and independent of RFQ origin', () => {
  const filter = JSON.stringify(supplierFilter(id));
  assert.ok(filter.includes(id)); assert.ok(filter.includes('FORWARDED_TO_SUPPLIER'));
  assert.ok(!filter.includes('PENDING_ADMIN_REVIEW')); assert.ok(!filter.includes('origin'));
  const text = privateRequirementText('Cotton twill; email buyer@example.invalid; phone +91 98765 43210; https://private.example/contact');
  for (const secret of ['buyer@example.invalid', '98765', 'private.example']) assert.ok(!text.includes(secret));
  assert.ok(text.includes('Cotton twill'));
});
test('missing, pending, suspended, paused, removed and deleted profiles fail closed for marketplace APIs', async () => {
  for (const status of [null, 'PENDING', 'SUSPENDED', 'PAUSED', 'REMOVED', 'DELETED']) {
    const db: any = { supplierProfile: { findUnique: async () => status ? { id, status } : null } };
    await assert.rejects(requireSupplier(db, id), (error: any) => [403, 409].includes(error.status));
  }
});
