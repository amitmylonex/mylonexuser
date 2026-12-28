import { startBuyerDeliveryWorker } from './modules/rfqs/whatsapp/buyer-delivery.js';
import { startSupplierReplyWorker } from './modules/rfqs/whatsapp/supplier-replies.js';
import Fastify, { LogController } from 'fastify';
import cors from '@fastify/cors';
import type { AppConfig } from './config.js';
import { databaseErrorDetails } from './infrastructure/database-error.js';
import { frontendOrigins } from './infrastructure/frontend-origins.js';
import { createServices } from './infrastructure/services.js';
import { registerHomeCatalog } from './modules/catalog/routes.js';
import { registerBuyerAuth } from './modules/auth/routes.js';
import { createSessionVerifier } from './modules/auth/verify-session.js';
import { registerLocalAuthRoutes } from './modules/auth/local/routes.js';
import { registerRfqRoutes } from './modules/rfqs/routes.js';
import { registerWhatsAppWebhook } from './modules/rfqs/whatsapp/inbound.js';
// AI chat is hidden until launch.
// import { registerChatRoutes } from './modules/chat/routes.js';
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
  // AI chat is hidden until launch: await registerChatRoutes(app, session(), frontends);
  await registerProfileRoutes(app, session(), frontends);
  await registerSupplierAccountRoutes(app, session(), frontends);
  await registerSupplierWorkspace(app, session());
  app.get('/api/v1/ready', async (_req, reply) => {
    if (!db) return reply.code(503).send({ status: 'unavailable' });
    try { await db.$queryRaw`SELECT 1`; return { status: 'ready' }; }
    catch (error) {
      const details = databaseErrorDetails(error);
      app.log.error(details, 'Database is not reachable');
      // Local development only: say why, and which host, but never the user or password.
      if (process.env.NODE_ENV === 'production' || !config.frontendOrigin.startsWith('http://localhost')) return reply.code(503).send({ status: 'unavailable' });
      return reply.code(503).send({ status: 'unavailable', ...details, database: databaseHost(config.databaseUrl) });
    }
  });

  app.addHook('onReady', async () => { startBuyerDeliveryWorker(app, db); startSupplierReplyWorker(app, db); });
  return app;
}

function databaseHost(databaseUrl: string) {
  try { return new URL(databaseUrl).host; } catch { return 'invalid DATABASE_URL'; }
}
