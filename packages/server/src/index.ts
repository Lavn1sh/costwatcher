import './config/env';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { startAnomalyDetector } from './jobs/anomaly-detector';
import { startBudgetMonitor } from './jobs/budget-monitor';
import { startPolicyEngine } from './jobs/policy-engine';
import { startEfficiencyRecommender } from './jobs/efficiency-recommender';
import { startRollupReconciler, startWeeklyDigest, startRetentionPruner } from './jobs/maintenance-jobs';
import { initIngestionWorker, closeIngestionQueue, connection as redisConnection } from './jobs/queue';
import { RealtimeService } from './services/realtime.service';
import { MetricsService } from './services/metrics.service';
import { db } from './db/client';
import pinoHttp from 'pino-http';
import { logger } from './utils/logger';
import rateLimit from 'express-rate-limit';
// @ts-ignore
import RedisStore from 'rate-limit-redis';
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
import { parseTrustProxy } from './config/runtime';
import { securityHeaders } from './middleware/security';

const app = express();
const port = process.env.PORT || 3000;

app.disable('x-powered-by');
app.set('trust proxy', parseTrustProxy());
app.use(securityHeaders);

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught Exception');
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error({ reason, promise }, 'Unhandled Rejection');
});

app.use(cors({
  origin: process.env.NODE_ENV === 'production' && process.env.FRONTEND_URL
    ? process.env.FRONTEND_URL
    : true,
  credentials: true,
}));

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
app.use(pinoHttp({ 
  logger,
  serializers: {
    req: (req) => {
      // Reduce log clutter by only logging essential request fields
      return {
        id: req.id,
        method: req.method,
        url: req.url,
      };
    },
    res: (res) => {
      // Reduce log clutter by only logging essential response fields
      return {
        statusCode: res.statusCode,
      };
    }
  }
}));

const createLimiterStore = (prefix: string) => new RedisStore({
  sendCommand: (...args: string[]) => redisConnection.call(args[0], ...args.slice(1)) as any,
  prefix,
});

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  store: createLimiterStore('rl:global:'),
  validate: { ip: false, xForwardedForHeader: false }
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20, // 20 requests per 15 minutes for auth endpoints
  store: createLimiterStore('rl:auth:'),
  validate: { ip: false, xForwardedForHeader: false }
});

const proxyLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 1000, // 1000 requests per minute for proxy
  store: createLimiterStore('rl:proxy:'),
  keyGenerator: (req: express.Request) => req.header('X-CostWatcher-Key') || req.ip || 'unknown',
  validate: { ip: false, xForwardedForHeader: false }
});

// Health & Readiness checks (unthrottled so orchestrators / load balancers never get 429)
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

// OpenAPI 3.0 documentation
app.use('/api/docs', docsRouter);

// Register API Routes (globalLimiter + 1mb JSON limit scoped to /api so it doesn't throttle /proxy)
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

// Register Proxy Routes (large payload limit + binary/multipart passthrough + dedicated proxyLimiter)
app.use('/proxy', proxyLimiter, proxyJsonParser, proxyRawParser, proxyRouter);

// Return JSON 404 for unknown API or proxy routes instead of falling through to index.html
app.use(['/api', '/proxy'], (_req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

// Start background jobs
const stopJobs = [
  startAnomalyDetector(),
  startBudgetMonitor(),
  startPolicyEngine(),
  startEfficiencyRecommender(),
  startRollupReconciler(),
  startWeeklyDigest(),
  startRetentionPruner(),
];
initIngestionWorker();

// Serve static frontend in production
app.use(express.static(path.join(__dirname, '../../web/dist')));
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '../../web/dist/index.html'));
});

// Global Error Handler (must be registered last)
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Payload Too Large' });
  }
  logger.error({ err }, 'Unhandled Express Error');
  res.status(500).json({ error: 'Internal Server Error' });
});

const server = app.listen(port, () => {
  logger.info(`CostWatcher server running on port ${port}`);
});

let isShuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info({ signal }, 'Received shutdown signal, draining connections...');

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out after 15s, forcing exit.');
    process.exit(1);
  }, 15000);
  forceExitTimer.unref();

  try {
    // 1. Stop scheduling new background jobs
    for (const stop of stopJobs) {
      try {
        stop();
      } catch {
        // ignore
      }
    }

    // 2. Stop accepting new HTTP requests and wait for in-flight responses
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    // 3. Drain Realtime SSE pub/sub, BullMQ ingestion worker, queue, and Redis
    await RealtimeService.close();
    await closeIngestionQueue();

    // 4. Close Postgres connection pool
    await db.close();

    logger.info('Graceful shutdown complete.');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Error during graceful shutdown');
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
