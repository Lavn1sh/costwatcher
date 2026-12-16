import express from 'express';
import cors from 'cors';
import path from 'path';
import pinoHttp from 'pino-http';
import rateLimit from 'express-rate-limit';
// @ts-ignore
import RedisStore from 'rate-limit-redis';
import { connection as redisConnection } from './jobs/queue';
import { MetricsService } from './services/metrics.service';
import { db } from './db/client';
import { logger } from './utils/logger';
import authRouter from './routes/auth';
import { dashboardRoutes } from './api/dashboardRoutes';
import alertsRouter from './routes/alerts';
import { teamsRouter } from './routes/teams';
import { orgRouter } from './routes/org';
import { proxyRouter } from './routes/proxy';
import { invitationsRouter } from './routes/invitations';
import { providersRouter } from './routes/providers';
import { policiesRouter } from './routes/policies';
import { budgetsRouter } from './routes/budgets';
import { pricingRouter } from './routes/pricing';
import { docsRouter } from './routes/docs';
import { billingRouter, billingWebhookRouter } from './routes/billing';
import { adminRouter } from './routes/admin';
import { parseTrustProxy, getServiceRole, ServiceRole } from './config/runtime';
import { securityHeaders } from './middleware/security';

export interface CreateAppOptions {
  enableHttpLogging?: boolean;
  enableRateLimiting?: boolean;
  serveStaticFrontend?: boolean;
  serviceRole?: ServiceRole;
}

