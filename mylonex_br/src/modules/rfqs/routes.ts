import { allowsFrontendOrigin, type FrontendOrigins } from '../../infrastructure/frontend-origins.js';
import { registerSupplierInquiryRoutes } from '../suppliers/inquiry.routes.js';
import type { FastifyInstance } from 'fastify';
import type { UserRole, Prisma, CommunicationRequestResponseStatus } from '@prisma/client';
import { BuyerAccessError as RfqError } from '../auth/access-error.js';
import type { createSessionVerifier } from '../auth/verify-session.js';
import { idSchema, productionRfq, quote, review } from './schema.js';
import { createFromFabric, isQuickRfq, submitQuote } from './service.js';
import { z } from 'zod';
import { submitBuyerBatch } from './batch.js';
import { generateMatchesForCommunicationRequest } from './batch-matching.js';
import { batchResultSchema, BatchConflictError } from './legacy/src/domains/rfq/batch/schema.js';
import { registerExtractionRoutes } from './extraction-routes.js';
import { browseBuyerCatalog } from '../catalog/buyer-browse.js';

const requestFields = {
  id: true, rfqNumber: true, fabricName: true, quantity: true, deliveryPincode: true,
  productionCycle: true, requiredDeliveryDate: true, targetPriceMin: true, targetPriceMax: true, createdAt: true,
} satisfies Prisma.CommunicationRequestSelect;
const quoteFields = {
  id: true, price: true, leadTimeDays: true, moq: true, dispatchLocation: true, quoteType: true,
  status: true, submissionRevision: true, adminReviewNote: true, notes: true, additionalNotes: true,
  sampleAvailability: true, totalValueEstimate: true, responseImageUrls: true,
} satisfies Prisma.CommunicationRequestResponseSelect;
const quick = { requesterRole: 'BUYER' } satisfies Prisma.CommunicationRequestWhereInput;
const releasedStatuses: CommunicationRequestResponseStatus[] = ['APPROVED_FOR_REQUESTER', 'ACCEPTED_BY_BUYER'];
const released = { status: { in: releasedStatuses } } satisfies Prisma.CommunicationRequestResponseWhereInput;
const closed = { status: { in: ['closed', 'cancelled'] } } satisfies Prisma.CommunicationRequestWhereInput;
const quoted = { matches: { some: { response: released } } } satisfies Prisma.CommunicationRequestWhereInput;
const listQuery = z.object({
  submission: z.uuid().optional(),
  q: z.string().trim().max(200).default(''),
  status: z.enum(['all', 'awaiting', 'quoted', 'closed']).default('all'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new RfqError(400, result.error.issues.map(issue => issue.path.join('.') + ': ' + issue.message).join('; '));
  return result.data;
}

export async function registerRfqRoutes(app: FastifyInstance, session: ReturnType<typeof createSessionVerifier>, origin: FrontendOrigins = 'http://localhost:5173') {
  await app.register(async api => {
    api.addHook('onRequest', async (_req, reply) => { reply.header('Cache-Control', 'no-store'); });
    api.setErrorHandler((error, req, reply) => {
      if (error instanceof z.ZodError) return reply.code(400).send({ message: error.issues.map(issue => issue.message).join('; ') });
      if (error instanceof RfqError) return reply.code(error.status).send({ message: error.message });
      const status = (error as { statusCode?: number }).statusCode;
      if (status && status < 500) return reply.code(status).send({ message: 'Invalid request.' });
      req.log.error({ code: (error as { code?: string }).code }, 'RFQ request failed');
      return reply.code(500).send({ message: 'Could not complete the RFQ request.' });
    });
    async function actor(authorization: string | undefined, role: UserRole) {
      const { db, account } = await session.applicationUser(authorization);
      if (account?.role !== role) throw new RfqError(403, 'This action is unavailable for your account.');
      return { db, id: account.id };
    }
    registerExtractionRoutes(api, session, origin);
    api.post('/buyer/inquiries/batch', { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
      if (!allowsFrontendOrigin(origin, req.headers.origin)) throw new RfqError(403, 'Cross-origin batch submission is not allowed.');
      const { db, id } = await actor(req.headers.authorization, 'BUYER');
      try {
        return { data: await submitBuyerBatch(db, id, req.body) };
      } catch (error) {
        if (error instanceof BatchConflictError) return reply.code(409).send({ error: { code: 'IDEMPOTENCY_CONFLICT', message: error.message } });
        if (error instanceof z.ZodError) return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Review the highlighted line details before submitting.', details: error.issues },
        });
        throw error;
      }
    });

    api.get('/buyer/fabrics', async req => {
      const { db } = await actor(req.headers.authorization, 'BUYER');
      return browseBuyerCatalog(db, req.query);
    });
    api.post('/buyer/inquiries/from-fabric', async (req, reply) => {
      const { db, id } = await actor(req.headers.authorization, 'BUYER');
      return reply.code(201).send(await createFromFabric(db, id, validate(productionRfq, req.body)));
    });
    api.get('/buyer/inquiries', async req => {
      const { db, id } = await actor(req.headers.authorization, 'BUYER');
      const { q, status, page, submission } = validate(listQuery, req.query);
      let submittedIds: string[] | undefined;
      if (submission) {
        const receipt = await db.rfqBatch.findFirst({ where: { id: submission, buyerId: id }, select: { result: true } });
        const checked = batchResultSchema.safeParse(receipt?.result);
        if (!checked.success) throw new RfqError(404, 'Submission not found.');
        submittedIds = checked.data.lines.map(line => line.inquiryId);
      }
      const base = { ...quick, buyerId: id };
      const awaiting = { AND: [{ NOT: closed }, { NOT: quoted }] };
      const openQuoted = { AND: [{ NOT: closed }, quoted] };
      const filter = { all: {}, awaiting, quoted: openQuoted, closed }[status];
      const where: Prisma.CommunicationRequestWhereInput = {
        AND: [base, ...(submittedIds ? [{ id: { in: submittedIds } }] : [filter]), ...(!submittedIds && q ? [{ OR: [
          { rfqNumber: { contains: q, mode: 'insensitive' as const } },
          { fabricName: { contains: q, mode: 'insensitive' as const } },
        ] }] : [])],
      };
      const pageSize = submittedIds ? 200 : 20;
      const [rows, filteredTotal, total, withQuotes, openAwaiting, openWithQuotes, closedTotal, quickTotal] = await db.$transaction([
        db.communicationRequest.findMany({
          where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: submittedIds ? 0 : (page - 1) * pageSize, take: pageSize,
          select: { ...requestFields, requiredDeliveryDate: false, status: true, specPayload: true,
            _count: { select: { matches: true } },
            matches: {
              where: { OR: [{ status: 'FORWARDED_TO_SUPPLIER' }, { response: released }] },
              select: { status: true, response: { select: { id: true, status: true, price: true, leadTimeDays: true } } },
            },
          },
        }),
        db.communicationRequest.count({ where }),
        db.communicationRequest.count({ where: base }),
        db.communicationRequest.count({ where: { AND: [base, quoted] } }),
        db.communicationRequest.count({ where: { AND: [base, awaiting] } }),
        db.communicationRequest.count({ where: { AND: [base, openQuoted] } }),
        db.communicationRequest.count({ where: { AND: [base, closed] } }),
        db.communicationRequest.count({ where: { AND: [base, { specPayload: isQuickRfq() }] } }),
      ], { isolationLevel: 'RepeatableRead' });
      const items = rows.map(({ _count, matches, specPayload, ...row }) => {
        const spec = z.object({ data: z.object({
          weaveType: z.string().optional(), deliveryCity: z.string().nullable().optional(),
          deliveryState: z.string().nullable().optional(),
        }).optional() }).safeParse(specPayload).data;
        const quoteCount = matches.filter(({ response }) => response && released.status.in.includes(response.status)).length;
        return { ...row, isFabricQuickRfq: (specPayload as { origin?: string })?.origin === 'fabric_quick_rfq',
          weaveType: spec?.data?.weaveType,
          deliveryCity: spec?.data?.deliveryCity, deliveryState: spec?.data?.deliveryState,
          matchCount: _count.matches, forwardedCount: matches.filter(match => match.status === 'FORWARDED_TO_SUPPLIER').length,
          quoteCount, bestQuote: matches.flatMap(match => match.response && releasedStatuses.includes(match.response.status) ? [match.response] : []).sort((a, b) => Number(a.price) - Number(b.price))[0] || null };
      });
      return { items, filteredTotal, page: submittedIds ? 1 : page, pageSize, totals: {
        total, withQuotes, withoutQuotes: total - withQuotes, awaiting: openAwaiting, quoted: openWithQuotes, closed: closedTotal, quick: quickTotal,
      } };
    });
    api.get('/buyer/inquiries/:id', async req => {
      const { db, id: buyerId } = await actor(req.headers.authorization, 'BUYER');
      const { id } = validate(idSchema, req.params);
      const inquiry = await db.communicationRequest.findFirst({
        where: { id, buyerId, ...quick },
        select: {
          ...requestFields, buyerMessage: true, buyerImageUrls: true, status: true, specPayload: true,
          matches: { where: { response: { status: { in: ['APPROVED_FOR_REQUESTER', 'ACCEPTED_BY_BUYER'] } } },
            select: { response: { select: { ...quoteFields, adminReviewNote: false, notes: false, additionalNotes: false, totalValueEstimate: false } } } },
        },
      });
      if (!inquiry) throw new RfqError(404, 'Inquiry not found.');
      const { matches, specPayload, ...details } = inquiry;
      return { ...details, isFabricQuickRfq: (specPayload as { origin?: string })?.origin === 'fabric_quick_rfq',
        quotes: matches.flatMap(match => match.response ? [match.response] : [])
        .sort((a, b) => Number(a.price) - Number(b.price)) };
    });

    registerSupplierInquiryRoutes(api, session);

    api.get('/admin/rfq-review', async req => {
      const { db } = await actor(req.headers.authorization, 'ADMIN');
      const [matches, quotes, unmatched] = await Promise.all([
        db.communicationRequestMatch.findMany({
          where: { communicationRequest: quick, status: 'PENDING_ADMIN_REVIEW', supplier: { status: 'APPROVED' } },
          select: { id: true, score: true, explanation: true, communicationRequest: { select: { ...requestFields, buyerMessage: true } },
            supplier: { select: { companyName: true } } },
          orderBy: { createdAt: 'asc' }, take: 100,
        }),
        db.communicationRequestResponse.findMany({
          where: { status: 'PENDING_ADMIN_REVIEW', requestMatch: { communicationRequest: quick } },
          select: { ...quoteFields, supplier: { select: { companyName: true } },
            requestMatch: { select: { communicationRequest: { select: requestFields } } } },
          orderBy: { createdAt: 'asc' }, take: 100,
        }),
        db.communicationRequest.findMany({
          where: { ...quick, status: { notIn: ['closed', 'cancelled'] }, matches: { none: {} } },
          select: { ...requestFields, buyerMessage: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 100,
        }),
      ]);
      return { matches, quotes, unmatched };
    });
    api.post('/admin/rfq-review/inquiries/:id/match', async req => {
      const { db } = await actor(req.headers.authorization, 'ADMIN');
      const { id } = validate(idSchema, req.params);
      return db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM communication_requests WHERE id=${id} FOR UPDATE`;
        const inquiry = await tx.communicationRequest.findFirst({
          where: { id, ...quick, status: { notIn: ['closed', 'cancelled'] } }, select: { id: true },
        });
        if (!inquiry) throw new RfqError(404, 'Open buyer RFQ not found.');
        await generateMatchesForCommunicationRequest(tx, id);
        return { matchCount: await tx.communicationRequestMatch.count({ where: { communicationRequestId: id } }) };
      }, { timeout: 30000 });
    });
    api.post('/admin/rfq-review/matches/:id', async req => {
      const { db, id: adminReviewedByUserId } = await actor(req.headers.authorization, 'ADMIN');
      const { id } = validate(idSchema, req.params);
      const { decision, note } = validate(review, req.body);
      const approval = decision === 'approve';
      const result = await db.communicationRequestMatch.updateMany({
        where: { id, status: 'PENDING_ADMIN_REVIEW', communicationRequest: quick,
          ...(approval ? { supplier: { status: 'APPROVED' } } : {}) },
        data: { status: approval ? 'FORWARDED_TO_SUPPLIER' : 'REJECTED_BY_ADMIN',
          forwardedAt: approval ? new Date() : null, adminReviewedAt: new Date(), adminReviewedByUserId, adminReviewNote: note || null },
      });
      if (!result.count) throw new RfqError(409, 'This match is no longer eligible for review.');
      return { status: approval ? 'FORWARDED_TO_SUPPLIER' : 'REJECTED_BY_ADMIN' };
    });
    api.post('/admin/rfq-review/quotes/:id', async req => {
      const { db, id: adminReviewedByUserId } = await actor(req.headers.authorization, 'ADMIN');
      const { id } = validate(idSchema, req.params);
      const { decision, note } = validate(review, req.body);
      const status = decision === 'approve' ? 'APPROVED_FOR_REQUESTER' : 'REJECTED_BY_ADMIN';
      const result = await db.communicationRequestResponse.updateMany({
        where: { id, status: 'PENDING_ADMIN_REVIEW', requestMatch: { communicationRequest: quick } },
        data: { status, adminReviewedAt: new Date(), adminReviewedByUserId, adminReviewNote: note || null },
      });
      if (!result.count) throw new RfqError(409, 'This quote is no longer eligible for review.');
      return { status };
    });
  }, { prefix: '/api/v1' });
}
