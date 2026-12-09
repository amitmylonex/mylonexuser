import { recordBuyerDelivery } from './buyer-delivery.js';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { BuyerAccessError } from '../../auth/access-error.js';
import { quote } from '../schema.js';
import { writeQuote } from '../service.js';
import { verifySupplierQuoteFlowToken } from './whatsapp-flow-token.js';
import { parseFlowQuote, validateSupplierQuote } from './whatsapp-quote-parser.js';
import { whatsAppWebhookSchema, type WhatsAppInboundMessage } from './whatsapp-webhook-schema.js';
import { prepareWhatsAppQuoteMetadata } from './quote-metadata.js';
import { queueSupplierReply, supplierPhone } from './supplier-replies.js';

function phoneNumber(phone: string | null, country?: string | null) {
  if (!phone) return null;
  const source = phone.trim();
  const digits = source.replace(/\D/g, '');
  const number = source.startsWith('00') ? digits.slice(2) :
    !source.startsWith('+') && digits.length === 10 && country?.replace(/\D/g, '') === '91' ? '91' + digits : digits;
  return /^[1-9]\d{9,14}$/.test(number) ? number : null;
}

export async function processFlowReply(db: PrismaClient, message: WhatsAppInboundMessage) {
  const flow = message.interactive?.nfm_reply;
  if (!flow || message.type !== 'interactive') return false;
  const raw = parseFlowQuote(flow.response_json);
  const claims = verifySupplierQuoteFlowToken(flow.flow_token?.trim() || raw.flowToken?.trim());
  const sender = phoneNumber(message.from);
  if (!claims || !sender) return false;

  return db.$transaction(async tx => {
    const claim = await tx.whatsAppWebhookEvent.createMany({
      data: [{ id: message.id, eventType: 'message' }], skipDuplicates: true,
    });
    if (!claim.count) return false;
    const match = await tx.communicationRequestMatch.findFirst({
      where: { id: claims.matchId, supplierId: claims.supplierId, communicationRequestId: claims.requestId,
        status: 'FORWARDED_TO_SUPPLIER', supplier: { status: 'APPROVED', whatsappConsent: true, whatsappConsentAt: { not: null } } },
      select: { supplier: true, communicationRequest: { select: { quantity: true, rfqNumber: true } } },
    });
    let saved = false;
    let error = 'Unverified supplier or inactive match';
    if (match && supplierPhone(match.supplier.phone, match.supplier.phoneCountryCode) === sender) {
      const parsed = validateSupplierQuote(raw, match.communicationRequest.quantity);
      if (parsed.valid) {
        const v = parsed.quote;
        try {
          const input = quote.parse({
            price: v.price_per_m, leadTimeDays: v.lead_time_days, moq: v.moq_total,
            dispatchLocation: match.supplier.dispatchLocation?.trim() || match.supplier.city?.trim() || 'Unspecified (WhatsApp submission)',
            sampleAvailability: v.sample_summary, notes: v.remarks ?? undefined,
            additionalNotes: prepareWhatsAppQuoteMetadata(JSON.stringify({
              version: 1, submittedVia: 'whatsapp', source: 'FLOW', priceBasis: v.price_basis,
              priceValidity: v.price_validity, moqPerColour: v.moq_per_colour, sampleStatus: v.sample_status,
              sampleYardageM: v.sample_yardage_m, sampleLeadTimeDays: v.sample_lead_time_days, samplingPrice: v.sampling_price,
              remarks: v.remarks, submittedAt: new Date().toISOString(), inboundMessageId: message.id,
            })),
          });
          await writeQuote(tx, match.supplier.userId, claims.matchId, input);
          await tx.communicationRequestMatch.update({ where: { id: claims.matchId }, data: { whatsappStatus: 'QUOTED' } });
          saved = true;
        } catch (failure) {
          if (!(failure instanceof BuyerAccessError)) throw failure;
          error = failure.message;
        }
      } else {
        error = parsed.errors.join('; ');
        await queueSupplierReply(tx, message.id, claims.matchId,
          `Quote for ${match.communicationRequest.rfqNumber} was not saved: ${error}. Use Submit Quote on the fresh form to correct and resubmit. If it does not arrive, use the supplier portal.`, true);
      }
      if (saved) await queueSupplierReply(tx, message.id, claims.matchId, `Your quote for ${match.communicationRequest.rfqNumber} has been saved for Admin review.`);
      else if (parsed.valid) await queueSupplierReply(tx, message.id, claims.matchId, `Your quote could not be saved: ${error}. Check the supplier portal for its current status.`);
    }
    await tx.whatsAppWebhookEvent.update({ where: { id: message.id }, data: { status: 'PROCESSED', error: saved ? null : error } });
    return saved;
  });
}

