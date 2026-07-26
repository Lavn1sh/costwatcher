import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { startAnomalyDetector } from './jobs/anomaly-detector';
import { startBudgetMonitor } from './jobs/budget-monitor';
import { startPolicyEngine } from './jobs/policy-engine';
import { startEfficiencyRecommender } from './jobs/efficiency-recommender';
import { initIngestionWorker, connection as redisConnection } from './jobs/queue';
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

dotenv.config({ path: '../../.env' });

const app = express();
const port = process.env.PORT || 3000;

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
    : '*',
}));
app.use(express.json());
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

app.use(globalLimiter);

// Register Routes
app.use('/api/v1/auth', authLimiter, authRouter);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/alerts', alertsRouter);
app.use('/api/v1/teams', teamsRouter);
app.use('/api/v1/org', orgRouter);
app.use('/api/v1/invites', invitationsRouter);
app.use('/api/v1/providers', providersRouter);
app.use('/api/v1/policies', policiesRouter);

// Register Proxy Routes (Notice no v1/auth required here since keys are verified internally)
app.use('/proxy', proxyLimiter, proxyRouter);

// Start background jobs
startAnomalyDetector();
startBudgetMonitor();
startPolicyEngine();
startEfficiencyRecommender();
initIngestionWorker();

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Global Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  logger.error({ err }, 'Unhandled Express Error');
  res.status(500).json({ error: 'Internal Server Error' });
});

// Serve static frontend in production
app.use(express.static(path.join(__dirname, '../../web/dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../../web/dist/index.html'));
});

app.listen(port, () => {
  logger.info(`CostWatcher server running on port ${port}`);
});
