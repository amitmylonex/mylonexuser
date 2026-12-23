import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

loadEnv({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const production = process.env.NODE_ENV === 'production';
const additionalFrontendOrigins = (process.env.ADDITIONAL_FRONTEND_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
for (const origin of additionalFrontendOrigins) {
  const url = new URL(origin);
  if (url.origin !== origin || url.username || url.password ||
      (production ? url.protocol !== 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) : !['http:', 'https:'].includes(url.protocol))) {
    throw new Error('ADDITIONAL_FRONTEND_ORIGINS must contain exact HTTP(S) origins (HTTPS in production)');
  }
}
if (production) {
  for (const name of ['FRONTEND_ORIGIN', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY', 'DATABASE_URL']) {
    if (!process.env[name]) throw new Error(`Missing production setting: ${name}`);
  }
  for (const name of ['FRONTEND_ORIGIN', 'ADMIN_ORIGIN', 'SUPABASE_URL']) {
    if (!process.env[name]) continue;
    const url = new URL(process.env[name]!);
    if (url.protocol !== 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password || url.origin !== process.env[name]) {
      throw new Error(`Production ${name} must be an HTTPS origin`);
    }
  }
  if (process.env.AUTH_JWT_SECRET && Buffer.byteLength(process.env.AUTH_JWT_SECRET, 'utf8') < 32) {
    throw new Error('AUTH_JWT_SECRET must be at least 32 bytes');
  }
  const database = new URL(process.env.DATABASE_URL!);
  if (['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) || !['require', 'verify-ca', 'verify-full'].includes(database.searchParams.get('sslmode') || '')) {
    throw new Error('Production DATABASE_URL must use a remote database with explicit TLS');
  }
}

export interface AppConfig {
  port: number;
  host: string;
  frontendOrigin: string;
  additionalFrontendOrigins?: string[];
  adminOrigin?: string;
  supabaseUrl: string;
  supabaseKey: string;
  supabaseSecret: string;
  databaseUrl: string;
  /** Signs MyloNex access tokens. Shared with the admin API. Local sign-in is off when empty. */
  authJwtSecret?: string;
}

export const config: AppConfig = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
  additionalFrontendOrigins,
  adminOrigin: process.env.ADMIN_ORIGIN || (production ? undefined : 'http://localhost:5174'),
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY || '',
  supabaseSecret: process.env.SUPABASE_SECRET_KEY || '',
  databaseUrl: process.env.DATABASE_URL || '',
  authJwtSecret: process.env.AUTH_JWT_SECRET || '',
};
