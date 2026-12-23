import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import bcrypt from 'bcryptjs';
import type { PrismaClient } from '@prisma/client';
import { localAuthService, LOCKOUT_MS, MAX_FAILED_ATTEMPTS, REUSE_GRACE_MS } from '../src/modules/auth/local/service.js';
import { registerLocalAuthRoutes } from '../src/modules/auth/local/routes.js';
import { createSessionVerifier } from '../src/modules/auth/verify-session.js';
import { hashRefreshToken, isLocalAccessToken, signAccessToken, verifyAccessToken } from '../src/modules/auth/local/tokens.js';
import { isBcryptHash, verifyPassword } from '../src/modules/auth/local/passwords.js';

const SECRET = 'test-secret-that-is-at-least-32-bytes-long';
const PASSWORD = 'correct horse battery';

type Credential = { userId: string; email: string; passwordHash: string; emailConfirmedAt: Date | null; sessionVersion: number;
  failedAttempts: number; lockedUntil: Date | null };
type Refresh = { id: string; userId: string; tokenHash: string; sessionVersion: number; expiresAt: Date; revokedAt: Date | null };

// Minimal in-memory stand-in for the Prisma calls the service makes.
function fakeDb(options: { confirmed?: boolean; hash?: string; noCredential?: boolean } = {}) {
  const users = new Map([['user-1', { id: 'user-1', email: 'buyer@example.com', role: 'BUYER', fullName: 'Buyer One' }],
    ['user-2', { id: 'user-2', email: 'new@example.com', role: 'BUYER', fullName: 'New Buyer' }]]);
  const credentials = new Map<string, Credential>(options.noCredential ? [] : [['user-1', {
    userId: 'user-1', email: 'buyer@example.com', passwordHash: options.hash ?? bcrypt.hashSync(PASSWORD, 4),
    emailConfirmedAt: options.confirmed === false ? null : new Date('2026-01-01'), sessionVersion: 1, failedAttempts: 0, lockedUntil: null,
  }]]);
  const refresh = new Map<string, Refresh>();
  const withUser = (c: Credential) => ({ ...c, user: users.get(c.userId)! });
  const apply = <T extends object>(row: T, data: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(data)) {
      (row as Record<string, unknown>)[key] = value && typeof value === 'object' && 'increment' in value
        ? (row as Record<string, number>)[key] + (value as { increment: number }).increment : value;
    }
    return row;
  };
  const db = {
    authCredential: {
      findUnique: async ({ where }: { where: { email?: string; userId?: string } }) => {
        const found = [...credentials.values()].find(c => (where.email ? c.email === where.email : c.userId === where.userId));
        return found ? withUser(found) : null;
      },
      update: async ({ where, data }: { where: { userId: string }; data: Record<string, unknown> }) =>
        apply(credentials.get(where.userId)!, data),
      create: async ({ data }: { data: Omit<Credential, 'sessionVersion' | 'failedAttempts' | 'lockedUntil'> }) => {
        const row = { sessionVersion: 1, failedAttempts: 0, lockedUntil: null, ...data };
        credentials.set(row.userId, row); return row;
      },
    },
    authRefreshToken: {
      create: async ({ data }: { data: Refresh }) => { refresh.set(data.id, { ...data, revokedAt: null }); return data; },
      findUnique: async ({ where }: { where: { tokenHash: string } }) => {
        const found = [...refresh.values()].find(r => r.tokenHash === where.tokenHash);
        return found ? { ...found, credential: withUser(credentials.get(found.userId)!) } : null;
      },
      updateMany: async ({ where, data }: { where: Partial<Refresh>; data: Record<string, unknown> }) => {
        const rows = [...refresh.values()].filter(r => Object.entries(where).every(([k, v]) => (r as Record<string, unknown>)[k] === v));
        rows.forEach(r => apply(r, data));
        return { count: rows.length };
      },
    },
    user: { findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
  } as unknown as PrismaClient;
  return { db, credentials, refresh };
}

