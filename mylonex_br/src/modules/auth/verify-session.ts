import type { User } from '@supabase/supabase-js';
import type { createServices } from '../../infrastructure/services.js';
import { BuyerAccessError } from './access-error.js';
import { isLocalAccessToken } from './local/tokens.js';

type AuthServices = ReturnType<typeof createServices>['buyerAuth'];
type LocalAuth = ReturnType<typeof createServices>['localAuth'];

/**
 * Verifies bearer tokens. MyloNex tokens (issued by /api/v1/auth/login) are checked locally
 * against PostgreSQL. Legacy Supabase tokens are still accepted while the frontends switch over;
 * that fallback is removed together with Supabase.
 */
export function createSessionVerifier(services: AuthServices, local: LocalAuth = null) {
  function configured() {
    if (!services) throw new BuyerAccessError(503, 'Buyer authentication is not configured.');
    return services;
  }

  async function verifiedLocal(token: string) {
    if (!local) throw new BuyerAccessError(503, 'Sign-in is not configured.');
    const verified = await local.service.verifyAccess(token);
    if (!verified) throw new BuyerAccessError(401, 'Your session has expired. Sign in again.');
    // Same fields the routes read from a Supabase user, so callers need no changes.
    const user = {
      id: verified.id, email: verified.email, email_confirmed_at: verified.emailConfirmedAt.toISOString(),
      app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: verified.emailConfirmedAt.toISOString(),
    } as unknown as User;
    return { db: local.db, user };
  }

  async function verified(authorization: string | undefined) {
    const token = /^Bearer ([^\s]+)$/i.exec(authorization ?? '')?.[1];
    if (!token) throw new BuyerAccessError(401, 'Sign in to continue.');
    if (isLocalAccessToken(token)) return verifiedLocal(token);
    const { db, publicClient } = configured();
    const { data, error } = await publicClient().auth.getUser(token);
    if (error && (!error.status || error.status >= 500 || error.status === 429)) {
      throw new BuyerAccessError(503, 'Could not verify your session. Try again shortly.');
    }
    if (error || !data.user?.email || !data.user.email_confirmed_at) {
      throw new BuyerAccessError(401, 'Sign in with a confirmed email to continue.');
    }
    return { db, user: data.user };
  }

  async function applicationUser(authorization: string | undefined) {
    const { db, user } = await verified(authorization);
    const account = await db.user.findUnique({
      where: { id: user.id },
      select: { id: true, email: true, fullName: true, role: true },
    });
    return { db, user, account };
  }

  return { configured, verified, applicationUser, local };
}
