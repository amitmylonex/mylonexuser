import type { BuyerAcknowledgement, PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';

export function normalizeBuyerPhone(phone?: string | null) {
  if (!phone || !/^\+?[\d\s().-]+$/.test(phone.trim())) return null;
  const raw = phone.trim(), digits = raw.replace(/\D/g, '');
  // The buyer profile is India-based. Explicit international prefixes are preserved.
  const number = raw.startsWith('00') ? digits.slice(2) : !raw.startsWith('+') && digits.length === 10 ? '91' + digits : digits;
  return /^[1-9]\d{9,14}$/.test(number) ? number : null;
}

export function buyerTemplate(job: Pick<BuyerAcknowledgement, 'rfqNumbers'>) {
  const name = process.env.WHATSAPP_TEMPLATE_NAME;
  if (!name || name === 'hello_world') throw new Error('BUYER_TEMPLATE_REQUIRED');
  const shown: string[] = [];
  for (const number of job.rfqNumbers) {
    if ([...shown, number].join(', ').length > 850) break;
    shown.push(number);
  }
  const remaining = job.rfqNumbers.length - shown.length;
  const reference = job.rfqNumbers.length === 1 ? job.rfqNumbers[0] :
    `${job.rfqNumbers.length} inquiries: ${shown.join(', ')}${remaining ? `; and ${remaining} more (see Inquiries)` : ''}`;
  return { name, language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US' },
    components: [{ type: 'body', parameters: [{ type: 'text', text: reference }] }] };
}

export type SendResult = { status: 'ACCEPTED'; messageId: string } | { status: 'FAILED' | 'UNCERTAIN' | 'RETRY'; code: string };
export async function sendBuyerTemplate(job: BuyerAcknowledgement): Promise<SendResult> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN, phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const version = process.env.WHATSAPP_GRAPH_API_VERSION;
  if (!token || !phoneId || !version || !/^v\d+\.\d+$/.test(version)) return { status: 'FAILED', code: 'CONFIGURATION' };
  let template;
  try { template = buyerTemplate(job); } catch { return { status: 'FAILED', code: 'BUYER_TEMPLATE_REQUIRED' }; }
  try {
    const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(phoneId)}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: job.recipient,
        type: 'template', template, biz_opaque_callback_data: job.id }), signal: AbortSignal.timeout(10000),
    });
    const body = await response.json() as { messages?: { id?: string }[]; error?: { code?: number } };
    if (response.ok && body.messages?.[0]?.id) return { status: 'ACCEPTED', messageId: body.messages[0].id };
    // Only an explicit rate-limit rejection is retried. 5xx/invalid responses may hide acceptance.
    return { status: response.status === 429 && body.error ? 'RETRY' : response.status >= 500 || response.ok ? 'UNCERTAIN' : 'FAILED',
      code: typeof body.error?.code === 'number' ? String(body.error.code) : 'PROVIDER_RESPONSE' };
  } catch { return { status: 'UNCERTAIN', code: 'TRANSPORT' }; }
}

export async function runBuyerAcknowledgement(db: PrismaClient, id: string, send = sendBuyerTemplate) {
  const job = await db.buyerAcknowledgement.findFirst({ where: { id, status: 'QUEUED', nextAttemptAt: { lte: new Date() } } });
  if (!job) return;
  const claim = await db.buyerAcknowledgement.updateMany({ where: { id, status: 'QUEUED', attempts: job.attempts },
    data: { status: 'SENDING', attempts: { increment: 1 } } });
  if (!claim.count) return;
  const buyer = await db.buyerProfile.findUnique({ where: { userId: job.buyerId }, select: { whatsappConsent: true, phone: true } });
  if (!buyer?.whatsappConsent || normalizeBuyerPhone(buyer.phone) !== job.recipient) {
    await db.buyerAcknowledgement.updateMany({ where: { id, status: 'SENDING' }, data: { status: 'SKIPPED_PREFERENCE_CHANGED' } });
    return;
  }
  let result: SendResult;
  try { result = await send(job); } catch { result = { status: 'UNCERTAIN', code: 'TRANSPORT' }; }
  await db.buyerAcknowledgement.updateMany({ where: { id, status: 'SENDING' }, data: result.status === 'ACCEPTED'
    ? { status: 'ACCEPTED', messageId: result.messageId, errorCode: null }
    : { status: result.status === 'RETRY' ? job.attempts < 2 ? 'QUEUED' : 'FAILED' : result.status,
      errorCode: result.code, nextAttemptAt: new Date(Date.now() + 30000 * 2 ** job.attempts) } });
}

export async function recordBuyerDelivery(db: PrismaClient, event: { id: string; status: string; biz_opaque_callback_data?: string }) {
  const status = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED' }[event.status];
  if (!status) return;
  const allowed = status === 'READ' ? ['SENDING', 'UNCERTAIN', 'ACCEPTED', 'SENT', 'DELIVERED'] : status === 'DELIVERED'
    ? ['SENDING', 'UNCERTAIN', 'ACCEPTED', 'SENT'] : ['SENDING', 'UNCERTAIN', 'ACCEPTED'];
  await db.buyerAcknowledgement.updateMany({ where: { OR: [{ messageId: event.id },
    ...(event.biz_opaque_callback_data ? [{ id: event.biz_opaque_callback_data, messageId: null }] : [])], status: { in: allowed } },
    data: { status, messageId: event.id } });
}

export function startBuyerDeliveryWorker(app: FastifyInstance, db: PrismaClient | null) {
  if (!db || process.env.WHATSAPP_ENABLED !== 'true') return;
  let running: Promise<void> | undefined;
  const tick = async () => {
    // Never reclaim SENDING after a crash: reconcile by callback or with Meta first.
    const jobs = await db.buyerAcknowledgement.findMany({ where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() } },
      orderBy: { createdAt: 'asc' }, take: 20, select: { id: true } });
    for (const job of jobs) await runBuyerAcknowledgement(db, job.id);
  };
  const timer = setInterval(() => {
    if (!running && process.env.WHATSAPP_ENABLED === 'true') running = tick().catch(() => app.log.error('Buyer WhatsApp worker failed')).finally(() => { running = undefined; });
  }, 1000);
  timer.unref();
  app.log.info('Buyer WhatsApp delivery worker started');
  app.addHook('preClose', async () => { clearInterval(timer); await running; });
}
