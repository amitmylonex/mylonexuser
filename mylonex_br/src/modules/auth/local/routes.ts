import type { FastifyInstance } from 'fastify';
import { BuyerAccessError } from '../access-error.js';
import type { LocalAuthService } from './service.js';

type Body = Record<string, unknown> | undefined;
const field = (body: unknown, name: string) => (body && typeof body === 'object' ? (body as Body)?.[name] : undefined);

/**
 * MyloNex-owned sign-in for both the user and admin sites. The admin API verifies the issued
 * access tokens with the shared AUTH_JWT_SECRET. Responses never reveal whether an email exists.
 */
export async function registerLocalAuthRoutes(app: FastifyInstance, auth: LocalAuthService | null) {
  await app.register(async api => {
    api.addHook('onRequest', async (_req, reply) => { reply.header('Cache-Control', 'no-store'); });
    api.setErrorHandler((error, req, reply) => {
      if (error instanceof BuyerAccessError) return reply.code(error.status).send({ message: error.message });
      const failure = error as { statusCode?: number } | null;
      if (typeof failure?.statusCode === 'number' && failure.statusCode < 500) {
        return reply.code(failure.statusCode).send({ message: 'Invalid request.' });
      }
      req.log.error({ err: error }, 'Local authentication failed');
      return reply.code(500).send({ message: 'Unable to complete this request. Please try again.' });
    });
    const service = () => {
      if (!auth) throw new BuyerAccessError(503, 'Sign-in is not configured.');
      return auth;
    };

    api.post('/auth/login', { bodyLimit: 4096 }, async req =>
      service().login(field(req.body, 'email'), field(req.body, 'password')));

    api.post('/auth/refresh', { bodyLimit: 2048 }, async req =>
      service().refresh(field(req.body, 'refreshToken')));

    api.post('/auth/logout', { bodyLimit: 2048 }, async (req, reply) => {
      await service().logout(field(req.body, 'refreshToken'));
      return reply.code(204).send();
    });
  }, { prefix: '/api/v1' });
}
