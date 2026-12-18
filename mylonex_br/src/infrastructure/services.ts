import { PrismaClient } from '@prisma/client';
import { createClient } from '@supabase/supabase-js';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import { localAuthService, type LegacyPasswordCheck } from '../modules/auth/local/service.js';
import { assertJwtSecret } from '../modules/auth/local/tokens.js';

export function createServices(app: FastifyInstance, config: AppConfig) {
  const db = config.databaseUrl ? new PrismaClient({ datasourceUrl: config.databaseUrl }) : null;
  if (db) app.addHook('onClose', () => db.$disconnect());

  const settings = {
    SUPABASE_URL: config.supabaseUrl,
    SUPABASE_PUBLISHABLE_KEY: config.supabaseKey,
    SUPABASE_SECRET_KEY: config.supabaseSecret,
    DATABASE_URL: config.databaseUrl,
  };
  const missing = Object.entries(settings).filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) app.log.warn({ missing }, 'Buyer auth is unavailable until configured');

  const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
  const buyerAuth = !missing.length && db ? {
    db,
    admin: createClient(config.supabaseUrl, config.supabaseSecret, { auth }),
    publicClient: () => createClient(config.supabaseUrl, config.supabaseKey, { auth }),
  } : null;

  let localAuth: { db: PrismaClient; service: ReturnType<typeof localAuthService> } | null = null;
  if (db && config.authJwtSecret) {
    assertJwtSecret(config.authJwtSecret);
    // Until sign-up and password reset leave Supabase, accept passwords Supabase still knows.
    const legacy: LegacyPasswordCheck | null = buyerAuth ? async (email, password) => {
      const client = buyerAuth.publicClient();
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error || !data.session || !data.user?.email_confirmed_at) return null;
      await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
      return { id: data.user.id, emailConfirmedAt: new Date(data.user.email_confirmed_at) };
    } : null;
    localAuth = { db, service: localAuthService(db, config.authJwtSecret, Date.now, legacy) };
  } else {
    app.log.warn('MyloNex sign-in (/api/v1/auth/*) is off until AUTH_JWT_SECRET and DATABASE_URL are set');
  }

  return { db, buyerAuth, localAuth };
}
