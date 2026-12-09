import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { PrismaClient } from '@prisma/client';
import { signupSchema } from '../src/modules/auth/signup.schema.js';
import { registerBuyerAuth } from '../src/modules/auth/routes.js';
import { registerProfileRoutes } from '../src/modules/profile/profile.routes.js';
import { createSessionVerifier } from '../src/modules/auth/verify-session.js';
import { enqueueBuyerAcknowledgement } from '../src/modules/rfqs/buyer-acknowledgement.js';
import { runBuyerAcknowledgement } from '../src/modules/rfqs/whatsapp/buyer-delivery.js';

const fields = { email: 'registration@example.test', password: 'fixture-password', fullName: 'Fixture Buyer', company: 'Fixture Mill', phone: '+91 98765 43210', agreedToTerms: true };
test('registration defaults consent off and strictly validates boolean, number and buyer-only fields', () => {
  assert.equal(signupSchema.parse(fields).whatsappConsent, false);
  for (const value of [true, false]) assert.equal(signupSchema.parse({ ...fields, whatsappConsent: value }).whatsappConsent, value);
  assert.equal(signupSchema.parse(fields).phone, '+919876543210');
  for (const whatsappConsent of ['true', 1, null, {}]) assert.equal(signupSchema.safeParse({ ...fields, whatsappConsent }).success, false);
  for (const phone of ['123', '+11111111111', '+9191919876543210', '+919876543210 ext 4']) {
    assert.equal(signupSchema.safeParse({ ...fields, phone, whatsappConsent: false }).success, false);
  }
  for (const extra of [{ role: 'SUPPLIER' }, { role: 'ADMIN' }, { whatsappConsentSource: 'registration' }, { whatsappConsentAt: new Date().toISOString() }]) {
    assert.equal(signupSchema.safeParse({ ...fields, ...extra }).success, false);
  }
});

