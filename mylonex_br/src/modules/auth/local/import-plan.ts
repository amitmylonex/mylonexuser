import { isBcryptHash } from './passwords.js';

/** A row from Supabase's auth.users (read-only). */
export type SupabaseLogin = {
  id: string;
  email: string | null;
  encrypted_password: string | null;
  email_confirmed_at: Date | null;
  banned_until: Date | null;
  deleted_at: Date | null;
};

export type ImportRow = { userId: string; email: string; passwordHash: string; emailConfirmedAt: Date | null };
export type SkipReason = 'no_app_user' | 'email_mismatch' | 'no_password' | 'deleted_or_banned' | 'already_imported' | 'email_taken';

/**
 * Decides which Supabase logins become RDS credentials. Pure, so it can be tested without a database.
 * Only users that already exist in "User" with the same id and email are imported.
 */
export function planImport(
  logins: SupabaseLogin[],
  appUsers: { id: string; email: string }[],
  existing: { userId: string; email: string }[],
  now = new Date(),
) {
  const users = new Map(appUsers.map(u => [u.id, u.email.trim().toLowerCase()]));
  const importedIds = new Set(existing.map(c => c.userId));
  const takenEmails = new Set(existing.map(c => c.email));
  const rows: ImportRow[] = [];
  const skipped: { id: string; reason: SkipReason }[] = [];
  for (const login of logins) {
    const email = login.email?.trim().toLowerCase() ?? '';
    const skip = (reason: SkipReason) => skipped.push({ id: login.id, reason });
    if (importedIds.has(login.id)) { skip('already_imported'); continue; }
    if (login.deleted_at || (login.banned_until && login.banned_until > now)) { skip('deleted_or_banned'); continue; }
    const appEmail = users.get(login.id);
    if (appEmail === undefined) { skip('no_app_user'); continue; }
    if (!email || appEmail !== email) { skip('email_mismatch'); continue; }
    if (!login.encrypted_password || !isBcryptHash(login.encrypted_password)) { skip('no_password'); continue; }
    if (takenEmails.has(email)) { skip('email_taken'); continue; }
    takenEmails.add(email);
    rows.push({ userId: login.id, email, passwordHash: login.encrypted_password, emailConfirmedAt: login.email_confirmed_at });
  }
  return { rows, skipped };
}
