import assert from 'node:assert/strict';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import { planImport, type SupabaseLogin } from '../src/modules/auth/local/import-plan.js';
import { verifyPassword } from '../src/modules/auth/local/passwords.js';

const hash = bcrypt.hashSync('their-current-password', 4).replace(/^\$2b\$/, '$2a$');
const login = (id: string, email: string | null, extra: Partial<SupabaseLogin> = {}): SupabaseLogin => ({
  id, email, encrypted_password: hash, email_confirmed_at: new Date('2026-11-23'), banned_until: null, deleted_at: null, ...extra,
});

test('imports only matching app users and keeps the existing password hash', async () => {
  const now = new Date('2026-12-18');
  const { rows, skipped } = planImport([
    login('a', 'Admin@Gmail.com'),
    login('b', 'buyer@example.com', { email_confirmed_at: null }),
    login('c', 'nobody@example.com'),
    login('d', 'changed@example.com'),
    login('e', 'nopass@example.com', { encrypted_password: '' }),
    login('f', 'gone@example.com', { deleted_at: new Date() }),
    login('g', 'banned@example.com', { banned_until: new Date('2099-01-01') }),
    login('h', 'done@example.com'),
    login('i', 'dupe@example.com'),
  ], [
    { id: 'a', email: 'admin@gmail.com' }, { id: 'b', email: 'buyer@example.com' }, { id: 'd', email: 'old@example.com' },
    { id: 'e', email: 'nopass@example.com' }, { id: 'f', email: 'gone@example.com' }, { id: 'g', email: 'banned@example.com' },
    { id: 'h', email: 'done@example.com' }, { id: 'i', email: 'dupe@example.com' },
  ], [{ userId: 'h', email: 'done@example.com' }, { userId: 'z', email: 'dupe@example.com' }], now);

  assert.deepEqual(rows.map(r => [r.userId, r.email]), [['a', 'admin@gmail.com'], ['b', 'buyer@example.com']]);
  assert.equal(rows[1].emailConfirmedAt, null, 'unconfirmed stays unconfirmed');
  assert.deepEqual(Object.fromEntries(skipped.map(s => [s.id, s.reason])), {
    c: 'no_app_user', d: 'email_mismatch', e: 'no_password', f: 'deleted_or_banned', g: 'deleted_or_banned',
    h: 'already_imported', i: 'email_taken',
  });
  assert.equal(await verifyPassword('their-current-password', rows[0].passwordHash), true, 'copied hash still verifies');
});

test('an expired ban does not block import', () => {
  const { rows } = planImport([login('a', 'a@example.com', { banned_until: new Date('2020-01-01') })],
    [{ id: 'a', email: 'a@example.com' }], [], new Date('2026-12-18'));
  assert.equal(rows.length, 1);
});
