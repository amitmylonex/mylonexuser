import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { createSessionVerifier } from '../auth/verify-session.js';
import { BuyerAccessError } from '../auth/access-error.js';
import { idSchema } from '../rfqs/schema.js';
import { requireSupplier } from './inquiries.js';

const paging = z.object({ q: z.string().trim().max(200).default(''), page: z.coerce.number().int().min(1).max(100000).default(1) });
const catalogPatch = z.object({ pricePerMeter: z.coerce.number().positive().max(9999999999.99).optional(),
  minimumOrderQuantity: z.coerce.number().int().positive().max(2147483647).optional(), leadTimeDays: z.coerce.number().int().positive().max(3650).optional(), isActive: z.boolean().optional() }).strict()
  .refine(value => Object.keys(value).length > 0, 'Provide at least one catalog field.');
const orderPatch = z.object({ expectedStatus: z.enum(['PAYMENT_RECEIVED', 'PRODUCTION', 'READY_FOR_DISPATCH', 'DISPATCHED']),
  status: z.enum(['PRODUCTION', 'READY_FOR_DISPATCH', 'DISPATCHED']), trackingNumber: z.string().trim().min(1).max(200).optional() }).strict();
export async function registerSupplierWorkspace(app: FastifyInstance, session: ReturnType<typeof createSessionVerifier>) {
  await app.register(async api => {
    api.addHook('onRequest', async (_req, reply) => { reply.header('Cache-Control', 'no-store'); });
    api.setErrorHandler((error, _req, reply) => {
      if (error instanceof BuyerAccessError) return reply.code(error.status).send({ message: error.message });
      if (error instanceof z.ZodError) return reply.code(400).send({ message: error.issues.map(issue => issue.message).join(' ') });
      return reply.code(503).send({ message: 'Supplier workspace could not be loaded. Please retry.' });
    });
    async function actor(authorization?: string) {
      const result = await session.applicationUser(authorization);
      if (result.account?.role !== 'SUPPLIER') throw new BuyerAccessError(403, 'Supplier access is required.');
      const profile = await requireSupplier(result.db, result.account.id);
      return { ...result, supplierId: profile.id };
    }
    api.get('/supplier/catalog', async req => {
      const { db, supplierId } = await actor(req.headers.authorization);
      const { q, page } = paging.parse(req.query);
      const where: Prisma.SupplierCatalogWhereInput = { supplierId, ...(q ? { fabricName: { contains: q, mode: 'insensitive' } } : {}) };
      const [items, total] = await db.$transaction([db.supplierCatalog.findMany({ where, take: 20, skip: (page - 1) * 20, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, fabricName: true, compositionText: true, gsm: true, weaveType: true, pricePerMeter: true, minimumOrderQuantity: true, leadTimeDays: true, isActive: true } }), db.supplierCatalog.count({ where })]);
      return { items, total, page, totalPages: Math.max(1, Math.ceil(total / 20)) };
    });
    api.patch('/supplier/catalog/:id', { bodyLimit: 4096 }, async req => {
      const { db, supplierId } = await actor(req.headers.authorization);
      const id = idSchema.parse(req.params).id, data = catalogPatch.parse(req.body);
      const result = await db.supplierCatalog.updateMany({ where: { id, supplierId, supplier: { status: 'APPROVED' } }, data });
      if (!result.count) throw new BuyerAccessError(404, 'Catalog entry not found or unauthorized.');
      return { message: 'Catalog entry saved.' };
    });
    api.get('/supplier/orders', async req => {
      const { db, supplierId } = await actor(req.headers.authorization);
      const { q, page } = paging.parse(req.query);
      const where = { supplierId, ...(q ? { orderNumber: { contains: q, mode: 'insensitive' as const } } : {}) };
      const [items, total] = await db.$transaction([db.order.findMany({ where, take: 20, skip: (page - 1) * 20, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, orderNumber: true, orderType: true, status: true, trackingNumber: true, createdAt: true,
          response: { select: { requestMatch: { select: { communicationRequest: { select: { fabricName: true, quantity: true } } } } } } } }), db.order.count({ where })]);
      return { items, total, page, totalPages: Math.max(1, Math.ceil(total / 20)) };
    });
    api.post('/supplier/orders/:id/status', { bodyLimit: 4096 }, async req => {
      const { db, supplierId } = await actor(req.headers.authorization);
      const id = idSchema.parse(req.params).id, input = orderPatch.parse(req.body);
      const next: Record<string, string> = { PAYMENT_RECEIVED: 'PRODUCTION', PRODUCTION: 'READY_FOR_DISPATCH', READY_FOR_DISPATCH: 'DISPATCHED' };
      if (next[input.expectedStatus] !== input.status) throw new BuyerAccessError(409, 'Choose the next production milestone. Payment and delivery are managed by Admin.');
      if (input.status === 'DISPATCHED' && !input.trackingNumber) throw new BuyerAccessError(400, 'Add a tracking number before dispatch.');
      await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "SupplierProfile" WHERE id=${supplierId} AND status='APPROVED' FOR SHARE`;
        const approved = await tx.supplierProfile.findFirst({ where: { id: supplierId, status: 'APPROVED' }, select: { id: true } });
        if (!approved) throw new BuyerAccessError(403, 'Supplier approval is required.');
        const result = await tx.order.updateMany({ where: { id, supplierId, status: input.expectedStatus }, data: { status: input.status, ...(input.trackingNumber ? { trackingNumber: input.trackingNumber } : {}) } });
        if (!result.count) throw new BuyerAccessError(409, 'Order not found or status changed. Refresh and retry.');
        await tx.orderMilestone.create({ data: { orderId: id, status: input.status, title: `Supplier updated status to ${input.status}` } });
      });
      return { message: 'Order milestone saved.' };
    });
  }, { prefix: '/api/v1' });
}
