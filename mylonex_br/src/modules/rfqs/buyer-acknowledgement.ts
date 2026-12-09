import type { Prisma } from '@prisma/client';
import { normalizeBuyerPhone } from './whatsapp/buyer-delivery.js';

// Called only inside the RFQ transaction; never contacts the provider.
export async function enqueueBuyerAcknowledgement(tx: Prisma.TransactionClient, id: string, buyerId: string, rfqNumbers: string[]) {
  const buyer = await tx.buyerProfile.findUnique({ where: { userId: buyerId }, select: { phone: true, whatsappConsent: true } });
  const recipient = normalizeBuyerPhone(buyer?.phone);
  await tx.buyerAcknowledgement.create({ data: { id, buyerId, rfqNumbers, recipient, nextAttemptAt: new Date(),
    status: !buyer?.whatsappConsent ? 'SKIPPED_NO_CONSENT' : !recipient ? 'SKIPPED_INVALID_PHONE' : 'QUEUED' } });
}