export function createApp(options: CreateAppOptions = {}): express.Express {
  const {
    enableHttpLogging = !process.env.VITEST,
    enableRateLimiting = !process.env.VITEST,
    serveStaticFrontend = !process.env.VITEST,
    serviceRole = getServiceRole(),
  } = options;
  const mountApi = serviceRole === 'all' || serviceRole === 'api';
  const mountProxy = serviceRole === 'all' || serviceRole === 'proxy';

  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', parseTrustProxy());
  app.use(securityHeaders);

  app.use(
    cors({
      origin:
        process.env.NODE_ENV === 'production' && process.env.FRONTEND_URL
          ? process.env.FRONTEND_URL
          : true,
      credentials: true,
    })
  );

  const proxyMaxBodySize = process.env.PROXY_MAX_BODY_SIZE || '25mb';
  const apiJsonParser = express.json({ limit: '1mb' });
  const proxyJsonParser = express.json({ limit: proxyMaxBodySize });
  const proxyRawParser = express.raw({
    type: (req) => {
      const ct = (req.headers['content-type'] || '').toLowerCase();
      return ct.length > 0 && !ct.includes('application/json');
    },
    limit: proxyMaxBodySize,
  });

  if (enableHttpLogging) {
    app.use(
      pinoHttp({
        logger,
        serializers: {
          req: (req) => ({
            id: req.id,
            method: req.method,
            url: req.url,
          }),
          res: (res) => ({
            statusCode: res.statusCode,
          }),
        },
      })
    );
  }

  const noopLimiter: express.RequestHandler = (_req, _res, next) => next();

  const createLimiterStore = (prefix: string) =>
    new RedisStore({
      sendCommand: (...args: string[]) => redisConnection.call(args[0], ...args.slice(1)) as any,
      prefix,
    });

  const globalLimiter = enableRateLimiting
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 500,
        store: createLimiterStore('rl:global:'),
        validate: { ip: false, xForwardedForHeader: false },
      })
    : noopLimiter;

  const authLimiter = enableRateLimiting
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 20,
        store: createLimiterStore('rl:auth:'),
        validate: { ip: false, xForwardedForHeader: false },
      })
    : noopLimiter;

  const proxyLimiter = enableRateLimiting
    ? rateLimit({
        windowMs: 1 * 60 * 1000,
        max: 1000,
        store: createLimiterStore('rl:proxy:'),
        keyGenerator: (req: express.Request) => req.header('X-CostWatcher-Key') || req.ip || 'unknown',
        validate: { ip: false, xForwardedForHeader: false },
      })
    : noopLimiter;

  // Health & Readiness checks (unthrottled)
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime_seconds: Math.floor(process.uptime()) });
  });

  app.get('/ready', async (_req, res) => {
    const checks: { postgres: string; redis: string } = { postgres: 'unknown', redis: 'unknown' };
    let healthy = true;

    try {
      await db.query('SELECT 1');
      checks.postgres = 'ok';
    } catch (err: any) {
      checks.postgres = err?.message || 'error';
      healthy = false;
    }

    try {
      const pong = await redisConnection.ping();
      checks.redis = pong === 'PONG' ? 'ok' : String(pong);
      if (pong !== 'PONG') healthy = false;
    } catch (err: any) {
      checks.redis = err?.message || 'error';
      healthy = false;
    }

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ready' : 'not_ready',
      checks,
    });
  });

  // Prometheus metrics endpoint (protected by METRICS_TOKEN when configured)
  app.get('/metrics', async (req, res) => {
    const expectedToken = process.env.METRICS_TOKEN?.trim();
    if (expectedToken) {
      const authHeader = req.header('authorization') || '';
      if (authHeader !== `Bearer ${expectedToken}`) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
    }
    try {
      const payload = await MetricsService.renderPrometheusMetrics();
      res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      res.send(payload);
    } catch (err) {
      logger.error({ err }, 'Failed to render metrics');
      res.status(500).send('# metrics unavailable\n');
    }
  });

  // OpenAPI 3.0 documentation & Management API routes (mounted for `all` and `api` roles)
  if (mountApi) {
    app.use('/api/docs', docsRouter);

    // Stripe Billing Webhook (mounted BEFORE express.json so raw body bytes remain intact for HMAC verification)
    app.use('/api/v1/billing/webhook', billingWebhookRouter);

    // API Routes
    app.use('/api/v1/auth', apiJsonParser, authLimiter, authRouter);
    app.use('/api/v1/dashboard', apiJsonParser, globalLimiter, dashboardRoutes);
    app.use('/api/v1/alerts', apiJsonParser, globalLimiter, alertsRouter);
    app.use('/api/v1/teams', apiJsonParser, globalLimiter, teamsRouter);
    app.use('/api/v1/org', apiJsonParser, globalLimiter, orgRouter);
    app.use('/api/v1/invites', apiJsonParser, globalLimiter, invitationsRouter);
    app.use('/api/v1/providers', apiJsonParser, globalLimiter, providersRouter);
    app.use('/api/v1/policies', apiJsonParser, globalLimiter, policiesRouter);
    app.use('/api/v1/budgets', apiJsonParser, globalLimiter, budgetsRouter);
    app.use('/api/v1/pricing-rules', apiJsonParser, globalLimiter, pricingRouter);
    app.use('/api/v1/billing', apiJsonParser, globalLimiter, billingRouter);
    app.use('/api/v1/admin', apiJsonParser, globalLimiter, adminRouter);
  }

  // Proxy Routes (mounted for `all` and `proxy` roles)
  if (mountProxy) {
    app.use('/proxy', proxyLimiter, proxyJsonParser, proxyRawParser, proxyRouter);
  }

  // JSON 404 for unknown API or proxy routes
  app.use(['/api', '/proxy'], (_req, res) => {
    res.status(404).json({ error: 'Not Found' });
  });

  // Serve static frontend in production (only when serving API/Dashboard)
  if (serveStaticFrontend && mountApi) {
    app.use(express.static(path.join(__dirname, '../../web/dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, '../../web/dist/index.html'));
    });
  }

  // Global Error Handler (must be registered last)
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Payload Too Large' });
    }
    logger.error({ err }, 'Unhandled Express Error');
    res.status(500).json({ error: 'Internal Server Error' });
  });

  return app;
}
