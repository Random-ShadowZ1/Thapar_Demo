import express, { type Express } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/env.js';
import { healthRouter } from './modules/health/health.routes.js';
import { syncRouter } from './modules/sync/sync.routes.js';
import { conflictRouter } from './modules/conflicts/conflict.routes.js';
import { orsetRouter } from './modules/crdt/orset.routes.js';
import { counterRouter } from './modules/crdt/counter.routes.js';
import { demoRouter } from './modules/demo/demo.routes.js';
import { notFoundHandler } from './middleware/notFoundHandler.js';
import { errorHandler } from './middleware/errorHandler.js';

export function createApp(options: { serveFrontend?: boolean; frontendDist?: string } = {}): Express {
  const app = express();

  // Security Middleware
  app.use(helmet());

  const allowedOrigins = new Set([...env.CLIENT_ORIGINS, env.PUBLIC_ORIGIN, env.RENDER_EXTERNAL_URL].filter(Boolean).map(origin => origin!.replace(/\/$/, '')));

  // CORS Configuration
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin.replace(/\/$/, '')) || env.NODE_ENV === 'development') {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS policy`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Device-Id', 'X-Clinic-Id'],
    })
  );

  // Body Parsing Middleware
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Root Liveness & Readiness Probes
  app.use('/', healthRouter);

  // API Version 1 Routes
  const apiV1Router = express.Router();
  apiV1Router.use('/sync', syncRouter);
  apiV1Router.use('/conflicts', conflictRouter);
  apiV1Router.use('/counters', counterRouter);
  apiV1Router.use('/orsets', orsetRouter);
  apiV1Router.use('/demo', demoRouter);

  app.use('/api/v1', apiV1Router);

  // In production the browser and API share one origin. Dev continues using Vite.
  if (options.serveFrontend ?? env.SERVE_FRONTEND) {
    const frontendDist = options.frontendDist || fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
    const entry = path.join(frontendDist, 'index.html');
    if (!existsSync(entry)) throw new Error('Frontend build is missing. Run npm run build from the repository root.');
    app.use('/assets', express.static(path.join(frontendDist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: true }));
    app.use(express.static(frontendDist, {
      index: false,
      setHeaders(res) { res.setHeader('Cache-Control', 'no-cache'); },
    }));
    app.get('*', (req, res, next) => {
      // API failures and missing JS/assets must stay HTTP 404, never SPA HTML.
      if (/^\/(api|health|ready)(\/|$)/.test(req.path) || path.extname(req.path) || !req.accepts('html')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(entry);
    });
  }

  // Fallback 404 Handler
  app.use(notFoundHandler);

  // Centralized Error Handling Middleware
  app.use(errorHandler);

  return app;
}

