import type { Prisma, PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createSupplierQuoteFlowToken } from './whatsapp-flow-token.js';
import { buildSupplierRfqWhatsAppPayload } from './supplier-payload.js';

export function supplierPhone(phone: string | null, country?: string | null) {
  if (!phone || !/^\+?[\d ()-]+$/.test(phone.trim())) return null;
  const raw = phone.trim(), digits = raw.replace(/\D/g, '');
  const number = raw.startsWith('00') ? digits.slice(2) : !raw.startsWith('+') && digits.length === 10 &&
    /^(91|\+91|india|in)$/i.test(country || '91') ? '91' + digits : digits;
  return /^[1-9]\d{9,14}$/.test(number) ? number : null;
}
const replySchema = z.object({ matchId: z.string(), text: z.string().max(2000), correction: z.boolean() });
export async function queueSupplierReply(tx: Prisma.TransactionClient, inboundId: string, matchId: string, text: string, correction = false) {
  await tx.whatsAppWebhookEvent.createMany({ data: [{ id: 'outbound:supplier-reply:' + inboundId,
    eventType: 'supplier-reply', status: 'QUEUED', error: JSON.stringify(replySchema.parse({ matchId, text, correction })) }], skipDuplicates: true });
}

export function correctionTemplate(match: { id: string; supplierId: string; communicationRequestId: string; quoteDeadlineAt: Date | null;
  supplier: { companyName: string }; communicationRequest: Parameters<typeof buildSupplierRfqWhatsAppPayload>[0]['inquiry'] }, to: string) {
  const templateName = process.env.WHATSAPP_SUPPLIER_RFQ_TEMPLATE;
  const index = Number(process.env.WHATSAPP_SUPPLIER_RFQ_FLOW_BUTTON_INDEX);
  if (templateName !== 'rfq_new_enquiry' || !process.env.WHATSAPP_SUPPLIER_RFQ_FLOW_BUTTON_INDEX || !Number.isInteger(index) || index < 0 || index > 9)
    throw new Error('Supplier Flow template configuration is missing');
  return buildSupplierRfqWhatsAppPayload({ inquiry: match.communicationRequest, supplier: { companyName: match.supplier.companyName, normalizedPhone: to },
    templateName, templateLanguage: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en', matchId: match.id, quoteDeadline: match.quoteDeadlineAt,
    flowButtonIndex: index, flowToken: createSupplierQuoteFlowToken(match.id, match.supplierId, match.communicationRequestId),
    variableCount: process.env.WHATSAPP_SUPPLIER_RFQ_VARIABLE_COUNT === '10' ? 10 : 13 });
}

export async function runSupplierReply(db: PrismaClient, id: string, send = fetch) {
  const job = await db.whatsAppWebhookEvent.findFirst({ where: { id, eventType: 'supplier-reply', status: 'QUEUED' } });
  if (!job) return;
  const input = replySchema.parse(JSON.parse(job.error || '{}'));
  const token = process.env.WHATSAPP_ACCESS_TOKEN, phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID, version = process.env.WHATSAPP_GRAPH_API_VERSION;
  if (!token || !phoneId || !version || !/^v\d+\.\d+$/.test(version)) return;
  const match = await db.communicationRequestMatch.findFirst({ where: { id: input.matchId,
    status: input.correction ? 'FORWARDED_TO_SUPPLIER' : { in: ['FORWARDED_TO_SUPPLIER', 'REJECTED_BY_SUPPLIER'] },
    supplier: { status: 'APPROVED', whatsappConsent: true, whatsappConsentAt: { not: null } } }, include: { supplier: true, communicationRequest: true, response: true } });
  const to = match && supplierPhone(match.supplier.phone, match.supplier.phoneCountryCode);
  const eligible = match && to && Date.now() - job.createdAt.getTime() < 23 * 3600000;
  const open = eligible && ['pending', 'approved', 'open', 'active', 'forwarded', 'in_progress', 'quoted'].includes(match.communicationRequest.status.toLowerCase()) &&
    (!match.quoteDeadlineAt || match.quoteDeadlineAt > new Date()) && (!match.response || match.response.status === 'REJECTED_BY_ADMIN');
  let template;
  // Build before claiming: configuration failures must leave the job retryable.
  if (input.correction && open) template = correctionTemplate(match, to);
  const claim = await db.whatsAppWebhookEvent.updateMany({ where: { id, status: 'QUEUED' }, data: { status: 'SENDING' } });
  if (!claim.count) return;
  let status = eligible ? 'PROCESSED' : 'SKIPPED';
  try {
    if (eligible) {
      const messages = [{ messaging_product: 'whatsapp', to, type: 'text', text: { body: input.text } }, ...(template ? [template] : [])];
      for (const message of messages) {
        const response = await send(`https://graph.facebook.com/${version}/${phoneId}/messages`, { method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(message), signal: AbortSignal.timeout(10000) });
        const body = await response.json() as { messages?: { id?: string }[] };
        if (!response.ok || !body.messages?.[0]?.id) { status = response.status >= 500 || response.ok ? 'UNCERTAIN' : 'FAILED'; break; }
      }
    }
  } catch { status = 'UNCERTAIN'; }
  // Never retry ambiguous sends or overwrite the original RFQ delivery evidence.
  await db.whatsAppWebhookEvent.updateMany({ where: { id, status: 'SENDING' }, data: { status } });
}
export function startSupplierReplyWorker(app: FastifyInstance, db: PrismaClient | null) {
  if (!db || process.env.WHATSAPP_ENABLED !== 'true') return;
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (running) return;
    running = (async () => {
      const jobs = await db.whatsAppWebhookEvent.findMany({ where: { eventType: 'supplier-reply', status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, take: 20, select: { id: true } });
      for (const job of jobs) await runSupplierReply(db, job.id);
    })().catch(() => app.log.error('Supplier WhatsApp reply worker failed')).finally(() => { running = undefined; });
  }, 1000);
  timer.unref();
  app.addHook('preClose', async () => { clearInterval(timer); await running; });
}