test('access tokens round-trip and reject tampering, expiry and foreign tokens', () => {
  const now = Date.UTC(2026, 11, 18);
  const { token } = signAccessToken(SECRET, { id: 'user-1', email: 'buyer@example.com', sessionVersion: 3 }, now);
  assert.ok(isLocalAccessToken(token));
  assert.equal(verifyAccessToken(SECRET, token, now)?.sub, 'user-1');
  assert.equal(verifyAccessToken(SECRET, token, now)?.sv, 3);
  assert.equal(verifyAccessToken('another-secret-that-is-at-least-32-bytes', token, now), null);
  assert.equal(verifyAccessToken(SECRET, token, now + 16 * 60 * 1000), null, 'expired after 15 minutes');
  const [h, p, s] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), sub: 'admin' })).toString('base64url');
  assert.equal(verifyAccessToken(SECRET, `${h}.${forged}.${s}`, now), null);
  const none = Buffer.from(JSON.stringify({ alg: 'none', kid: 'mylonex-local-1' })).toString('base64url');
  assert.equal(verifyAccessToken(SECRET, `${none}.${p}.`, now), null);
  assert.equal(isLocalAccessToken('eyJhbGciOiJIUzI1NiJ9.e30.x'), false, 'Supabase-style tokens are not ours');
  assert.throws(() => signAccessToken('short', { id: 'u', email: 'e', sessionVersion: 1 }));
});

test('Supabase bcrypt hashes verify, unknown or malformed hashes do not', async () => {
  const supabaseStyle = bcrypt.hashSync(PASSWORD, 10).replace(/^\$2b\$/, '$2a$');
  assert.ok(isBcryptHash(supabaseStyle));
  assert.equal(await verifyPassword(PASSWORD, supabaseStyle), true);
  assert.equal(await verifyPassword('wrong', supabaseStyle), false);
  assert.equal(await verifyPassword(PASSWORD, null), false);
  assert.equal(await verifyPassword(PASSWORD, 'plain-text'), false);
});

test('login issues tokens, normalizes email and hides whether the account exists', async () => {
  const { db, refresh } = fakeDb({ hash: bcrypt.hashSync(PASSWORD, 4).replace(/^\$2b\$/, '$2a$') });
  const auth = localAuthService(db, SECRET);
  const session = await auth.login('  Buyer@Example.com ', PASSWORD);
  assert.equal(session.user.role, 'BUYER');
  assert.equal(session.tokenType, 'bearer');
  assert.equal((await auth.verifyAccess(session.accessToken))?.id, 'user-1');
  assert.equal([...refresh.values()][0].tokenHash, hashRefreshToken(session.refreshToken), 'only the hash is stored');
  for (const [email, password] of [['buyer@example.com', 'wrong'], ['nobody@example.com', PASSWORD], ['', ''], [42, null]]) {
    await assert.rejects(auth.login(email, password), { status: 400, message: 'Invalid email or password.' });
  }
});

test('unconfirmed email cannot sign in', async () => {
  const auth = localAuthService(fakeDb({ confirmed: false }).db, SECRET);
  await assert.rejects(auth.login('buyer@example.com', PASSWORD), { status: 403 });
});

test('repeated failures lock the account, then it unlocks', async () => {
  let now = Date.UTC(2026, 11, 18);
  const f = fakeDb();
  const auth = localAuthService(f.db, SECRET, () => now);
  for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) await assert.rejects(auth.login('buyer@example.com', 'wrong'), { status: 400 });
  await assert.rejects(auth.login('buyer@example.com', PASSWORD), { status: 429 }, 'locked even with the right password');
  now += LOCKOUT_MS + 1;
  await auth.login('buyer@example.com', PASSWORD);
  assert.equal(f.credentials.get('user-1')!.failedAttempts, 0);
  assert.equal(f.credentials.get('user-1')!.lockedUntil, null);
});

