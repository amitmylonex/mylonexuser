import bcrypt from 'bcryptjs';

// bcrypt keeps hashes copied from Supabase Auth ($2a$10$...) valid, so existing users keep
// their passwords. New and changed passwords use a higher cost.
export const BCRYPT_COST = 12;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72; // bcrypt ignores bytes beyond 72

// Compared against when the email is unknown, so response time does not reveal which emails exist.
// (Hash of a random, discarded value.)
const DUMMY_HASH = '$2b$12$stjpIrMlasLvphLCOUqCCODOdr/.cfyzm0RGzcUs0CWOosmBWfRbe';

export function passwordProblem(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) return 'Use a shorter password (72 bytes at most).';
  return null;
}

export function hashPassword(password: string) {
  return bcrypt.hash(password, BCRYPT_COST);
}

export function isBcryptHash(value: string) {
  return /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value);
}

export async function verifyPassword(password: string, hash: string | null | undefined) {
  if (!hash || !isBcryptHash(hash)) {
    await bcrypt.compare(password, DUMMY_HASH);
    return false;
  }
  return bcrypt.compare(password, hash);
}
