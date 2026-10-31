import express, { type Express } from 'express';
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

export function createApp(): Express {
  const app = express();

  // Security Middleware
  app.use(helmet());

  // CORS Configuration
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
        if (!origin) return callback(null, true);
        if (env.CLIENT_ORIGINS.includes(origin) || env.NODE_ENV === 'development') {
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

  // Fallback 404 Handler
  app.use(notFoundHandler);

  // Centralized Error Handling Middleware
  app.use(errorHandler);

  return app;
}

