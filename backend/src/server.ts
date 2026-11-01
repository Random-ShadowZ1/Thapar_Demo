import { createApp } from './app.js';
import { env } from './config/env.js';
import { seedMissingDemoRecords } from './seed/seedMissingDemo.js';
import { seedMissingDemoConflict } from './seed/seedDemoConflict.js';
import { connectDB, disconnectDB } from './config/db.js';

async function bootstrap() {
  const app = createApp();

  const connected = await connectDB();
  if (connected && env.SEED_DEMO_DATA) {
    if (!env.DEMO_MODE) throw new Error('SEED_DEMO_DATA requires DEMO_MODE=true.');
    await seedMissingDemoRecords();
  }
  if (connected && env.DEMO_MODE && (env.NODE_ENV === 'development' || env.SEED_DEMO_DATA)) {
    await seedMissingDemoConflict();
  }

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    console.log(`
🚀 ========================================================
   RelayNova Backend Server Started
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

