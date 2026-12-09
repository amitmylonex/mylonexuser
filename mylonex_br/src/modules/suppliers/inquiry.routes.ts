import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { createSessionVerifier } from '../auth/verify-session.js';
import { BuyerAccessError } from '../auth/access-error.js';
import { idSchema, quote } from '../rfqs/schema.js';
import { submitQuote, declineInquiry } from '../rfqs/service.js';
import { listSupplierInquiries, supplierInquiry, requireSupplier } from './inquiries.js';

export function registerSupplierInquiryRoutes(api: FastifyInstance, session: ReturnType<typeof createSessionVerifier>) {
  async function actor(authorization?: string) {
    const result = await session.applicationUser(authorization);
    if (result.account?.role !== 'SUPPLIER') throw new BuyerAccessError(403, 'Supplier access is required.');
    await requireSupplier(result.db, result.account.id);
    return { db: result.db, id: result.account.id };
  }
  api.get('/supplier/inquiries', async req => {
    const { db, id } = await actor(req.headers.authorization);
    return listSupplierInquiries(db, id, req.query);
  });
  api.get('/supplier/inquiries/:id', async req => {
    const { db, id: userId } = await actor(req.headers.authorization);
    return supplierInquiry(db, userId, idSchema.parse(req.params).id);
  });
  api.post('/supplier/inquiries/:id/quote', { bodyLimit: 16384 }, async (req, reply) => {
    const { db, id } = await actor(req.headers.authorization);
    return reply.code(201).send(await submitQuote(db, id, idSchema.parse(req.params).id, quote.parse(req.body)));
  });
  api.post('/supplier/inquiries/:id/decline', { bodyLimit: 4096 }, async req => {
    const { db, id } = await actor(req.headers.authorization);
    const input = z.object({ reason: z.string().trim().min(5).max(1000), confirmed: z.literal(true) }).strict().parse(req.body);
    return declineInquiry(db, id, idSchema.parse(req.params).id, input.reason);
  });
}
