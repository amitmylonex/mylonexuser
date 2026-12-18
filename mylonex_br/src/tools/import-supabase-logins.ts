/**
 * One-time copy of email/password logins from Supabase Auth into RDS (auth_credentials).
 *
 *   SUPABASE_DB_URL=... DATABASE_URL=... node dist/tools/import-supabase-logins.js           # dry run
 *   SUPABASE_DB_URL=... DATABASE_URL=... node dist/tools/import-supabase-logins.js --apply   # write
 *
 * - Reads Supabase's auth.users in a read-only transaction; never writes to Supabase.
 * - Copies the existing bcrypt hash, so users keep their current password.
 * - Only imports users that already exist in "User" with the same id and email.
 * - Never overwrites an existing credential; safe to re-run.
 * - Prints ids, emails and counts only — never password hashes.
 */
import { PrismaClient } from '@prisma/client';
import { planImport, type SupabaseLogin } from '../modules/auth/local/import-plan.js';

const apply = process.argv.includes('--apply');

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

async function main() {
  const rds = new PrismaClient({ datasourceUrl: required('DATABASE_URL') });
  const supabase = new PrismaClient({ datasourceUrl: required('SUPABASE_DB_URL') });
  try {
    const [table] = await rds.$queryRaw<{ exists: boolean }[]>`SELECT to_regclass('public.auth_credentials') IS NOT NULL AS "exists"`;
    if (!table?.exists) throw new Error('auth_credentials is missing. Apply prisma/patches/20261218_local_auth.sql first.');

    const logins = await supabase.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return tx.$queryRaw<SupabaseLogin[]>`
        SELECT id::text AS id, email, encrypted_password, email_confirmed_at, banned_until, deleted_at
        FROM auth.users WHERE is_anonymous IS NOT TRUE ORDER BY created_at`;
    });
    const appUsers = await rds.user.findMany({ select: { id: true, email: true } });
    const existing = await rds.authCredential.findMany({ select: { userId: true, email: true } });
    const { rows, skipped } = planImport(logins, appUsers, existing);

    const emailOf = new Map(logins.map(l => [l.id, l.email ?? '(no email)']));
    console.log(`Supabase logins: ${logins.length}. App users in RDS: ${appUsers.length}. Already imported: ${existing.length}.`);
    for (const row of rows) console.log(`  import  ${row.userId}  ${row.email}${row.emailConfirmedAt ? '' : '  (email not confirmed)'}`);
    for (const skip of skipped) console.log(`  skip    ${skip.id}  ${emailOf.get(skip.id)}  [${skip.reason}]`);
    const missing = appUsers.filter(u => !logins.some(l => l.id === u.id) && !existing.some(c => c.userId === u.id));
    for (const user of missing) console.log(`  no Supabase login for app user ${user.id}  ${user.email} (needs a password reset)`);

    if (!apply) {
      console.log(`\nDry run: ${rows.length} would be imported. Re-run with --apply to write.`);
      return;
    }
    const result = await rds.authCredential.createMany({ data: rows, skipDuplicates: true });
    console.log(`\nImported ${result.count} of ${rows.length}.`);
  } finally {
    await Promise.allSettled([rds.$disconnect(), supabase.$disconnect()]);
  }
}

main().catch(error => {
  // Prisma errors can include the connection string; print only the message's first line.
  console.error('Import failed:', String(error?.message ?? error).split('\n')[0].replace(/postgres(ql)?:\/\/\S+/gi, '<database url>'));
  process.exitCode = 1;
});
