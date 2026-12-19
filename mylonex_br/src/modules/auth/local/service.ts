import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { BuyerAccessError } from '../access-error.js';
import { hashPassword, passwordProblem, verifyPassword } from './passwords.js';
import {
  ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_SECONDS, hashRefreshToken, newRefreshToken, signAccessToken, verifyAccessToken,
} from './tokens.js';

export const MAX_FAILED_ATTEMPTS = 10;
export const LOCKOUT_MS = 15 * 60 * 1000;
// A refresh token used again within this window (e.g. two browser tabs refreshing at once) is
// rejected quietly; reuse after it is treated as theft and signs the user out everywhere.
export const REUSE_GRACE_MS = 30 * 1000;

const invalidLogin = () => new BuyerAccessError(400, 'Invalid email or password.');
const sessionExpired = () => new BuyerAccessError(401, 'Your session has expired. Sign in again.');

export type LocalSession = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: 'bearer';
  user: { id: string; email: string; role: string; fullName: string | null };
};

export type VerifiedLocalUser = { id: string; email: string; emailConfirmedAt: Date };

export function normalizeEmail(email: unknown) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function localAuthService(db: PrismaClient, jwtSecret: string, clock: () => number = Date.now) {
  async function issue(credential: { userId: string; email: string; sessionVersion: number },
    user: LocalSession['user']): Promise<LocalSession> {
    const now = clock();
    const refresh = newRefreshToken();
    await db.authRefreshToken.create({ data: {
      id: randomUUID(), userId: credential.userId, tokenHash: refresh.hash, sessionVersion: credential.sessionVersion,
      expiresAt: new Date(now + REFRESH_TOKEN_TTL_SECONDS * 1000),
    } });
    const access = signAccessToken(jwtSecret, { id: credential.userId, email: credential.email, sessionVersion: credential.sessionVersion }, now);
    return { accessToken: access.token, refreshToken: refresh.token, expiresIn: ACCESS_TOKEN_TTL_SECONDS, tokenType: 'bearer', user };
  }

  const userSelect = { id: true, email: true, role: true, fullName: true } as const;

  return {
    async login(emailInput: unknown, passwordInput: unknown): Promise<LocalSession> {
      const email = normalizeEmail(emailInput);
      const password = typeof passwordInput === 'string' ? passwordInput : '';
      if (!email || !password || password.length > 1024) throw invalidLogin();
      const now = clock();
      const credential = await db.authCredential.findUnique({ where: { email }, include: { user: { select: userSelect } } });
      if (credential?.lockedUntil && credential.lockedUntil.getTime() > now) {
        throw new BuyerAccessError(429, 'Too many failed sign-in attempts. Try again in a few minutes.');
      }
      const ok = await verifyPassword(password, credential?.passwordHash);
      if (!credential || !ok) {
        if (credential) {
          const attempts = credential.failedAttempts + 1;
          await db.authCredential.update({ where: { userId: credential.userId }, data: attempts >= MAX_FAILED_ATTEMPTS
            ? { failedAttempts: 0, lockedUntil: new Date(now + LOCKOUT_MS) }
            : { failedAttempts: attempts } });
        }
        throw invalidLogin();
      }
      if (!credential.emailConfirmedAt) throw new BuyerAccessError(403, 'Confirm your email address before signing in.');
      if (credential.failedAttempts || credential.lockedUntil) {
        await db.authCredential.update({ where: { userId: credential.userId }, data: { failedAttempts: 0, lockedUntil: null } });
      }
      return issue(credential, credential.user);
    },

    async refresh(tokenInput: unknown): Promise<LocalSession> {
      if (typeof tokenInput !== 'string' || !tokenInput || tokenInput.length > 512) throw sessionExpired();
      const now = clock();
      const stored = await db.authRefreshToken.findUnique({ where: { tokenHash: hashRefreshToken(tokenInput) },
        include: { credential: { include: { user: { select: userSelect } } } } });
      if (!stored) throw sessionExpired();
      const { credential } = stored;
      if (stored.revokedAt) {
        if (now - stored.revokedAt.getTime() > REUSE_GRACE_MS) {
          // Possible stolen token: end every session for this user.
          await db.$transaction([
            db.authCredential.update({ where: { userId: credential.userId }, data: { sessionVersion: { increment: 1 } } }),
            db.authRefreshToken.updateMany({ where: { userId: credential.userId, revokedAt: null }, data: { revokedAt: new Date(now) } }),
          ]);
        }
        throw sessionExpired();
      }
      if (stored.expiresAt.getTime() <= now || stored.sessionVersion !== credential.sessionVersion || !credential.emailConfirmedAt) {
        throw sessionExpired();
      }
      const rotated = await db.authRefreshToken.updateMany({ where: { id: stored.id, revokedAt: null }, data: { revokedAt: new Date(now) } });
      if (rotated.count !== 1) throw sessionExpired();
      return issue(credential, credential.user);
    },

    async logout(tokenInput: unknown) {
      if (typeof tokenInput !== 'string' || !tokenInput || tokenInput.length > 512) return;
      await db.authRefreshToken.updateMany({ where: { tokenHash: hashRefreshToken(tokenInput), revokedAt: null },
        data: { revokedAt: new Date(clock()) } });
    },

    /** Checks the signature, expiry and that the session was not revoked since the token was issued. */
    async verifyAccess(token: string): Promise<VerifiedLocalUser | null> {
      const claims = verifyAccessToken(jwtSecret, token, clock());
      if (!claims) return null;
      const credential = await db.authCredential.findUnique({ where: { userId: claims.sub },
        select: { userId: true, email: true, sessionVersion: true, emailConfirmedAt: true } });
      if (!credential || credential.sessionVersion !== claims.sv || !credential.emailConfirmedAt) return null;
      return { id: credential.userId, email: credential.email, emailConfirmedAt: credential.emailConfirmedAt };
    },

    async hasCredential(userId: string) {
      return Boolean(await db.authCredential.findUnique({ where: { userId }, select: { userId: true } }));
    },

    /** Verifies the current password, stores the new one and signs out every other session. */
    async changePassword(userId: string, currentPassword: string, newPassword: string) {
      const failed = () => new BuyerAccessError(400, 'Could not change your password. Check the details and try again.');
      const problem = passwordProblem(newPassword);
      if (problem) throw new BuyerAccessError(400, problem);
      const credential = await db.authCredential.findUnique({ where: { userId } });
      if (!credential || !await verifyPassword(currentPassword, credential.passwordHash)) throw failed();
      const passwordHash = await hashPassword(newPassword);
      const now = new Date(clock());
      await db.$transaction([
        db.authCredential.update({ where: { userId }, data: { passwordHash, sessionVersion: { increment: 1 }, failedAttempts: 0, lockedUntil: null } }),
        db.authRefreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } }),
      ]);
      return { message: 'Your password has been changed. Sign in again with your new password.' };
    },
  };
}

export type LocalAuthService = ReturnType<typeof localAuthService>;
