import { allowsFrontendOrigin, type FrontendOrigins } from '../../infrastructure/frontend-origins.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { createSessionVerifier } from '../auth/verify-session.js';
import { BuyerAccessError } from '../auth/access-error.js';
import { changePassword } from '../profile/profile.service.js';
import { profileRateLimit } from '../profile/profile.rate-limit.js';
import { requireSupplier } from './inquiries.js';

const nullableText = z.string().trim().max(200).nullable();
const profilePatch = z.object({ fullName: z.string().trim().min(2).max(200),
  city: nullableText, dispatchLocation: nullableText,
  phone: z.string().trim().regex(/^\+[1-9]\d{9,14}$/, 'Enter an international mobile number, for example +919876543210.').nullable(),
  whatsappConsent: z.boolean(),
}).partial().strict().refine(input => Object.keys(input).length > 0, 'Provide at least one profile field.');
const password = z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(8).max(128), confirmPassword: z.string().max(128) })
  .strict().refine(input => input.newPassword === input.confirmPassword, 'Passwords must match.')
  .refine(input => input.currentPassword !== input.newPassword, 'Choose a different password.');

export async function registerSupplierAccountRoutes(app: FastifyInstance, session: ReturnType<typeof createSessionVerifier>, origin: FrontendOrigins) {
  await app.register(async api => {
    api.addHook('onRequest', async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (!allowsFrontendOrigin(origin, req.headers.origin)) throw new BuyerAccessError(403, 'This origin is not allowed.');
    });
    api.setErrorHandler((error, _req, reply) => {
      if (error instanceof BuyerAccessError) return reply.code(error.status).send({ message: error.message });
      if (error instanceof z.ZodError) return reply.code(400).send({ message: error.issues.map(issue => issue.message).join(' ') });
      return reply.code(503).send({ message: 'Supplier account services are temporarily unavailable. Please retry.' });
    });
    async function actor(req: FastifyRequest, action?: 'update' | 'password', approved = false) {
      const result = await session.applicationUser(req.headers.authorization);
      if (result.account?.role !== 'SUPPLIER') throw new BuyerAccessError(403, 'Supplier access is required.');
      const profile = await requireSupplier(result.db, result.account.id, approved);
      if (action) await profileRateLimit(result.db, result.account.id, action);
      return { ...result, id: result.account.id, profile };
    }
    api.get('/supplier/profile', async req => {
      const { db, id } = await actor(req);
      return db.user.findUnique({ where: { id }, select: { id: true, fullName: true, email: true, createdAt: true,
        supplierProfile: { select: { id: true, companyName: true, status: true, phone: true, city: true, dispatchLocation: true, whatsappConsent: true, whatsappConsentAt: true } } } });
    });
    api.patch('/supplier/profile', { bodyLimit: 4096 }, async req => {
      const { db, id, profile } = await actor(req, 'update');
      const { fullName, whatsappConsent, phone, ...fields } = profilePatch.parse(req.body);
      await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "SupplierProfile" WHERE id=${profile.id} FOR UPDATE`;
        const current = await requireSupplier(tx as unknown as typeof db, id, false);
        const saved = await tx.supplierProfile.findUniqueOrThrow({ where: { id: current.id } });
        if (whatsappConsent && !(phone !== undefined ? phone : saved.phone)) throw new BuyerAccessError(400, 'Add a phone number before enabling WhatsApp updates.');
        if (fullName !== undefined) await tx.user.update({ where: { id }, data: { fullName } });
        await tx.supplierProfile.update({ where: { id: current.id }, data: { ...fields, ...(phone !== undefined ? { phone } : {}),
          ...(whatsappConsent !== undefined ? { whatsappConsent, whatsappConsentAt: whatsappConsent ? saved.whatsappConsentAt || new Date() : null } : {}),
          ...(phone !== undefined && phone !== saved.phone ? { whatsappConsent: Boolean(whatsappConsent), whatsappConsentAt: whatsappConsent ? new Date() : null } : {}) } });
      });
      return { message: 'Supplier profile saved.' };
    });
    api.post('/supplier/password', { bodyLimit: 4096 }, async req => {
      const { id, user } = await actor(req, 'password');
      const input = password.parse(req.body);
      return changePassword(session.configured(), id, user.email!, input.currentPassword, input.newPassword);
    });
  }, { prefix: '/api/v1' });
}
