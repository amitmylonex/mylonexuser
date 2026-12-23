import { startBuyerDeliveryWorker } from './modules/rfqs/whatsapp/buyer-delivery.js';
import { startSupplierReplyWorker } from './modules/rfqs/whatsapp/supplier-replies.js';
import Fastify, { LogController } from 'fastify';
import cors from '@fastify/cors';
import type { AppConfig } from './config.js';
import { frontendOrigins } from './infrastructure/frontend-origins.js';
import { createServices } from './infrastructure/services.js';
import { registerHomeCatalog } from './modules/catalog/routes.js';
import { registerBuyerAuth } from './modules/auth/routes.js';
import { createSessionVerifier } from './modules/auth/verify-session.js';
import { registerLocalAuthRoutes } from './modules/auth/local/routes.js';
import { registerRfqRoutes } from './modules/rfqs/routes.js';
import { registerWhatsAppWebhook } from './modules/rfqs/whatsapp/inbound.js';
import { registerChatRoutes } from './modules/chat/routes.js';
import { registerProfileRoutes } from './modules/profile/profile.routes.js';
import { registerSupplierAccountRoutes } from './modules/suppliers/account.routes.js';
import { registerSupplierWorkspace } from './modules/suppliers/workspace.routes.js';

export async function buildApp(config: AppConfig) {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL || 'info' },
    logController: new LogController({ disableRequestLogging: true }),
  });
  const frontends = frontendOrigins(config);
  const origins = config.adminOrigin ? [...frontends, config.adminOrigin] : frontends;
  await app.register(cors, { origin: origins, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'] });

  app.get('/api/v1/health', async () => ({ status: 'ok', service: 'mylonex_br' }));
  const { db, buyerAuth, localAuth } = createServices(app, config);
  const session = () => createSessionVerifier(buyerAuth, localAuth);
  registerHomeCatalog(app, db);
  await registerBuyerAuth(app, config.frontendOrigin, buyerAuth, localAuth);
  await registerLocalAuthRoutes(app, localAuth?.service ?? null);
  await registerRfqRoutes(app, session(), frontends);
  await registerWhatsAppWebhook(app, db);
  await registerChatRoutes(app, session(), frontends);
  await registerProfileRoutes(app, session(), frontends);
  await registerSupplierAccountRoutes(app, session(), frontends);
  await registerSupplierWorkspace(app, session());
  app.get('/api/v1/ready', async (_req, reply) => {
    if (!db) return reply.code(503).send({ status: 'unavailable' });
    try { await db.$queryRaw`SELECT 1`; return { status: 'ready' }; }
    catch { return reply.code(503).send({ status: 'unavailable' }); }
  });

  app.addHook('onReady', async () => { startBuyerDeliveryWorker(app, db); startSupplierReplyWorker(app, db); });
  return app;
}