export async function processSupplierAction(db: PrismaClient, message: WhatsAppInboundMessage) {
  const sender = phoneNumber(message.from);
  if (!sender) return false;
  const text = message.text?.body || '';
  const action = message.button?.payload || message.button?.text || message.interactive?.button_reply?.id || message.interactive?.button_reply?.title || '';
  const edit = /\b(edit|correct|revise|resubmit)\b.*\bquote\b|\bquote\b.*\b(edit|correct|revise|resubmit)\b/i.test(text);
  if (!edit && !/can't supply|cant_supply|cannot_supply|need.clarification|submit.quote/i.test(action)) return false;
  const reference = text.match(/\bRFQ-\d{8}-\d{4,}\b/i)?.[0].toUpperCase();
  return db.$transaction(async tx => {
    const matches = await tx.communicationRequestMatch.findMany({ where: { status: 'FORWARDED_TO_SUPPLIER',
      supplier: { status: 'APPROVED', whatsappConsent: true, whatsappConsentAt: { not: null },
        phone: { in: [sender, '+' + sender, sender.startsWith('91') ? sender.slice(2) : sender] } },
      ...(reference ? { communicationRequest: { rfqNumber: reference } } : message.context?.id ? { whatsappMessageId: message.context.id } : {}),
    }, include: { supplier: true, communicationRequest: true, response: true }, take: 2 });
    const match = matches.filter(m => supplierPhone(m.supplier.phone, m.supplier.phoneCountryCode) === sender)[0];
    if (!match || !reference && !message.context?.id && matches.length !== 1) return false;
    const claim = await tx.whatsAppWebhookEvent.createMany({ data: [{ id: message.id, eventType: 'message' }], skipDuplicates: true });
    if (!claim.count) return false;
    const open = ['pending', 'approved', 'open', 'active', 'forwarded', 'in_progress', 'quoted'].includes(match.communicationRequest.status.toLowerCase()) &&
      (!match.quoteDeadlineAt || match.quoteDeadlineAt > new Date());
    const canQuote = open && (!match.response || match.response.status === 'REJECTED_BY_ADMIN');
    let reply: string;
    let correction = false;
    if (edit || /submit.quote/i.test(action)) {
      correction = Boolean(reference || message.context?.id) && canQuote;
      reply = !reference && !message.context?.id ? `Send Edit quote ${match.communicationRequest.rfqNumber} to request a fresh form.` :
        canQuote ? `Use Submit Quote on the fresh form for ${match.communicationRequest.rfqNumber}. Enter price validity as 48 hours, 3 days or 1 week.` :
        'This quote is already saved or the RFQ is closed/expired. Please check the supplier portal.';
    } else if (!open || match.response) reply = 'This RFQ already has a response or is no longer open. Please check the supplier portal.';
    else if (/can't supply|cant_supply|cannot_supply/i.test(action)) {
      await tx.communicationRequestMatch.updateMany({ where: { id: match.id, status: 'FORWARDED_TO_SUPPLIER', response: { is: null } },
        data: { status: 'REJECTED_BY_SUPPLIER', supplierRejectionReason: 'Supplier selected Can’t Supply on WhatsApp', supplierRejectedAt: new Date(), supplierRejectedByUserId: match.supplier.userId } });
      // Dashboard records the decline; a non-forwarded match is not eligible for further invitations.
      reply = 'Your inability to supply this RFQ has been recorded.';
    } else {
      await tx.communicationRequestMatch.updateMany({ where: { id: match.id, status: 'FORWARDED_TO_SUPPLIER' }, data: { whatsappStatus: 'CLARIFYING' } });
      reply = `Your clarification request for ${match.communicationRequest.rfqNumber} has been recorded for Admin.`;
    }
    await queueSupplierReply(tx, message.id, match.id, reply, correction);
    await tx.whatsAppWebhookEvent.update({ where: { id: message.id }, data: { status: 'PROCESSED' } });
    return true;
  });
}

async function recordSupplierDelivery(db: PrismaClient, event: { id: string; status: string; timestamp: string }) {
  const state = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED' }[event.status];
  if (!state) return;
  const allowed = state === 'READ' ? ['QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'AMBIGUOUS_ERROR'] :
    state === 'DELIVERED' ? ['QUEUED', 'SENDING', 'SENT', 'AMBIGUOUS_ERROR'] : ['QUEUED', 'SENDING', 'AMBIGUOUS_ERROR'];
  const field = { SENT: 'whatsappSentAt', DELIVERED: 'whatsappDeliveredAt', READ: 'whatsappReadAt' }[state];
  await db.communicationRequestMatch.updateMany({ where: { whatsappMessageId: event.id, whatsappStatus: { in: allowed } },
    data: { whatsappStatus: state, ...(field ? { [field]: new Date(Number(event.timestamp) * 1000) } : {}) } });
}

export async function registerWhatsAppWebhook(app: FastifyInstance, db: PrismaClient | null) {
  await app.register(async api => {
    api.removeContentTypeParser('application/json');
    api.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    api.get('/webhook', async (req, reply) => {
      const query = req.query as Record<string, string>;
      const token = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
      if (!token || query['hub.mode'] !== 'subscribe' || query['hub.verify_token'] !== token || typeof query['hub.challenge'] !== 'string') {
        return reply.code(403).send({ message: 'Could not verify webhook.' });
      }
      return reply.type('text/plain').send(query['hub.challenge']);
    });
    api.post('/webhook', { bodyLimit: 256 * 1024 }, async (req, reply) => {
      const secret = process.env.WHATSAPP_APP_SECRET, phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      if (!db || !secret || !phoneId || process.env.WHATSAPP_ENABLED !== 'true') return reply.code(503).send({ message: 'Webhook is disabled.' });
      const sig = req.headers['x-hub-signature-256'];
      if (!Buffer.isBuffer(req.body) || typeof sig !== 'string' || !/^sha256=[a-f0-9]{64}$/i.test(sig)) return reply.code(401).send();
      const expected = createHmac('sha256', secret).update(req.body).digest();
      if (!timingSafeEqual(expected, Buffer.from(sig.slice(7), 'hex'))) return reply.code(401).send();
      let raw;
      try { raw = JSON.parse(req.body.toString('utf8')); } catch { return reply.code(400).send(); }
      const parsed = whatsAppWebhookSchema.safeParse(raw);
      if (!parsed.success) return reply.code(400).send();
      for (const entry of parsed.data.entry ?? []) for (const change of entry.changes ?? []) {
        if (change.value?.metadata?.phone_number_id !== phoneId) continue;
        for (const status of change.value.statuses ?? []) { await recordBuyerDelivery(db, status); await recordSupplierDelivery(db, status); }
        for (const message of change.value.messages ?? []) {
          if (message.interactive?.nfm_reply) await processFlowReply(db, message);
          else await processSupplierAction(db, message);
        }
      }
      return { ok: true };
    });
  }, { prefix: '/api/v1/whatsapp' });
}
