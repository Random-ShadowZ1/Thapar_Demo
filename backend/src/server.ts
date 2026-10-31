import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';

async function bootstrap() {
  const app = createApp();

  // Attempt to connect to MongoDB (non-blocking so server can start even if DB is still provisioning)
  await connectDB();

  const server = app.listen(env.PORT, () => {
    console.log(`
🚀 ========================================================
   SyncBridge Backend Server Started
   Environment:  ${env.NODE_ENV}
   Port:         ${env.PORT}
   Liveness:     http://localhost:${env.PORT}/health
   Readiness:    http://localhost:${env.PORT}/ready
   API Base:     http://localhost:${env.PORT}/api/v1
========================================================
`);
  });

  // Graceful shutdown handling
  const shutdown = async (signal: string) => {
    console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`);
    server.close(async () => {
      console.log('🚪 HTTP server closed.');
      await disconnectDB();
      console.log('👋 Process termination completed.');
      process.exit(0);
    });

    // Force exit if shutdown hangs beyond 10s
    setTimeout(() => {
      console.error('⚠️  Graceful shutdown timed out. Forcing process exit.');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('Fatal initialization error:', err);
  process.exit(1);
});

