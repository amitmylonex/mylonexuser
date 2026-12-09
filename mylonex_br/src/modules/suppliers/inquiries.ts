import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { BuyerAccessError } from '../auth/access-error.js';

export const supplierQuery = z.object({
  q: z.string().trim().max(200).default(''),
  status: z.enum(['all', 'awaiting', 'quoted', 'declined']).default('all'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
export const supplierRequestFields = {
  id: true, rfqNumber: true, fabricName: true, quantity: true, deliveryPincode: true,
  productionCycle: true, requiredDeliveryDate: true, targetPriceMin: true, targetPriceMax: true,
  createdAt: true, status: true,
} satisfies Prisma.CommunicationRequestSelect;
export const supplierQuoteFields = {
  id: true, price: true, supplierOriginalPrice: true, leadTimeDays: true, moq: true, dispatchLocation: true, quoteType: true,
  status: true, submissionRevision: true, adminReviewNote: true, notes: true, sampleAvailability: true,
} satisfies Prisma.CommunicationRequestResponseSelect;

// Never expose raw specPayload, contact fields, buyer identity, image URLs or
// arbitrary buyer text. Legacy message strings can contain embedded contacts.
export function privateRequirementText(value: string) {
  return value.replace(/https?:\/\/\S+|www\.\S+/gi, '[link withheld]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email withheld]')
    .replace(/(?:\+?\d[\d ()-]{7,}\d)/g, '[contact withheld]');
}
export function supplierFilter(userId: string): Prisma.CommunicationRequestMatchWhereInput {
  return { supplier: { userId, status: 'APPROVED' },
    status: { in: ['FORWARDED_TO_SUPPLIER', 'REJECTED_BY_SUPPLIER'] },
    communicationRequest: { requesterRole: 'BUYER' } };
}
function safeSpecs(payload: unknown) {
  const raw = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const data = raw.data && typeof raw.data === 'object' ? raw.data as Record<string, unknown> : {};
  const selectedShades = Array.isArray(raw.selectedShades) ? raw.selectedShades.slice(0, 100).flatMap(shade => {
    if (!shade || typeof shade !== 'object') return [];
    const item = shade as Record<string, unknown>;
    return typeof item.name === 'string' ? [item.name + (typeof item.millCode === 'string' ? ` (${item.millCode})` : '')] : [];
  }).join(', ') : undefined;
  const values: Record<string, unknown> = { composition: raw.composition, fabricStructure: raw.fabricStructure, quantityPerShadeMeters: raw.quantityPerShadeMeters, selectedShades, ...data };
  return Object.fromEntries(['composition', 'fabricStructure', 'selectedShades', 'quantityPerShadeMeters', 'weaveType', 'knitType', 'gsm', 'gsmMin', 'gsmMax', 'width', 'fabricState', 'yarnType', 'construction', 'count', 'deliveryCity', 'deliveryState']
    .filter(key => ['string', 'number'].includes(typeof values[key]))
    .map(key => [key, privateRequirementText(String(values[key]).slice(0, 500))]));
}
export async function requireSupplier(db: PrismaClient, userId: string, approved = true) {
  const profile = await db.supplierProfile.findUnique({ where: { userId }, select: { id: true, status: true } });
  if (!profile) throw new BuyerAccessError(409, 'Your supplier profile is missing. Contact support.');
  if (profile.status === 'DELETED') throw new BuyerAccessError(403, 'This supplier account is deleted. Contact support.');
  if (approved && profile.status !== 'APPROVED') throw new BuyerAccessError(403, `Your supplier account is ${profile.status.toLowerCase()}. Marketplace access requires approval.`);
  return profile;
}
export async function listSupplierInquiries(db: PrismaClient, userId: string, raw: unknown) {
  await requireSupplier(db, userId);
  const { q, status, page } = supplierQuery.parse(raw);
  const base = supplierFilter(userId);
  const awaiting: Prisma.CommunicationRequestMatchWhereInput = { status: 'FORWARDED_TO_SUPPLIER', OR: [{ response: { is: null } }, { response: { status: 'REJECTED_BY_ADMIN' } }] };
  const quoted: Prisma.CommunicationRequestMatchWhereInput = { status: 'FORWARDED_TO_SUPPLIER', response: { is: { status: { not: 'REJECTED_BY_ADMIN' } } } };
  const declined: Prisma.CommunicationRequestMatchWhereInput = { status: 'REJECTED_BY_SUPPLIER' };
  const where: Prisma.CommunicationRequestMatchWhereInput = { AND: [base, { all: {}, awaiting, quoted, declined }[status],
    ...(q ? [{ communicationRequest: { OR: [{ fabricName: { contains: q, mode: 'insensitive' as const } }, { rfqNumber: { contains: q, mode: 'insensitive' as const } }] } }] : [])] };
  const [items, filteredTotal, total, pending, responded, declinedCount] = await db.$transaction([
    db.communicationRequestMatch.findMany({ where, orderBy: [{ forwardedAt: 'desc' }, { id: 'desc' }], take: 20, skip: (page - 1) * 20,
      select: { id: true, status: true, forwardedAt: true, supplierRejectedAt: true, supplierRejectionReason: true,
        communicationRequest: { select: supplierRequestFields }, response: { select: { status: true } } } }),
    db.communicationRequestMatch.count({ where }), db.communicationRequestMatch.count({ where: base }),
    db.communicationRequestMatch.count({ where: { AND: [base, awaiting] } }),
    db.communicationRequestMatch.count({ where: { AND: [base, quoted] } }),
    db.communicationRequestMatch.count({ where: { AND: [base, declined] } }),
  ], { isolationLevel: 'RepeatableRead' });
  return { items: items.map(item => ({ ...item, communicationRequest: { ...item.communicationRequest, fabricName: privateRequirementText(item.communicationRequest.fabricName) } })), filteredTotal, page, pageSize: 20, totalPages: Math.max(1, Math.ceil(filteredTotal / 20)), totals: { total, pending, responded, declined: declinedCount } };
}
export async function supplierInquiry(db: PrismaClient, userId: string, id: string) {
  await requireSupplier(db, userId);
  const match = await db.communicationRequestMatch.findFirst({ where: { AND: [supplierFilter(userId), { id }] }, select: {
    id: true, status: true, forwardedAt: true, quoteDeadlineAt: true, supplierRejectionReason: true, supplierRejectedAt: true,
    communicationRequest: { select: { ...supplierRequestFields, buyerMessage: true, specPayload: true } }, response: { select: supplierQuoteFields },
  } });
  if (!match) throw new BuyerAccessError(404, 'Request match not found or unauthorized.');
  const { specPayload, ...request } = match.communicationRequest;
  const { supplierOriginalPrice, ...response } = match.response || { supplierOriginalPrice: null };
  return { ...match, response: match.response ? { ...response, price: supplierOriginalPrice ?? match.response.price,
    adminReviewNote: match.response.adminReviewNote ? privateRequirementText(match.response.adminReviewNote) : null } : null,
    communicationRequest: { ...request, fabricName: privateRequirementText(request.fabricName), buyerMessage: privateRequirementText(request.buyerMessage), specifications: safeSpecs(specPayload) } };
}