test('refresh rotates tokens, and reusing an old token later signs out everywhere', async () => {
  let now = Date.UTC(2026, 11, 18);
  const f = fakeDb();
  const auth = localAuthService(f.db, SECRET, () => now);
  const first = await auth.login('buyer@example.com', PASSWORD);
  const second = await auth.refresh(first.refreshToken);
  assert.notEqual(second.refreshToken, first.refreshToken);
  await assert.rejects(auth.refresh(first.refreshToken), { status: 401 }, 'old token is single-use');
  assert.equal(f.credentials.get('user-1')!.sessionVersion, 1, 'a quick duplicate refresh is not treated as theft');
  now += REUSE_GRACE_MS + 1000;
  await assert.rejects(auth.refresh(first.refreshToken), { status: 401 });
  assert.equal(f.credentials.get('user-1')!.sessionVersion, 2, 'late reuse revokes every session');
  assert.equal(await auth.verifyAccess(second.accessToken), null);
  await assert.rejects(auth.refresh(second.refreshToken), { status: 401 });
  await assert.rejects(auth.refresh('not-a-token'), { status: 401 });
});

test('refresh tokens expire and logout revokes them', async () => {
  let now = Date.UTC(2026, 11, 18);
  const auth = localAuthService(fakeDb().db, SECRET, () => now);
  const a = await auth.login('buyer@example.com', PASSWORD);
  await auth.logout(a.refreshToken);
  await assert.rejects(auth.refresh(a.refreshToken), { status: 401 });
  const b = await auth.login('buyer@example.com', PASSWORD);
  now += 31 * 24 * 60 * 60 * 1000;
  await assert.rejects(auth.refresh(b.refreshToken), { status: 401 });
  await auth.logout(undefined);
});

test('password change requires the current password and ends other sessions', async () => {
  const f = fakeDb();
  const auth = localAuthService(f.db, SECRET);
  const session = await auth.login('buyer@example.com', PASSWORD);
  await assert.rejects(auth.changePassword('user-1', 'wrong', 'a brand new password'), { status: 400 });
  await assert.rejects(auth.changePassword('user-1', PASSWORD, 'short'), { status: 400 });
  await auth.changePassword('user-1', PASSWORD, 'a brand new password');
  assert.equal(await auth.verifyAccess(session.accessToken), null);
  await assert.rejects(auth.refresh(session.refreshToken), { status: 401 });
  await assert.rejects(auth.login('buyer@example.com', PASSWORD), { status: 400 });
  assert.match(f.credentials.get('user-1')!.passwordHash, /^\$2b\$12\$/);
  await auth.login('buyer@example.com', 'a brand new password');
});

test('routes: login, refresh, logout and no-store responses', async () => {
  const auth = localAuthService(fakeDb().db, SECRET);
  const app = Fastify();
  await registerLocalAuthRoutes(app, auth);
  try {
    const bad = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'buyer@example.com', password: 'nope' } });
    assert.equal(bad.statusCode, 400);
    assert.equal(bad.headers['cache-control'], 'no-store');
    const ok = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'buyer@example.com', password: PASSWORD } });
    assert.equal(ok.statusCode, 200);
    const { refreshToken, accessToken } = ok.json();
    assert.ok(accessToken && refreshToken);
    const refreshed = await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', payload: { refreshToken } });
    assert.equal(refreshed.statusCode, 200);
    const out = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', payload: { refreshToken: refreshed.json().refreshToken } });
    assert.equal(out.statusCode, 204);
    assert.equal((await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: 'garbage', headers: { 'content-type': 'application/json' } })).statusCode, 400);
  } finally { await app.close(); }
  const off = Fastify();
  await registerLocalAuthRoutes(off, null);
  try {
    assert.equal((await off.inject({ method: 'POST', url: '/api/v1/auth/login', payload: {} })).statusCode, 503);
  } finally { await off.close(); }
});

