import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Access tokens are compact HS256 JWTs signed with AUTH_JWT_SECRET. The admin API verifies
// them with the same secret, so both services trust one sign-in.
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const TOKEN_ISSUER = 'mylonex';
export const TOKEN_AUDIENCE = 'mylonex';
const KEY_ID = 'mylonex-local-1';

export type AccessClaims = {
  sub: string;      // "User".id
  email: string;
  sv: number;       // auth_credentials.session_version at sign-in
  iat: number;
  exp: number;
  iss: string;
  aud: string;
};

const base64url = (value: Buffer | string) => Buffer.from(value).toString('base64url');
const decodeJson = (part: string): unknown => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

export function assertJwtSecret(secret: string) {
  if (Buffer.byteLength(secret, 'utf8') < 32) throw new Error('AUTH_JWT_SECRET must be at least 32 bytes');
}

function sign(input: string, secret: string) {
  return createHmac('sha256', secret).update(input).digest();
}

export function signAccessToken(secret: string, user: { id: string; email: string; sessionVersion: number }, now = Date.now()) {
  assertJwtSecret(secret);
  const iat = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: KEY_ID }));
  const claims: AccessClaims = { sub: user.id, email: user.email, sv: user.sessionVersion, iat,
    exp: iat + ACCESS_TOKEN_TTL_SECONDS, iss: TOKEN_ISSUER, aud: TOKEN_AUDIENCE };
  const payload = base64url(JSON.stringify(claims));
  return { token: `${header}.${payload}.${base64url(sign(`${header}.${payload}`, secret))}`, expiresAt: claims.exp };
}

/** True when the token was issued by this module (as opposed to a legacy Supabase JWT). */
export function isLocalAccessToken(token: string) {
  const [header] = token.split('.');
  try {
    const parsed = decodeJson(header) as { kid?: unknown };
    return parsed?.kid === KEY_ID;
  } catch { return false; }
}

/** Returns the claims of a valid, unexpired token, or null. Never throws on bad input. */
export function verifyAccessToken(secret: string, token: string, now = Date.now()): AccessClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
  const [header, payload, signature] = parts;
  let parsedHeader: { alg?: unknown; kid?: unknown };
  let claims: Partial<AccessClaims>;
  try {
    parsedHeader = decodeJson(header) as typeof parsedHeader;
    claims = decodeJson(payload) as Partial<AccessClaims>;
  } catch { return null; }
  if (parsedHeader?.alg !== 'HS256' || parsedHeader.kid !== KEY_ID) return null;
  const expected = sign(`${header}.${payload}`, secret);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const seconds = Math.floor(now / 1000);
  if (typeof claims.sub !== 'string' || !claims.sub || typeof claims.email !== 'string' ||
      typeof claims.sv !== 'number' || typeof claims.exp !== 'number' || typeof claims.iat !== 'number' ||
      claims.iss !== TOKEN_ISSUER || claims.aud !== TOKEN_AUDIENCE || claims.exp <= seconds || claims.iat > seconds + 60) {
    return null;
  }
  return claims as AccessClaims;
}

export function newRefreshToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashRefreshToken(token) };
}

export function hashRefreshToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
