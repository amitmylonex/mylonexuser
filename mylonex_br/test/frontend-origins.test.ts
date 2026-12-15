import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { frontendOrigins } from '../src/infrastructure/frontend-origins.js';
import { registerProfileRoutes } from '../src/modules/profile/profile.routes.js';
import { BuyerAccessError } from '../src/modules/auth/access-error.js';
import type { AppConfig } from '../src/config.js';
import type { createSessionVerifier } from '../src/modules/auth/verify-session.js';

test('existing and additional frontends pass preflight and write-origin guards; other origins do not', async () => {
  const existing = 'https://mylonexuser.vercel.app';
  const amplify = 'https://mylonexuser.amplify.app';
  const origins = frontendOrigins({ frontendOrigin: existing, additionalFrontendOrigins: [amplify] } as AppConfig);
  const app = Fastify();
  await app.register(cors, { origin: origins, methods: ['PATCH', 'OPTIONS'] });
  let sessionChecks = 0;
  const session = { applicationUser: async () => { sessionChecks++; throw new BuyerAccessError(401, 'Sign in to continue.'); } } as unknown as ReturnType<typeof createSessionVerifier>;
  await registerProfileRoutes(app, session, origins);
  try {
    for (const origin of [existing, amplify, 'https://untrusted.example', amplify + '.evil.example']) {
      const trusted = origins.includes(origin);
      const preflight = await app.inject({ method: 'OPTIONS', url: '/api/v1/me/profile', headers: { origin, 'access-control-request-method': 'PATCH', 'access-control-request-headers': 'authorization,content-type' } });
      assert.equal(preflight.headers['access-control-allow-origin'], trusted ? origin : undefined);
      const before = sessionChecks;
      const response = await app.inject({ method: 'PATCH', url: '/api/v1/me/profile', headers: { origin }, payload: {} });
      assert.equal(response.statusCode, trusted ? 401 : 403);
      assert.equal(sessionChecks - before, trusted ? 1 : 0);
    }
  } finally { await app.close(); }
});