test('session verifier accepts MyloNex tokens and still routes Supabase tokens to Supabase', async () => {
  const f = fakeDb();
  const service = localAuthService(f.db, SECRET);
  let supabaseCalls = 0;
  const legacy = { db: f.db, admin: {}, publicClient: () => ({ auth: { getUser: async () => { supabaseCalls++;
    return { data: { user: { id: 'user-1', email: 'buyer@example.com', email_confirmed_at: 'yes', app_metadata: {} } }, error: null }; } } }) };
  const verifier = createSessionVerifier(legacy as never, { db: f.db, service });
  const session = await service.login('buyer@example.com', PASSWORD);
  const local = await verifier.applicationUser(`Bearer ${session.accessToken}`);
  assert.equal(local.account?.role, 'BUYER');
  assert.equal(local.user.email, 'buyer@example.com');
  assert.equal(supabaseCalls, 0);
  await verifier.verified('Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.sig');
  assert.equal(supabaseCalls, 1, 'legacy tokens still work during the switch-over');
  await assert.rejects(verifier.verified(`Bearer ${session.accessToken.slice(0, -2)}xx`), { status: 401 });
  await assert.rejects(createSessionVerifier(legacy as never, null).verified(`Bearer ${session.accessToken}`), { status: 503 });
});

const legacyOk = (accepted: Record<string, { id: string; password: string }>) => {
  const calls: string[] = [];
  const check = async (email: string, password: string) => {
    calls.push(email);
    const hit = accepted[email];
    return hit && hit.password === password ? { id: hit.id, emailConfirmedAt: new Date('2026-12-01') } : null;
  };
  return { check, calls };
};

test('Supabase-only sign-ups get an RDS login on first sign-in', async () => {
  const f = fakeDb();
  const legacy = legacyOk({ 'new@example.com': { id: 'user-2', password: 'brand new pass' } });
  const auth = localAuthService(f.db, SECRET, Date.now, legacy.check);
  const session = await auth.login('New@Example.com', 'brand new pass');
  assert.equal(session.user.id, 'user-2');
  assert.match(f.credentials.get('user-2')!.passwordHash, /^\$2b\$12\$/);
  // Next time it signs in locally without asking Supabase.
  await auth.login('new@example.com', 'brand new pass');
  assert.equal(legacy.calls.length, 1);
});

test('a password reset done on Supabase replaces the RDS password and ends old sessions', async () => {
  const f = fakeDb();
  const legacy = legacyOk({ 'buyer@example.com': { id: 'user-1', password: 'reset on supabase' } });
  const auth = localAuthService(f.db, SECRET, Date.now, legacy.check);
  const before = await auth.login('buyer@example.com', PASSWORD);
  await auth.login('buyer@example.com', 'reset on supabase');
  assert.equal(f.credentials.get('user-1')!.sessionVersion, 2);
  assert.equal(await auth.verifyAccess(before.accessToken), null);
  await assert.rejects(auth.login('buyer@example.com', PASSWORD), { status: 400 }, 'old password no longer works');
});

test('fallback never signs in on a wrong password, mismatched email, taken email, or while locked', async () => {
  let now = Date.UTC(2026, 11, 18);
  const f = fakeDb();
  // Supabase says this login belongs to user-1, but the email differs from user-1's app email.
  const legacy = legacyOk({ 'other@example.com': { id: 'user-1', password: 'x-password' }, 'new@example.com': { id: 'user-2', password: 'p-password' } });
  const auth = localAuthService(f.db, SECRET, () => now, legacy.check);
  await assert.rejects(auth.login('new@example.com', 'wrong'), { status: 400 });
  await assert.rejects(auth.login('other@example.com', 'x-password'), { status: 400 });
  f.credentials.set('user-9', { userId: 'user-9', email: 'new@example.com', passwordHash: 'x', emailConfirmedAt: new Date(), sessionVersion: 1, failedAttempts: 0, lockedUntil: null });
  await assert.rejects(auth.login('new@example.com', 'p-password'), { status: 400 }, 'email already owned by another credential');
  assert.equal(f.credentials.has('user-2'), false);
  f.credentials.delete('user-9');
  for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) await assert.rejects(auth.login('buyer@example.com', 'wrong'));
  const calls = legacy.calls.length;
  await assert.rejects(auth.login('buyer@example.com', 'anything'), { status: 429 });
  assert.equal(legacy.calls.length, calls, 'Supabase is not consulted while locked');
  const failing = localAuthService(fakeDb({ noCredential: true }).db, SECRET, Date.now, async () => { throw new Error('supabase down'); });
  await assert.rejects(failing.login('new@example.com', 'p-password'), { status: 400 });
});