const url = process.env.RFQ_TEST_DATABASE_URL;
test('registration intent carries consent through confirmation and interrupted creation without overwriting existing preferences', { skip: !url }, async () => {
  assert.equal(new URL(url!).hostname, '127.0.0.1'); assert.ok(new URL(url!).pathname.endsWith('_test'));
  const db = new PrismaClient({ datasourceUrl: url }), app = Fastify();
  type AuthUser = { id: string; email: string; email_confirmed_at?: string; identities: object[]; user_metadata: Record<string, unknown>; app_metadata: Record<string, unknown> };
  const users = new Map<string, AuthUser>(); let interrupt = false, signups = 0, instant = false;
  const serviceDb = new Proxy(db, { get(target, prop) {
    if (prop === '$transaction') return (...args: unknown[]) => { if (interrupt) { interrupt = false; throw new Error('fixture interrupted write'); } return (db.$transaction as Function).apply(db, args); };
    const value = Reflect.get(target, prop); return typeof value === 'function' ? value.bind(target) : value;
  } });
  const services = { db: serviceDb,
    admin: { auth: { admin: {
      getUserById: async (id: string) => ({ data: { user: users.get(id) }, error: null }),
      updateUserById: async (id: string, data: { app_metadata: object }) => { const user = users.get(id)!; Object.assign(user.app_metadata, data.app_metadata); return { data: { user }, error: null }; },
    } }, storage: { from: () => ({}) } },
    publicClient: () => ({ auth: {
      signUp: async (input: { email: string; options: { data: Record<string, unknown> } }) => {
        signups++;
        const existing = [...users.values()].find(user => user.email === input.email);
        if (existing) return { data: { user: { ...existing, identities: [] }, session: null }, error: null };
        const user: AuthUser = { id: randomUUID(), email: input.email, identities: [{}], user_metadata: input.options.data, app_metadata: {} };
        if (instant) user.email_confirmed_at = new Date().toISOString();
        users.set(user.id, user); return { data: { user, session: instant ? { access_token: user.id, refresh_token: 'fixture' } : null }, error: null };
      },
      getUser: async (token: string) => ({ data: { user: users.get(token) || null }, error: null }),
    } }),
  } as unknown as Parameters<typeof registerBuyerAuth>[2];
  try {
    await registerBuyerAuth(app, 'http://localhost:5173', services);
    await registerProfileRoutes(app, createSessionVerifier(services), 'http://localhost:5173');
    for (const invalid of [{ ...fields, whatsappConsent: 'true' }, { ...fields, phone: '123' }, { ...fields, role: 'SUPPLIER' }]) {
      assert.equal((await app.inject({ method: 'POST', url: '/api/v1/buyer/signup', payload: invalid })).statusCode, 400);
    }
    assert.equal(signups, 0);
    for (const choice of [true, false, undefined]) {
      const payload = { ...fields, email: randomUUID() + '@example.test', ...(choice === undefined ? {} : { whatsappConsent: choice }) };
      instant = choice === false;
      interrupt = choice === true; // The opted-in case must recover from server-managed metadata later.
      const signup = await app.inject({ method: 'POST', url: '/api/v1/buyer/signup', payload });
      assert.equal(signup.statusCode, choice === true ? 500 : instant ? 201 : 202, signup.body);
      const user = [...users.values()].find(user => user.email === payload.email)!;
      const intent = user.app_metadata.mylonex_buyer_signup as Record<string, unknown>;
      assert.equal(intent.whatsappConsent, choice ?? false);
      assert.equal(intent.whatsappConsentSource, 'registration');
      assert.equal(typeof intent.whatsappConsentAt === 'string', choice === true);
      const headers = { authorization: 'Bearer ' + user.id };
      assert.equal((await app.inject({ url: '/api/v1/me', headers })).statusCode, instant ? 200 : 401);
      user.email_confirmed_at = new Date().toISOString();
      user.user_metadata.whatsappConsent = !(choice ?? false); // Editable metadata must not override trusted intent.
      assert.equal((await app.inject({ method: 'POST', url: '/api/v1/auth/session', headers })).statusCode, 200);
      const profile = await app.inject({ url: '/api/v1/me', headers });
      assert.equal(profile.statusCode, 200, profile.body);
      assert.equal(profile.json().buyerProfile.whatsappConsent, choice ?? false);
      const saved = await db.buyerProfile.findUniqueOrThrow({ where: { userId: user.id } });
      assert.equal(saved.phone, '+919876543210'); assert.equal(saved.whatsappConsentSource, 'registration');
      assert.equal(saved.whatsappConsentAt?.toISOString() || null, intent.whatsappConsentAt);
      const jobId = randomUUID();
      await db.$transaction(tx => enqueueBuyerAcknowledgement(tx, jobId, user.id, ['RFQ-registration-fixture']));
      const job = await db.buyerAcknowledgement.findUniqueOrThrow({ where: { id: jobId } });
      assert.equal(job.status, choice ? 'QUEUED' : 'SKIPPED_NO_CONSENT');
      let sends = 0;
      await runBuyerAcknowledgement(db, jobId, async () => { sends++; return { status: 'ACCEPTED', messageId: 'fixture-' + jobId }; });
      assert.equal(sends, choice ? 1 : 0); // Simulated provider only.
      await app.inject({ method: 'PATCH', url: '/api/v1/me/profile', headers, payload: { whatsappConsent: !saved.whatsappConsent } });
      await app.inject({ method: 'POST', url: '/api/v1/auth/session', headers });
      await app.inject({ method: 'POST', url: '/api/v1/buyer/signup', payload });
      const unchanged = await db.buyerProfile.findUniqueOrThrow({ where: { userId: user.id } });
      assert.equal(unchanged.whatsappConsent, !saved.whatsappConsent);
      assert.equal(unchanged.whatsappConsentSource, 'profile');
    }
  } finally { await app.close(); await db.user.deleteMany({ where: { id: { in: [...users.keys()] } } }); await db.$disconnect(); }
});
